import crypto from "node:crypto";
import { env } from "../config/env.js";
import { pool } from "../db/pool.js";
import { writeAuditLog } from "./audit.js";

/**
 * Computes an HMAC-SHA256 signature header for outgoing METAKEET → n8n webhooks.
 */
export function signAutomationPayload(rawJson, secret = env.n8nWebhookSecret || env.automationApiKey) {
  if (!secret) return "";
  const hex = crypto.createHmac("sha256", secret).update(rawJson, "utf8").digest("hex");
  return `sha256=${hex}`;
}

/**
 * Verifies an incoming HMAC-SHA256 webhook signature header using constant-time equality.
 */
export function verifyAutomationSignature(
  rawJson,
  signatureHeader = "",
  secret = env.n8nWebhookSecret || env.automationApiKey
) {
  if (!secret) {
    return env.nodeEnv !== "production";
  }
  const expected = signAutomationPayload(rawJson, secret);
  const a = Buffer.from(String(signatureHeader || ""));
  const b = Buffer.from(expected);
  if (a.length === 0 || a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

/**
 * Loads full meeting context (meeting metadata, participants, transcript, MOM summary,
 * action items, and prepared email draft) and enforces that BOTH transcript and MOM exist.
 */
export async function buildMeetingCompletedPayload({ companyId, meetingId }) {
  const [mtgRes, partRes, trRes, sumRes, taskRes, draftRes] = await Promise.all([
    pool.query(
      `SELECT id, title, project, meeting_date AS date, duration_minutes AS "durationMinutes",
              capture_mode AS "captureMode", status
       FROM meetings WHERE id = $1 AND company_id = $2 LIMIT 1`,
      [meetingId, companyId]
    ),
    pool.query(
      `SELECT display_name AS "displayName", email
       FROM meeting_participants WHERE meeting_id = $1 AND company_id = $2`,
      [meetingId, companyId]
    ),
    pool.query(
      `SELECT id, language, provider, segments_json AS segments, full_text AS "fullText", updated_at AS "updatedAt"
       FROM transcripts WHERE meeting_id = $1 AND company_id = $2 LIMIT 1`,
      [meetingId, companyId]
    ),
    pool.query(
      `SELECT id, summary_json AS summary, ai_provider AS "aiProvider", updated_at AS "updatedAt"
       FROM meeting_summaries WHERE meeting_id = $1 AND company_id = $2 LIMIT 1`,
      [meetingId, companyId]
    ),
    pool.query(
      `SELECT ai.id, ai.title, ai.assignee_name AS "assigneeName",
              ai.department_name AS "departmentName", ai.deadline_at AS "deadlineAt",
              ai.priority, ai.status, ai.reminder_status AS "reminderStatus",
              u.email AS "assigneeEmail"
       FROM action_items ai
       LEFT JOIN users u
         ON u.company_id = ai.company_id AND LOWER(u.name) = LOWER(ai.assignee_name)
       WHERE ai.meeting_id = $1 AND ai.company_id = $2
       ORDER BY ai.created_at ASC`,
      [meetingId, companyId]
    ),
    pool.query(
      `SELECT id, subject, body, recipients_json AS recipients, status,
              automation_status AS "automationStatus"
       FROM email_drafts WHERE meeting_id = $1 AND company_id = $2
       ORDER BY updated_at DESC LIMIT 1`,
      [meetingId, companyId]
    ),
  ]);

  const meeting = mtgRes.rows[0];
  const transcript = trRes.rows[0];
  const summaryRow = sumRes.rows[0];
  if (!meeting || !transcript?.fullText?.trim() || !summaryRow?.summary) {
    return null;
  }

  return {
    event: "meeting.completed",
    timestamp: new Date().toISOString(),
    companyId,
    meetingId: meeting.id,
    meetingTitle: meeting.title,
    meeting,
    participants: partRes.rows,
    transcript: {
      id: transcript.id,
      language: transcript.language,
      provider: transcript.provider,
      segmentCount: Array.isArray(transcript.segments) ? transcript.segments.length : 0,
      fullText: transcript.fullText,
      updatedAt: transcript.updatedAt,
    },
    summary: {
      id: summaryRow.id,
      aiProvider: summaryRow.aiProvider,
      updatedAt: summaryRow.updatedAt,
      ...summaryRow.summary,
    },
    actionItems: taskRes.rows,
    emailDraft: draftRes.rows[0] || null,
  };
}

async function postSignedWebhook({ targetUrl, eventType, idempotencyKey, payload }) {
  const raw = JSON.stringify(payload);
  const sig = signAutomationPayload(raw);
  const headers = {
    "Content-Type": "application/json",
    "X-Metakeet-Event": eventType,
    "X-Metakeet-Idempotency-Key": idempotencyKey,
  };
  if (sig) headers["X-Metakeet-Signature"] = sig;
  if (env.automationApiKey) headers["X-API-Key"] = env.automationApiKey;

  const res = await fetch(targetUrl, {
    method: "POST",
    headers,
    body: raw,
    signal: AbortSignal.timeout(8000),
  });
  const text = await res.text().catch(() => "");
  return { ok: res.ok, status: res.status, body: text.slice(0, 400) };
}

/**
 * Dispatches a deduplicated, HMAC-signed meeting.completed event to n8n ONLY when
 * both transcript and MOM summary exist, queuing retries in PostgreSQL on failure.
 */
export async function dispatchMeetingCompletedEvent({ companyId, meetingId, userId = null }) {
  if (!env.n8nMomWebhookUrl) {
    return { queued: false, delivered: false, reason: "N8N_MOM_WEBHOOK_URL not configured" };
  }

  const payload = await buildMeetingCompletedPayload({ companyId, meetingId });
  if (!payload) {
    return {
      queued: false,
      delivered: false,
      reason: "Transcript and MOM summary must both be ready before triggering n8n.",
    };
  }

  const summaryStamp = payload.summary?.updatedAt
    ? new Date(payload.summary.updatedAt).toISOString()
    : "v1";
  const idempotencyKey = crypto
    .createHash("sha256")
    .update(`${companyId}:${meetingId}:${summaryStamp}`)
    .digest("hex");

  const existing = await pool.query(
    `SELECT id, status FROM automation_webhook_events WHERE idempotency_key = $1 LIMIT 1`,
    [idempotencyKey]
  );
  if (existing.rows[0]?.status === "delivered") {
    return {
      queued: true,
      delivered: true,
      deduplicated: true,
      eventId: existing.rows[0].id,
    };
  }

  const insertRes = await pool.query(
    `INSERT INTO automation_webhook_events
       (company_id, meeting_id, event_type, idempotency_key, target_url, payload_json, status, attempt_count)
     VALUES ($1,$2,'meeting.completed',$3,$4,$5,'pending',0)
     ON CONFLICT (idempotency_key) DO UPDATE
     SET payload_json = EXCLUDED.payload_json,
         target_url = EXCLUDED.target_url,
         updated_at = NOW()
     RETURNING id, attempt_count AS "attemptCount"`,
    [companyId, meetingId, idempotencyKey, env.n8nMomWebhookUrl, JSON.stringify(payload)]
  );
  const evtId = insertRes.rows[0].id;

  try {
    const resp = await postSignedWebhook({
      targetUrl: env.n8nMomWebhookUrl,
      eventType: "meeting.completed",
      idempotencyKey,
      payload: { ...payload, eventId: evtId, idempotencyKey },
    });

    if (resp.ok) {
      await pool.query(
        `UPDATE automation_webhook_events
         SET status = 'delivered', attempt_count = attempt_count + 1,
             last_http_status = $2, last_error = '', delivered_at = NOW(), updated_at = NOW()
         WHERE id = $1`,
        [evtId, resp.status]
      );
      await writeAuditLog({
        companyId,
        userId,
        actorName: "n8n Automation",
        actorRole: "Automation",
        action: "N8N_MEETING_TRIGGERED",
        target: payload.meetingTitle,
        detail: `Delivered signed meeting.completed webhook (${resp.status})`,
      });
      return { queued: true, delivered: true, eventId: evtId, status: resp.status };
    }

    await pool.query(
      `UPDATE automation_webhook_events
       SET status = 'retrying', attempt_count = attempt_count + 1,
           last_http_status = $2, last_error = $3,
           next_retry_at = NOW() + INTERVAL '2 minutes', updated_at = NOW()
       WHERE id = $1`,
      [evtId, resp.status, `HTTP ${resp.status}: ${resp.body}`]
    );
    return { queued: true, delivered: false, eventId: evtId, status: resp.status };
  } catch (err) {
    await pool.query(
      `UPDATE automation_webhook_events
       SET status = 'retrying', attempt_count = attempt_count + 1,
           last_error = $2, next_retry_at = NOW() + INTERVAL '2 minutes', updated_at = NOW()
       WHERE id = $1`,
      [evtId, err?.message || "Webhook unreachable"]
    );
    return {
      queued: true,
      delivered: false,
      eventId: evtId,
      error: err?.message || "Webhook unreachable",
    };
  }
}

/**
 * Retries queued/failed outbound webhook events up to 5 attempts with exponential backoff.
 */
export async function retryPendingWebhookEvents(companyId, { force = false } = {}) {
  const { rows } = await pool.query(
    `SELECT id, event_type AS "eventType", idempotency_key AS "idempotencyKey",
            target_url AS "targetUrl", payload_json AS payload, attempt_count AS "attemptCount"
     FROM automation_webhook_events
     WHERE company_id = $1
       AND status IN ('retrying', 'failed')
       AND attempt_count < 5
       AND ($2::boolean = true OR next_retry_at IS NULL OR next_retry_at <= NOW())
     ORDER BY created_at ASC
     LIMIT 20`,
    [companyId, Boolean(force)]
  );

  const results = [];
  for (const row of rows) {
    try {
      const resp = await postSignedWebhook({
        targetUrl: row.targetUrl,
        eventType: row.eventType,
        idempotencyKey: row.idempotencyKey,
        payload: { ...(row.payload || {}), eventId: row.id, idempotencyKey: row.idempotencyKey },
      });
      if (resp.ok) {
        await pool.query(
          `UPDATE automation_webhook_events
           SET status = 'delivered', attempt_count = attempt_count + 1,
               last_http_status = $2, last_error = '', delivered_at = NOW(), updated_at = NOW()
           WHERE id = $1`,
          [row.id, resp.status]
        );
        results.push({ id: row.id, delivered: true, status: resp.status });
      } else {
        const nextStatus = row.attemptCount + 1 >= 5 ? "failed" : "retrying";
        await pool.query(
          `UPDATE automation_webhook_events
           SET status = $2, attempt_count = attempt_count + 1,
               last_http_status = $3, last_error = $4,
               next_retry_at = NOW() + INTERVAL '5 minutes', updated_at = NOW()
           WHERE id = $1`,
          [row.id, nextStatus, resp.status, `HTTP ${resp.status}: ${resp.body}`]
        );
        results.push({ id: row.id, delivered: false, status: resp.status });
      }
    } catch (err) {
      const nextStatus = row.attemptCount + 1 >= 5 ? "failed" : "retrying";
      await pool.query(
        `UPDATE automation_webhook_events
         SET status = $2, attempt_count = attempt_count + 1,
             last_error = $3, next_retry_at = NOW() + INTERVAL '5 minutes', updated_at = NOW()
         WHERE id = $1`,
        [row.id, nextStatus, err?.message || "Webhook unreachable"]
      );
      results.push({ id: row.id, delivered: false, error: err?.message });
    }
  }
  return results;
}
