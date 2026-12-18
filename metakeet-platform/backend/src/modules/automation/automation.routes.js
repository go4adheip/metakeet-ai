import crypto from "node:crypto";
import { Router } from "express";
import { z } from "zod";
import { env } from "../../config/env.js";
import { pool } from "../../db/pool.js";
import { authenticate } from "../../middleware/auth.js";
import { HttpError } from "../../middleware/errorHandler.js";
import { writeAuditLog } from "../../services/audit.js";
import {
  fetchTeamsCalendarMeetings,
  getValidTeamsToken,
} from "../integrations/teamsGraph.service.js";

const router = Router();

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
 * Sends a non-blocking MOM/summary completion event to a self-hosted n8n webhook
 * when N8N_MOM_WEBHOOK_URL is configured.
 */
export async function notifyMomReadyWebhook(payload) {
  if (!env.n8nMomWebhookUrl) return { sent: false, reason: "N8N_MOM_WEBHOOK_URL not configured" };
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

async function resolveCompanyIdForAutomation(req) {
  const explicit =
    req.query?.companyId ||
    req.body?.companyId ||
    req.headers["x-company-id"] ||
    "";
  if (explicit) return String(explicit);

  const teamsInt = await pool.query(
    `SELECT company_id AS "companyId"
     FROM integrations
     WHERE provider_key IN ('int_teams', 'int_m365') AND status = 'Connected'
     ORDER BY updated_at DESC LIMIT 1`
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

export default router;
