import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { Router } from "express";
import multer from "multer";
import { z } from "zod";
import { env } from "../../config/env.js";
import { pool } from "../../db/pool.js";
import { authenticate } from "../../middleware/auth.js";
import { HttpError } from "../../middleware/errorHandler.js";
import { writeAuditLog } from "../../services/audit.js";
import { deliverApprovedEmailDraft } from "../../services/emailDelivery.service.js";
import {
  createOrUpdateMeetingEmailDraft,
  processMeetingPipeline,
  resolveMeetingSenderIdentity,
} from "../../services/meetingProcessing.service.js";
import {
  dispatchMeetingCompletedEvent,
  retryPendingWebhookEvents,
} from "../../services/automationWebhook.service.js";
import { checkSttWorkerHealth } from "../../services/sttClient.service.js";
import { decryptToken, encryptToken } from "../../services/tokenCrypto.js";
import {
  fetchTeamsCalendarMeetings,
  getValidTeamsToken,
} from "../integrations/teamsGraph.service.js";

const router = Router();

const automationUploadStorage = multer.diskStorage({
  destination: (req, _file, cb) => {
    const dir = path.resolve(env.mediaStorageDir, req.companyId);
    fs.mkdirSync(dir, { recursive: true });
    cb(null, dir);
  },
  filename: (_req, file, cb) => {
    const safe = String(file.originalname || "audio.webm").replace(/[^a-zA-Z0-9._-]/g, "_");
    cb(null, `${Date.now()}-${safe}`);
  },
});

const automationAudioUpload = multer({
  storage: automationUploadStorage,
  limits: { fileSize: 100 * 1024 * 1024 },
});

const triggerCreateSchema = z.object({
  companyId: z.string().uuid().optional(),
  graphEventId: z.string().min(1).max(400),
  title: z.string().min(1).max(240),
  startTime: z.string().optional().nullable(),
  endTime: z.string().optional().nullable(),
  joinUrl: z.string().min(1).max(2000),
  source: z.string().max(60).default("n8n"),
  metadata: z.record(z.unknown()).optional(),
});

const triggerStatusSchema = z.object({
  status: z.enum(["pending", "prompted", "accepted", "recording", "completed", "dismissed"]),
  meetingId: z.string().uuid().optional().nullable(),
});

const approveEmailSchema = z.object({
  explicitApproval: z.literal(true),
  provider: z.enum(["Outlook", "Gmail"]).optional(),
});

const sendEmailSchema = z.object({
  explicitApproval: z.literal(true),
  provider: z.enum(["Outlook", "Gmail"]).default("Outlook"),
});

const emailAutomationStatusSchema = z.object({
  automationStatus: z.string().min(1).max(80),
  status: z.string().min(1).max(80).optional(),
});

const recordReminderSchema = z.object({
  reminderType: z.enum(["upcoming_due", "due_today", "overdue"]),
  status: z.enum(["scheduled", "sent", "skipped", "failed"]).default("sent"),
  channel: z.string().max(60).default("n8n"),
  dedupeKey: z.string().max(240).optional(),
  lastError: z.string().max(1000).optional(),
});

function timingSafeMatch(a = "", b = "") {
  const bufA = Buffer.from(String(a));
  const bufB = Buffer.from(String(b));
  if (bufA.length === 0 || bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

/**
 * Filters Microsoft Graph Teams meetings to those starting within `windowMinutes`
 * or currently in progress with a valid joinUrl.
 */
export function filterUpcomingMeetings(
  meetings = [],
  { nowMs = Date.now(), windowMinutes = 15 } = {}
) {
  const horizonMs = nowMs + Math.max(1, Number(windowMinutes) || 15) * 60_000;
  return (meetings || [])
    .filter((m) => {
      if (!m?.joinUrl) return false;
      const startMs = Date.parse(m.startTime || "");
      const endMs = Date.parse(m.endTime || "");
      if (!Number.isFinite(startMs)) return false;
      const effectiveEnd = Number.isFinite(endMs)
        ? endMs
        : startMs + (Number(m.durationMinutes) || 30) * 60_000;
      const inProgress = startMs <= nowMs && effectiveEnd > nowMs;
      const startingSoon = startMs >= nowMs && startMs <= horizonMs;
      return inProgress || startingSoon;
    })
    .sort((a, b) => Date.parse(a.startTime || "") - Date.parse(b.startTime || ""));
}

/**
 * Legacy-compatible single-event MOM webhook helper used by tests & workflows.
 */
export async function notifyMomReadyWebhook(payload) {
  if (!env.n8nMomWebhookUrl) {
    return { sent: false, reason: "N8N_MOM_WEBHOOK_URL not configured" };
  }
  try {
    const res = await fetch(env.n8nMomWebhookUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        event: "meeting.mom.ready",
        timestamp: new Date().toISOString(),
        ...payload,
      }),
      signal: AbortSignal.timeout(8000),
    });
    return { sent: res.ok, status: res.status };
  } catch (err) {
    return { sent: false, reason: err?.message || "webhook request failed" };
  }
}

export async function resolveCompanyIdForAutomation(req, runtimeEnv = env) {
  const explicit = String(
    req.query?.companyId ||
      req.body?.companyId ||
      req.headers?.["x-company-id"] ||
      ""
  ).trim();

  if (runtimeEnv.automationCompanyId) {
    if (explicit && explicit !== runtimeEnv.automationCompanyId) {
      throw new HttpError(
        403,
        "Automation API key is scoped to a different company workspace."
      );
    }
    return runtimeEnv.automationCompanyId;
  }

  if (explicit) return explicit;

  const teamsInt = await pool.query(
    `SELECT company_id AS "companyId"
     FROM integrations
     WHERE provider_key IN ('int_outlook', 'int_teams', 'int_m365') AND status = 'Connected'
     ORDER BY CASE WHEN provider_key = 'int_outlook' THEN 0 WHEN provider_key = 'int_teams' THEN 1 ELSE 2 END, updated_at DESC LIMIT 1`
  );
  if (teamsInt.rows[0]?.companyId) return teamsInt.rows[0].companyId;

  const firstComp = await pool.query(
    `SELECT id FROM companies ORDER BY created_at ASC LIMIT 1`
  );
  return firstComp.rows[0]?.id || "";
}

async function authenticateUserOrAutomation(req, res, next) {
  const headerKey = req.headers["x-api-key"] || "";
  const authHeader = req.headers.authorization || "";
  const bearerToken = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";

  if (
    env.automationApiKey &&
    (timingSafeMatch(headerKey, env.automationApiKey) ||
      timingSafeMatch(bearerToken, env.automationApiKey))
  ) {
    try {
      const companyId = await resolveCompanyIdForAutomation(req);
      if (!companyId) {
        return res.status(412).json({
          error: "No company workspace found in PostgreSQL for automation trigger.",
        });
      }
      req.companyId = companyId;
      req.user = {
        id: null,
        companyId,
        role: "Automation",
        name: "n8n Automation",
        email: "automation@metakeet.local",
      };
      req.isAutomationClient = true;
      return next();
    } catch (err) {
      return next(err);
    }
  }

  return authenticate(req, res, next);
}

router.use(authenticateUserOrAutomation);

router.get("/upcoming-meetings", async (req, res, next) => {
  try {
    const windowMinutes = Math.min(240, Math.max(1, Number(req.query.windowMinutes) || 15));
    const accessToken = await getValidTeamsToken(req.companyId);
    const allMeetings = await fetchTeamsCalendarMeetings(accessToken, {
      daysBack: 1,
      daysAhead: 2,
      top: 40,
    });
    const upcoming = filterUpcomingMeetings(allMeetings, { windowMinutes });
    res.json({
      companyId: req.companyId,
      windowMinutes,
      upcomingCount: upcoming.length,
      meetings: upcoming,
    });
  } catch (err) {
    next(err);
  }
});

router.post("/triggers", async (req, res, next) => {
  try {
    const data = triggerCreateSchema.parse(req.body);
    const companyId = data.companyId || req.companyId;
    const { rows } = await pool.query(
      `INSERT INTO desktop_meeting_triggers
         (company_id, user_id, graph_event_id, title, start_time, end_time, join_url, source, status, metadata_json)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,'pending',$9)
       ON CONFLICT (company_id, graph_event_id) DO UPDATE
       SET title = EXCLUDED.title,
           start_time = EXCLUDED.start_time,
           end_time = EXCLUDED.end_time,
           join_url = EXCLUDED.join_url,
           metadata_json = EXCLUDED.metadata_json,
           status = CASE
             WHEN desktop_meeting_triggers.status IN ('accepted', 'recording', 'completed')
               THEN desktop_meeting_triggers.status
             ELSE 'pending'
           END,
           updated_at = NOW()
       RETURNING id, company_id AS "companyId", graph_event_id AS "graphEventId",
                 meeting_id AS "meetingId", title, start_time AS "startTime",
                 end_time AS "endTime", join_url AS "joinUrl", source, status,
                 triggered_at AS "triggeredAt", updated_at AS "updatedAt"`,
      [
        companyId,
        req.user?.id || null,
        data.graphEventId,
        data.title,
        data.startTime || null,
        data.endTime || null,
        data.joinUrl,
        data.source,
        JSON.stringify(data.metadata || {}),
      ]
    );

    await writeAuditLog({
      companyId,
      userId: req.user?.id || null,
      actorName: req.user?.name || "n8n Automation",
      actorRole: req.user?.role || "Automation",
      action: "MEETING_TRIGGER_CREATED",
      target: data.title,
      detail: `Source: ${data.source}`,
      ipAddress: req.ip,
    });

    res.status(201).json({ trigger: rows[0] });
  } catch (err) {
    next(err);
  }
});

router.get("/triggers/pending", async (req, res, next) => {
  try {
    const { rows } = await pool.query(
      `SELECT id, company_id AS "companyId", graph_event_id AS "graphEventId",
              meeting_id AS "meetingId", title, start_time AS "startTime",
              end_time AS "endTime", join_url AS "joinUrl", source, status,
              metadata_json AS metadata, triggered_at AS "triggeredAt", updated_at AS "updatedAt"
       FROM desktop_meeting_triggers
       WHERE company_id = $1 AND status IN ('pending', 'prompted', 'accepted', 'recording')
       ORDER BY triggered_at DESC
       LIMIT 20`,
      [req.companyId]
    );
    res.json({ triggers: rows });
  } catch (err) {
    next(err);
  }
});

router.patch("/triggers/:id/status", async (req, res, next) => {
  try {
    const data = triggerStatusSchema.parse(req.body);
    const { rows } = await pool.query(
      `UPDATE desktop_meeting_triggers
       SET status = $3,
           meeting_id = COALESCE($4, meeting_id),
           updated_at = NOW()
       WHERE id = $1 AND company_id = $2
       RETURNING id, company_id AS "companyId", graph_event_id AS "graphEventId",
                 meeting_id AS "meetingId", title, status, updated_at AS "updatedAt"`,
      [req.params.id, req.companyId, data.status, data.meetingId || null]
    );
    if (!rows[0]) throw new HttpError(404, "Desktop trigger not found.");

    await writeAuditLog({
      companyId: req.companyId,
      userId: req.user?.id || null,
      actorName: req.user?.name || "Desktop Companion",
      actorRole: req.user?.role || "Automation",
      action: `MEETING_TRIGGER_${data.status.toUpperCase()}`,
      target: rows[0].title,
      detail: `Trigger status -> ${data.status}`,
      ipAddress: req.ip,
    });

    res.json({ trigger: rows[0] });
  } catch (err) {
    next(err);
  }
});

// Workflow A/B: Manual or n8n-triggered meeting completion + MOM email draft preparation
router.post("/meetings/:meetingId/dispatch-completed", async (req, res, next) => {
  try {
    const result = await dispatchMeetingCompletedEvent({
      companyId: req.companyId,
      meetingId: req.params.meetingId,
      userId: req.user?.id || null,
    });
    res.json(result);
  } catch (err) {
    next(err);
  }
});

router.post("/meetings/:meetingId/prepare-email", async (req, res, next) => {
  try {
    const [mtgRes, sumRes] = await Promise.all([
      pool.query(
        `SELECT id, title FROM meetings WHERE id = $1 AND company_id = $2 LIMIT 1`,
        [req.params.meetingId, req.companyId]
      ),
      pool.query(
        `SELECT summary_json AS summary FROM meeting_summaries WHERE meeting_id = $1 AND company_id = $2 LIMIT 1`,
        [req.params.meetingId, req.companyId]
      ),
    ]);
    const mtg = mtgRes.rows[0];
    if (!mtg) throw new HttpError(404, "Meeting not found.");
    if (!sumRes.rows[0]?.summary) {
      throw new HttpError(
        412,
        "Cannot prepare MOM email before meeting summary/MOM is generated."
      );
    }

    await createOrUpdateMeetingEmailDraft({
      companyId: req.companyId,
      userId: req.user?.id || null,
      meetingId: mtg.id,
      meetingTitle: mtg.title,
      summary: sumRes.rows[0].summary,
      senderName: req.user?.id ? req.user.name || "" : "",
      forceUpdate: true,
      automationStatus: "awaiting_approval",
    });

    const draftRes = await pool.query(
      `UPDATE email_drafts
       SET status = CASE
             WHEN sent_at IS NOT NULL OR automation_status = 'sent' THEN status
             WHEN status = 'Draft' THEN 'Pending Approval'
             ELSE status
           END,
           automation_status = CASE
             WHEN sent_at IS NOT NULL OR automation_status = 'sent' THEN automation_status
             ELSE 'awaiting_approval'
           END,
           updated_at = NOW()
       WHERE company_id = $1 AND meeting_id = $2
       RETURNING id, meeting_id AS "meetingId", subject, body, recipients_json AS recipients,
                 status, automation_status AS "automationStatus", sent_at AS "sentAt", updated_at AS "updatedAt"`,
      [req.companyId, mtg.id]
    );

    await writeAuditLog({
      companyId: req.companyId,
      userId: req.user?.id || null,
      actorName: req.user?.name || "n8n Automation",
      actorRole: req.user?.role || "Automation",
      action: "MOM_EMAIL_PREPARED",
      target: mtg.title,
      detail: "Prepared MOM follow-up email draft awaiting human approval",
      ipAddress: req.ip,
    });

    res.json({ draft: draftRes.rows[0] });
  } catch (err) {
    next(err);
  }
});

// Workflow C: Email approval and Outlook/Gmail delivery
router.post("/email-drafts/:draftId/approve", async (req, res, next) => {
  try {
    const data = approveEmailSchema.parse(req.body);
    const { rows } = await pool.query(
      `UPDATE email_drafts
       SET status = CASE
             WHEN sent_at IS NOT NULL OR automation_status = 'sent' THEN status
             ELSE 'Approved (Ready to Send)'
           END,
           automation_status = CASE
             WHEN sent_at IS NOT NULL OR automation_status = 'sent' THEN automation_status
             ELSE 'approved'
           END,
           approved_by_user_id = COALESCE($3, approved_by_user_id),
           updated_at = NOW()
       WHERE id = $1 AND company_id = $2
       RETURNING id, meeting_id AS "meetingId", subject, recipients_json AS recipients,
                 status, automation_status AS "automationStatus", sent_at AS "sentAt", updated_at AS "updatedAt"`,
      [req.params.draftId, req.companyId, req.user?.id || null]
    );
    if (!rows[0]) throw new HttpError(404, "Email draft not found.");

    const alreadySent = Boolean(rows[0].sentAt) || rows[0].automationStatus === "sent";
    if (!alreadySent) {
      await writeAuditLog({
        companyId: req.companyId,
        userId: req.user?.id || null,
        actorName: req.user?.name || "n8n Approval",
        actorRole: req.user?.role || "Automation",
        action: "EMAIL_APPROVED",
        target: rows[0].subject,
        detail: `Explicit approval recorded (${data.provider || "Pending dispatch"})`,
        ipAddress: req.ip,
      });
    }

    res.json({
      approved: true,
      alreadySent,
      duplicatePrevented: alreadySent,
      draft: rows[0],
    });
  } catch (err) {
    next(err);
  }
});

router.post("/email-drafts/:draftId/send", async (req, res, next) => {
  try {
    const data = sendEmailSchema.parse(req.body);
    const draft = await deliverApprovedEmailDraft({
      companyId: req.companyId,
      draftId: req.params.draftId,
      provider: data.provider,
      approvedByUserId: req.user?.id || null,
      actorName: req.user?.name || "n8n Automation",
      actorRole: req.user?.role || "Automation",
      ipAddress: req.ip,
    });
    res.json({
      delivered: true,
      duplicatePrevented: Boolean(draft?.duplicatePrevented),
      draft,
    });
  } catch (err) {
    next(err);
  }
});

router.patch("/email-drafts/:draftId/status", async (req, res, next) => {
  try {
    const data = emailAutomationStatusSchema.parse(req.body);
    const { rows } = await pool.query(
      `UPDATE email_drafts
       SET automation_status = $3,
           status = COALESCE($4, status),
           updated_at = NOW()
       WHERE id = $1 AND company_id = $2
       RETURNING id, subject, status, automation_status AS "automationStatus", updated_at AS "updatedAt"`,
      [req.params.draftId, req.companyId, data.automationStatus, data.status || null]
    );
    if (!rows[0]) throw new HttpError(404, "Email draft not found.");
    res.json({ draft: rows[0] });
  } catch (err) {
    next(err);
  }
});

// Workflow D: Action Item deadline reminders & overdue tracking (deduplicated per day)
router.get("/reminders/due", async (req, res, next) => {
  try {
    const horizonHours = Math.min(168, Math.max(1, Number(req.query.horizonHours) || 24));

    // Automatically promote past-due Pending / In Progress items to Overdue
    await pool.query(
      `UPDATE action_items
       SET status = 'Overdue', updated_at = NOW()
       WHERE company_id = $1
         AND status IN ('Pending', 'In Progress')
         AND deadline_at IS NOT NULL
         AND deadline_at < NOW()`,
      [req.companyId]
    );

    const todayStr = new Date().toISOString().slice(0, 10);
    const { rows } = await pool.query(
      `SELECT ai.id, ai.meeting_id AS "meetingId", m.title AS "meetingTitle",
              ai.title, ai.description, ai.assignee_name AS "assigneeName",
              ai.deadline_at AS "deadlineAt", ai.priority, ai.status,
              ai.reminder_status AS "reminderStatus", ai.last_reminded_at AS "lastRemindedAt",
              COALESCE(u.email, '') AS "assigneeEmail"
       FROM action_items ai
       LEFT JOIN meetings m ON m.id = ai.meeting_id
       LEFT JOIN users u
         ON u.company_id = ai.company_id AND LOWER(u.name) = LOWER(ai.assignee_name)
       WHERE ai.company_id = $1
         AND ai.status IN ('Pending', 'In Progress', 'Overdue')
         AND ai.deadline_at IS NOT NULL
         AND ai.deadline_at <= NOW() + ($2 || ' hours')::interval
       ORDER BY ai.deadline_at ASC`,
      [req.companyId, String(horizonHours)]
    );

    const existingToday = await pool.query(
      `SELECT dedupe_key AS "dedupeKey"
       FROM action_item_reminders
       WHERE company_id = $1 AND created_at >= CURRENT_DATE`,
      [req.companyId]
    );
    const sentKeys = new Set(existingToday.rows.map((r) => r.dedupeKey));

    const nowMs = Date.now();
    const dueItems = [];
    for (const item of rows) {
      const deadlineMs = Date.parse(item.deadlineAt);
      const reminderType =
        item.status === "Overdue" || deadlineMs < nowMs
          ? "overdue"
          : deadlineMs - nowMs <= 24 * 3600_000 &&
            new Date(deadlineMs).toISOString().slice(0, 10) === todayStr
          ? "due_today"
          : "upcoming_due";
      const dedupeKey = `${item.id}:${reminderType}:${todayStr}`;
      if (sentKeys.has(dedupeKey)) continue;
      dueItems.push({ ...item, reminderType, dedupeKey });
    }

    res.json({
      totalDue: dueItems.length,
      upcomingItems: dueItems.filter((i) => i.reminderType !== "overdue"),
      overdueItems: dueItems.filter((i) => i.reminderType === "overdue"),
      items: dueItems,
    });
  } catch (err) {
    next(err);
  }
});

router.post("/reminders/:actionItemId/record", async (req, res, next) => {
  try {
    const data = recordReminderSchema.parse(req.body);
    const itemRes = await pool.query(
      `SELECT id, meeting_id AS "meetingId", title
       FROM action_items WHERE id = $1 AND company_id = $2 LIMIT 1`,
      [req.params.actionItemId, req.companyId]
    );
    const item = itemRes.rows[0];
    if (!item) throw new HttpError(404, "Action item not found.");

    const todayStr = new Date().toISOString().slice(0, 10);
    const dedupeKey =
      data.dedupeKey || `${item.id}:${data.reminderType}:${todayStr}`;

    const { rows } = await pool.query(
      `INSERT INTO action_item_reminders
         (company_id, action_item_id, meeting_id, reminder_type, dedupe_key, channel, status, sent_at, last_error)
       VALUES ($1,$2,$3,$4,$5,$6,$7, CASE WHEN $7 = 'sent' THEN NOW() ELSE NULL END, $8)
       ON CONFLICT (dedupe_key) DO UPDATE
       SET status = EXCLUDED.status,
           sent_at = COALESCE(EXCLUDED.sent_at, action_item_reminders.sent_at),
           last_error = EXCLUDED.last_error
       RETURNING id, action_item_id AS "actionItemId", reminder_type AS "reminderType",
                 dedupe_key AS "dedupeKey", status, sent_at AS "sentAt"`,
      [
        req.companyId,
        item.id,
        item.meetingId,
        data.reminderType,
        dedupeKey,
        data.channel,
        data.status,
        data.lastError || "",
      ]
    );

    await pool.query(
      `UPDATE action_items
       SET reminder_status = $3,
           last_reminded_at = CASE WHEN $3 = 'sent' THEN NOW() ELSE last_reminded_at END,
           updated_at = NOW()
       WHERE id = $1 AND company_id = $2`,
      [item.id, req.companyId, data.status]
    );

    await writeAuditLog({
      companyId: req.companyId,
      userId: req.user?.id || null,
      actorName: req.user?.name || "n8n Reminders",
      actorRole: req.user?.role || "Automation",
      action: "ACTION_ITEM_REMINDER_RECORDED",
      target: item.title,
      detail: `${data.reminderType} (${data.status}) via ${data.channel}`,
      ipAddress: req.ip,
    });

    res.json({ reminder: rows[0] });
  } catch (err) {
    next(err);
  }
});

// Workflow E: Failed webhook event listing and retry execution
router.get("/events/failed", async (req, res, next) => {
  try {
    const { rows } = await pool.query(
      `SELECT id, meeting_id AS "meetingId", event_type AS "eventType",
              idempotency_key AS "idempotencyKey", status, attempt_count AS "attemptCount",
              last_http_status AS "lastHttpStatus", last_error AS "lastError",
              next_retry_at AS "nextRetryAt", created_at AS "createdAt"
       FROM automation_webhook_events
       WHERE company_id = $1 AND status IN ('retrying', 'failed')
       ORDER BY created_at DESC
       LIMIT 30`,
      [req.companyId]
    );
    res.json({ events: rows });
  } catch (err) {
    next(err);
  }
});

router.post("/events/retry", async (req, res, next) => {
  try {
    const force = req.query?.force === "true" || req.body?.force === true;
    const results = await retryPendingWebhookEvents(req.companyId, { force });
    res.json({ retriedCount: results.length, results });
  } catch (err) {
    next(err);
  }
});

router.post("/events/n8n-error", async (req, res, next) => {
  try {
    const workflowName = String(req.body?.workflowName || "Unknown n8n workflow").slice(0, 200);
    const executionId = String(req.body?.executionId || "").slice(0, 100);
    const message = String(req.body?.message || "Unknown n8n error").slice(0, 800);
    await writeAuditLog({
      companyId: req.companyId,
      userId: req.user?.id || null,
      actorName: "n8n Error Handler",
      actorRole: "Automation",
      action: "N8N_WORKFLOW_ERROR",
      target: workflowName,
      detail: `executionId=${executionId} | ${message}`,
      ipAddress: req.ip,
    });
    res.status(201).json({ recorded: true });
  } catch (err) {
    next(err);
  }
});

async function refreshMicrosoftTokenForDiag(companyId, row, tokens) {
  if (!tokens?.refresh_token || !env.azureClientId || !env.azureClientSecret) {
    return { token: tokens?.access_token || "", refreshed: false, error: null };
  }
  const isPersonal =
    tokens.account_type === "personal" ||
    tokens.tenant_id === "9188040d-6c67-4c5b-b112-36a304b66dad";
  const tenantId = isPersonal
    ? "common"
    : tokens.tenant_id ||
      row.config?.tenantId ||
      env.azureTenantId ||
      (env.allowPersonalMsAccounts ? "common" : "");
  const scope =
    tokens.scope ||
    (row.providerKey === "int_outlook"
      ? "openid profile offline_access User.Read Mail.Send Mail.ReadWrite"
      : "openid profile offline_access User.Read Calendars.Read");
  const resp = await fetch(
    `https://login.microsoftonline.com/${encodeURIComponent(tenantId)}/oauth2/v2.0/token`,
    {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        client_id: row.config?.clientId || env.azureClientId,
        client_secret: env.azureClientSecret,
        refresh_token: tokens.refresh_token,
        scope,
        grant_type: "refresh_token",
      }),
    }
  );
  const body = await resp.json().catch(() => ({}));
  if (!resp.ok || !body.access_token) {
    return {
      token: "",
      refreshed: false,
      error: body.error_description || body.error || `HTTP ${resp.status}`,
    };
  }
  const nextTokens = {
    ...tokens,
    ...body,
    refresh_token: body.refresh_token || tokens.refresh_token,
    expires_at: Date.now() + (Number(body.expires_in) || 3600) * 1000,
  };
  await pool.query(
    `UPDATE integrations SET token_encrypted = $3, updated_at = NOW()
     WHERE company_id = $1 AND provider_key = $2`,
    [companyId, row.providerKey, encryptToken(nextTokens)]
  );
  return { token: nextTokens.access_token, refreshed: true, scope: nextTokens.scope || scope, error: null };
}

router.get("/integrations-health", async (req, res, next) => {
  try {
    const [intRes, sttHealth] = await Promise.all([
      pool.query(
        `SELECT company_id AS "companyId", provider_key AS "providerKey", status,
                token_encrypted AS "tokenEncrypted", config_json AS config, updated_at AS "updatedAt"
         FROM integrations
         WHERE company_id = $1 AND provider_key IN ('int_outlook', 'int_teams', 'int_m365')
         ORDER BY provider_key ASC`,
        [req.companyId]
      ),
      checkSttWorkerHealth().catch((err) => ({ ok: false, error: err?.message || "STT check failed" })),
    ]);

    let llmHealth = { configured: Boolean(env.llmApiUrl), model: env.llmModel || null, reachable: false };
    if (env.llmApiUrl) {
      try {
        const modelsUrl =
          env.llmProvider === "ollama" && !/\/v1$/i.test(env.llmApiUrl)
            ? `${env.llmApiUrl}/api/tags`
            : `${env.llmApiUrl}/models`;
        const lr = await fetch(modelsUrl, { signal: AbortSignal.timeout(8000) });
        llmHealth.reachable = lr.ok;
        llmHealth.status = lr.status;
      } catch (err) {
        llmHealth.error = err?.message || "LLM unreachable";
      }
    }

    const providers = {};
    for (const row of intRes.rows) {
      const entry = {
        status: row.status,
        hasToken: Boolean(row.tokenEncrypted),
        connectedEmail: row.config?.connectedAccountEmail || null,
        accountType: row.config?.connectedAccountType || null,
        updatedAt: row.updatedAt,
      };
      if (row.tokenEncrypted) {
        const tokens = decryptToken(row.tokenEncrypted);
        entry.tokenAccountType = tokens?.account_type || null;
        entry.tokenTenantId = tokens?.tenant_id || null;
        entry.grantedScopes = tokens?.scope || null;
        entry.hasRefreshToken = Boolean(tokens?.refresh_token);
        entry.expired = Boolean(tokens?.expires_at && Date.now() >= Number(tokens.expires_at) - 60_000);

        let activeToken = tokens?.access_token || "";
        if (entry.expired || !activeToken) {
          const ref = await refreshMicrosoftTokenForDiag(req.companyId, row, tokens);
          entry.refreshAttempted = true;
          entry.refreshOk = !ref.error;
          if (ref.error) entry.refreshError = ref.error;
          if (ref.scope) entry.grantedScopes = ref.scope;
          activeToken = ref.token;
        }

        if (activeToken) {
          const meRes = await fetch(
            "https://graph.microsoft.com/v1.0/me?$select=displayName,mail,userPrincipalName",
            { headers: { Authorization: `Bearer ${activeToken}` } }
          ).catch(() => null);
          entry.graphMeStatus = meRes ? meRes.status : 0;
          if (meRes?.ok) {
            const me = await meRes.json().catch(() => ({}));
            entry.graphEmail = me.mail || me.userPrincipalName || null;
          }
          if (row.providerKey === "int_teams") {
            const calRes = await fetch(
              "https://graph.microsoft.com/v1.0/me/calendarView?startDateTime=" +
                encodeURIComponent(new Date(Date.now() - 86_400_000).toISOString()) +
                "&endDateTime=" +
                encodeURIComponent(new Date(Date.now() + 86_400_000).toISOString()) +
                "&$top=1",
              { headers: { Authorization: `Bearer ${activeToken}` } }
            ).catch(() => null);
            entry.calendarsReadStatus = calRes ? calRes.status : 0;
            if (calRes && !calRes.ok) {
              const e = await calRes.json().catch(() => ({}));
              entry.calendarsReadError = e?.error?.message || `HTTP ${calRes.status}`;
            }
          }
          if (row.providerKey === "int_outlook") {
            const scopeStr = String(entry.grantedScopes || "");
            entry.hasMailSendScope = scopeStr.toLowerCase().includes("mail.send");
          }
        }
      }
      providers[row.providerKey] = entry;
    }

    res.json({
      companyId: req.companyId,
      stt: sttHealth,
      llm: llmHealth,
      n8nWebhookConfigured: Boolean(env.n8nMomWebhookUrl),
      providers,
    });
  } catch (err) {
    next(err);
  }
});

router.post("/meetings", async (req, res, next) => {
  try {
    const data = z
      .object({
        title: z.string().min(2).max(240),
        project: z.string().max(120).optional().default(""),
        participants: z
          .array(
            z.object({
              displayName: z.string().min(1).max(120),
              email: z.string().email().optional().or(z.literal("")),
            })
          )
          .default([]),
      })
      .parse(req.body);

    const { rows } = await pool.query(
      `INSERT INTO meetings (company_id, title, project, status, capture_mode)
       VALUES ($1,$2,$3,'Completed','local_microphone')
       RETURNING id, title, project, status, created_at AS "createdAt"`,
      [req.companyId, data.title, data.project]
    );
    const meeting = rows[0];
    for (const p of data.participants) {
      await pool.query(
        `INSERT INTO meeting_participants (company_id, meeting_id, display_name, email, consent_confirmed)
         VALUES ($1,$2,$3,$4,true)`,
        [req.companyId, meeting.id, p.displayName, p.email || ""]
      );
    }
    res.status(201).json({ meeting });
  } catch (err) {
    next(err);
  }
});

router.post(
  "/meetings/:meetingId/process-audio",
  automationAudioUpload.single("media"),
  async (req, res, next) => {
    try {
      if (!req.file) {
        throw new HttpError(400, "Audio file is required under field 'media'.");
      }
      const { rows } = await pool.query(
        `INSERT INTO recordings
           (company_id, meeting_id, recording_type, file_name, storage_path, mime_type, size_bytes, duration_seconds, processing_status, consent_confirmed)
         VALUES ($1,$2,'audio_only',$3,$4,$5,$6,$7,'processing',true)
         RETURNING id, file_name AS "fileName", storage_path AS "storagePath"`,
        [
          req.companyId,
          req.params.meetingId,
          req.file.filename,
          req.file.path,
          req.file.mimetype || "audio/wav",
          req.file.size,
          Number(req.body?.durationSeconds || 5),
        ]
      );
      const processing = await processMeetingPipeline({
        companyId: req.companyId,
        user: req.user,
        meetingId: req.params.meetingId,
        recordingId: rows[0].id,
        language: req.body?.language || "en",
        forceTranscribe: true,
        ipAddress: req.ip,
      });

      const [trRes, sumRes, aiRes, draftRes] = await Promise.all([
        pool.query(`SELECT id, full_text AS "fullText" FROM transcripts WHERE meeting_id = $1 AND company_id = $2`, [
          req.params.meetingId,
          req.companyId,
        ]),
        pool.query(`SELECT id, ai_provider AS "aiProvider", summary_json AS summary FROM meeting_summaries WHERE meeting_id = $1 AND company_id = $2`, [
          req.params.meetingId,
          req.companyId,
        ]),
        pool.query(`SELECT id, title, assignee_name AS "assigneeName", deadline_at AS "deadlineAt", status FROM action_items WHERE meeting_id = $1 AND company_id = $2 ORDER BY created_at ASC`, [
          req.params.meetingId,
          req.companyId,
        ]),
        pool.query(`SELECT id, subject, recipients_json AS recipients, status, automation_status AS "automationStatus" FROM email_drafts WHERE meeting_id = $1 AND company_id = $2 ORDER BY updated_at DESC LIMIT 1`, [
          req.params.meetingId,
          req.companyId,
        ]),
      ]);

      res.json({
        recordingId: rows[0].id,
        processing,
        transcript: trRes.rows[0] || null,
        summary: sumRes.rows[0] || null,
        actionItems: aiRes.rows,
        emailDraft: draftRes.rows[0] || null,
      });
    } catch (err) {
      if (req.file?.path) fs.promises.unlink(req.file.path).catch(() => {});
      next(err);
    }
  }
);

router.post("/action-items", async (req, res, next) => {
  try {
    const data = z
      .object({
        meetingId: z.string().uuid().optional().nullable(),
        title: z.string().min(2).max(240),
        assigneeName: z.string().max(120).default("Assignee"),
        deadlineAt: z.string(),
        status: z.enum(["Pending", "In Progress", "Completed", "Overdue"]).default("Pending"),
      })
      .parse(req.body);
    const { rows } = await pool.query(
      `INSERT INTO action_items (company_id, meeting_id, assignee_name, title, deadline_at, priority, status)
       VALUES ($1,$2,$3,$4,$5,'Medium',$6)
       RETURNING id, title, assignee_name AS "assigneeName", deadline_at AS "deadlineAt", status`,
      [req.companyId, data.meetingId || null, data.assigneeName, data.title, data.deadlineAt, data.status]
    );
    res.status(201).json({ actionItem: rows[0] });
  } catch (err) {
    next(err);
  }
});

router.patch("/email-drafts/:draftId/recipients", async (req, res, next) => {
  try {
    const { recipients } = z
      .object({ recipients: z.array(z.string().email()).min(1) })
      .parse(req.body);
    const { rows } = await pool.query(
      `UPDATE email_drafts SET recipients_json = $3, updated_at = NOW()
       WHERE id = $1 AND company_id = $2
       RETURNING id, subject, recipients_json AS recipients, status, automation_status AS "automationStatus"`,
      [req.params.draftId, req.companyId, JSON.stringify(recipients)]
    );
    if (!rows[0]) throw new HttpError(404, "Email draft not found.");
    res.json({ draft: rows[0] });
  } catch (err) {
    next(err);
  }
});

router.get("/meetings/latest", async (req, res, next) => {
  try {
    const mtgRes = await pool.query(
      `SELECT id, title, project, meeting_date AS "meetingDate", duration_minutes AS "durationMinutes",
              capture_mode AS "captureMode", created_by_user_id AS "createdByUserId", created_at AS "createdAt"
       FROM meetings
       WHERE company_id = $1
       ORDER BY created_at DESC LIMIT 1`,
      [req.companyId]
    );
    const meeting = mtgRes.rows[0] || null;
    if (!meeting) return res.json({ meeting: null });

    const [recRes, trRes, sumRes, aiRes, draftRes, sender] = await Promise.all([
      pool.query(
        `SELECT id, file_name AS "fileName", storage_path AS "storagePath", mime_type AS "mimeType",
                size_bytes AS "sizeBytes", processing_status AS "processingStatus", storage_deleted AS "storageDeleted", created_at AS "createdAt"
         FROM recordings WHERE meeting_id = $1 AND company_id = $2 ORDER BY created_at DESC`,
        [meeting.id, req.companyId]
      ),
      pool.query(
        `SELECT id, provider, language, segments_json AS segments, full_text AS "fullText", updated_at AS "updatedAt"
         FROM transcripts WHERE meeting_id = $1 AND company_id = $2 LIMIT 1`,
        [meeting.id, req.companyId]
      ),
      pool.query(
        `SELECT id, ai_provider AS "aiProvider", summary_json AS summary, updated_at AS "updatedAt"
         FROM meeting_summaries WHERE meeting_id = $1 AND company_id = $2 LIMIT 1`,
        [meeting.id, req.companyId]
      ),
      pool.query(
        `SELECT id, title, assignee_name AS "assigneeName", description, deadline_at AS "deadlineAt", status
         FROM action_items WHERE meeting_id = $1 AND company_id = $2 ORDER BY created_at ASC`,
        [meeting.id, req.companyId]
      ),
      pool.query(
        `SELECT id, subject, body, recipients_json AS recipients, status, automation_status AS "automationStatus", sent_at AS "sentAt", updated_at AS "updatedAt"
         FROM email_drafts WHERE meeting_id = $1 AND company_id = $2 ORDER BY updated_at DESC LIMIT 1`,
        [meeting.id, req.companyId]
      ),
      resolveMeetingSenderIdentity({ companyId: req.companyId, meetingId: meeting.id }),
    ]);

    res.json({
      meeting,
      resolvedSender: sender,
      recordings: recRes.rows.map((r) => ({
        ...r,
        fileExistsOnDisk: Boolean(r.storagePath && fs.existsSync(r.storagePath)),
      })),
      transcript: trRes.rows[0] || null,
      summary: sumRes.rows[0] || null,
      actionItems: aiRes.rows,
      emailDraft: draftRes.rows[0] || null,
    });
  } catch (err) {
    next(err);
  }
});

router.get("/recordings/:id/download", async (req, res, next) => {
  try {
    const { rows } = await pool.query(
      `SELECT id, file_name AS "fileName", storage_path AS "storagePath", storage_deleted AS "storageDeleted"
       FROM recordings WHERE id = $1 AND company_id = $2 LIMIT 1`,
      [req.params.id, req.companyId]
    );
    const rec = rows[0];
    if (!rec) throw new HttpError(404, "Recording not found.");
    if (rec.storageDeleted || !fs.existsSync(rec.storagePath)) {
      throw new HttpError(404, "Audio file missing or cleaned.");
    }
    res.download(rec.storagePath, rec.fileName);
  } catch (err) {
    next(err);
  }
});

router.delete("/meetings/:meetingId", async (req, res, next) => {
  try {
    const recRes = await pool.query(
      `SELECT storage_path AS "storagePath" FROM recordings WHERE meeting_id = $1 AND company_id = $2`,
      [req.params.meetingId, req.companyId]
    );
    for (const r of recRes.rows) {
      if (r.storagePath) fs.promises.unlink(r.storagePath).catch(() => {});
    }
    await pool.query(`DELETE FROM recordings WHERE meeting_id = $1 AND company_id = $2`, [
      req.params.meetingId,
      req.companyId,
    ]);
    await pool.query(`DELETE FROM action_items WHERE meeting_id = $1 AND company_id = $2`, [
      req.params.meetingId,
      req.companyId,
    ]);
    await pool.query(`DELETE FROM email_drafts WHERE meeting_id = $1 AND company_id = $2`, [
      req.params.meetingId,
      req.companyId,
    ]);
    await pool.query(`DELETE FROM meetings WHERE id = $1 AND company_id = $2`, [
      req.params.meetingId,
      req.companyId,
    ]);
    res.json({ deleted: true });
  } catch (err) {
    next(err);
  }
});

export default router;
