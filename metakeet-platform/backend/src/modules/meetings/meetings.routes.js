import { Router } from "express";
import { z } from "zod";
import { pool } from "../../db/pool.js";
import { authenticate, requireRole } from "../../middleware/auth.js";
import { HttpError } from "../../middleware/errorHandler.js";
import { writeAuditLog } from "../../services/audit.js";
import { processMeetingPipeline } from "../../services/meetingProcessing.service.js";

const router = Router();
router.use(authenticate);

const meetingCreateSchema = z.object({
  title: z.string().min(2).max(200),
  departmentId: z.string().uuid().optional().nullable(),
  project: z.string().max(120).optional(),
  meetingDate: z.string().optional(),
  durationMinutes: z.number().int().min(0).max(1440).default(0),
  status: z.enum(["Scheduled", "Recording", "Completed"]).default("Completed"),
  captureMode: z.string().max(60).default("local_microphone"),
  teamsMeetingId: z.string().max(200).optional(),
  participants: z
    .array(
      z.object({
        displayName: z.string().min(1),
        email: z.string().optional(),
        consentConfirmed: z.boolean().default(false),
      })
    )
    .default([]),
  decisions: z.array(z.string()).default([]),
  unresolvedIssues: z.array(z.string()).default([]),
  postponedItems: z.array(z.string()).default([]),
});

router.get("/analytics/dashboard", async (req, res, next) => {
  try {
    const [mtgStats, taskStats, weeklyRows, recentMeetings, pendingTasks] =
      await Promise.all([
        pool.query(
          `SELECT
             COUNT(*) FILTER (WHERE status <> 'Scheduled')::int AS "totalMeetings",
             COUNT(*) FILTER (WHERE status <> 'Scheduled' AND meeting_date >= NOW() - INTERVAL '7 days')::int AS "meetingsThisWeek",
             COALESCE(ROUND(SUM(duration_minutes) FILTER (WHERE status <> 'Scheduled') / 60.0, 1), 0)::float AS "totalMeetingHours",
             COALESCE(ROUND(AVG(duration_minutes) FILTER (WHERE status <> 'Scheduled')), 0)::int AS "averageMeetingDuration",
             (SELECT COUNT(*)::int FROM meeting_summaries ms WHERE ms.company_id = $1) AS "aiSummariesGenerated"
           FROM meetings
           WHERE company_id = $1`,
          [req.companyId]
        ),
        pool.query(
          `SELECT
             COUNT(*) FILTER (WHERE status IN ('Pending', 'In Progress'))::int AS "pendingActionItems",
             COUNT(*) FILTER (WHERE status = 'Completed')::int AS "completedActionItems",
             COUNT(*) FILTER (WHERE status = 'Overdue')::int AS "overdueTasks",
             COUNT(*) FILTER (WHERE status = 'In Progress')::int AS "inProgressTasks",
             COUNT(*) FILTER (WHERE status = 'Pending')::int AS "openPendingTasks"
           FROM action_items
           WHERE company_id = $1`,
          [req.companyId]
        ),
        pool.query(
          `SELECT
             TO_CHAR(d::date, 'Dy') AS day,
             TO_CHAR(d::date, 'Mon DD') AS "fullDate",
             COUNT(m.id)::int AS meetings,
             COALESCE(ROUND(SUM(m.duration_minutes) / 60.0, 2), 0)::float AS hours
           FROM generate_series((CURRENT_DATE - INTERVAL '6 days')::date, CURRENT_DATE::date, '1 day') AS d
           LEFT JOIN meetings m
             ON m.company_id = $1
            AND m.status <> 'Scheduled'
            AND m.meeting_date::date = d::date
           GROUP BY d::date
           ORDER BY d::date ASC`,
          [req.companyId]
        ),
        pool.query(
          `SELECT m.id, m.title, m.project, m.meeting_date AS date,
                  m.duration_minutes AS "durationMinutes", m.status,
                  m.capture_mode AS "captureMode",
                  d.name AS department,
                  (SELECT COUNT(*)::int FROM meeting_participants mp WHERE mp.meeting_id = m.id) AS "participantCount",
                  EXISTS(SELECT 1 FROM meeting_summaries ms WHERE ms.meeting_id = m.id) AS "hasSummary"
           FROM meetings m
           LEFT JOIN departments d ON d.id = m.department_id
           WHERE m.company_id = $1
           ORDER BY m.meeting_date DESC
           LIMIT 5`,
          [req.companyId]
        ),
        pool.query(
          `SELECT id, title, assignee_name AS assignee, department_name AS department,
                  deadline_at AS "deadlineAt", priority, status
           FROM action_items
           WHERE company_id = $1 AND status <> 'Completed'
           ORDER BY deadline_at ASC NULLS LAST, created_at DESC
           LIMIT 6`,
          [req.companyId]
        ),
      ]);

    const m = mtgStats.rows[0];
    const t = taskStats.rows[0];

    res.json({
      kpis: {
        totalMeetings: m.totalMeetings,
        meetingsThisWeek: m.meetingsThisWeek,
        totalMeetingHours: m.totalMeetingHours,
        aiSummariesGenerated: m.aiSummariesGenerated,
        pendingActionItems: t.pendingActionItems,
        completedActionItems: t.completedActionItems,
        overdueTasks: t.overdueTasks,
        averageMeetingDuration: m.averageMeetingDuration,
      },
      weeklyActivity: weeklyRows.rows,
      actionProgress: [
        { name: "Completed", value: t.completedActionItems, color: "#10b981" },
        { name: "In Progress", value: t.inProgressTasks, color: "#2563eb" },
        { name: "Pending", value: t.openPendingTasks, color: "#f59e0b" },
        { name: "Overdue", value: t.overdueTasks, color: "#ef4444" },
      ],
      recentMeetings: recentMeetings.rows,
      pendingTasks: pendingTasks.rows,
    });
  } catch (err) {
    next(err);
  }
});

router.get("/analytics/team", async (req, res, next) => {
  try {
    const days = Math.min(365, Math.max(1, Number(req.query.days) || 30));
    const [deptRows, empRows, projectRows] = await Promise.all([
      pool.query(
        `SELECT d.name AS department,
                COUNT(DISTINCT m.id)::int AS meetings,
                COUNT(DISTINCT ai.id) FILTER (WHERE ai.status = 'Completed')::int AS completed,
                COUNT(DISTINCT ai.id) FILTER (WHERE ai.status = 'Overdue')::int AS overdue
         FROM departments d
         LEFT JOIN meetings m
           ON m.department_id = d.id
          AND m.company_id = $1
          AND m.meeting_date >= NOW() - ($2 || ' days')::interval
         LEFT JOIN action_items ai
           ON ai.company_id = $1 AND ai.department_name = d.name
         WHERE d.company_id = $1
         GROUP BY d.id, d.name
         ORDER BY d.name ASC`,
        [req.companyId, String(days)]
      ),
      pool.query(
        `SELECT u.name,
                COUNT(DISTINCT mp.meeting_id)::int AS meetings
         FROM users u
         LEFT JOIN meeting_participants mp
           ON mp.company_id = $1 AND LOWER(mp.display_name) = LOWER(u.name)
         WHERE u.company_id = $1
         GROUP BY u.id, u.name
         ORDER BY meetings DESC, u.name ASC`,
        [req.companyId]
      ),
      pool.query(
        `SELECT project, COUNT(*)::int AS meetings, COALESCE(SUM(duration_minutes), 0)::int AS "totalMinutes"
         FROM meetings
         WHERE company_id = $1 AND project <> '' AND meeting_date >= NOW() - ($2 || ' days')::interval
         GROUP BY project
         ORDER BY meetings DESC`,
        [req.companyId, String(days)]
      ),
    ]);

    res.json({
      days,
      departments: deptRows.rows,
      employees: empRows.rows,
      projects: projectRows.rows,
    });
  } catch (err) {
    next(err);
  }
});

router.get("/", async (req, res, next) => {
  try {
    const { rows } = await pool.query(
      `SELECT m.id, m.title, m.project, m.meeting_date AS date,
              m.duration_minutes AS "durationMinutes", m.status,
              m.capture_mode AS "captureMode", m.teams_meeting_id AS "teamsMeetingId",
              m.decisions_json AS decisions,
              m.unresolved_issues_json AS "unresolvedIssues",
              m.postponed_items_json AS "postponedItems",
              d.name AS department,
              EXISTS(SELECT 1 FROM meeting_summaries ms WHERE ms.meeting_id = m.id) AS "hasSummary",
              EXISTS(SELECT 1 FROM transcripts tr WHERE tr.meeting_id = m.id) AS "hasTranscript",
              (SELECT COUNT(*)::int FROM action_items ai WHERE ai.meeting_id = m.id) AS "actionItemCount",
              COALESCE((SELECT json_agg(mp.display_name) FROM meeting_participants mp WHERE mp.meeting_id = m.id), '[]'::json) AS participants
       FROM meetings m
       LEFT JOIN departments d ON d.id = m.department_id
       WHERE m.company_id = $1
       ORDER BY m.meeting_date DESC`,
      [req.companyId]
    );
    res.json({ meetings: rows });
  } catch (err) {
    next(err);
  }
});

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

router.get("/:id", async (req, res, next) => {
  try {
    if (!UUID_RE.test(req.params.id)) {
      throw new HttpError(400, "Invalid meeting ID.");
    }
    const { rows } = await pool.query(
      `SELECT m.id, m.title, m.project, m.meeting_date AS date,
              m.duration_minutes AS "durationMinutes", m.status,
              m.capture_mode AS "captureMode", m.teams_meeting_id AS "teamsMeetingId",
              m.decisions_json AS decisions,
              m.unresolved_issues_json AS "unresolvedIssues",
              m.postponed_items_json AS "postponedItems",
              d.name AS department,
              (SELECT ms.summary_json FROM meeting_summaries ms WHERE ms.meeting_id = m.id LIMIT 1) AS summary,
              (SELECT tr.segments_json FROM transcripts tr WHERE tr.meeting_id = m.id LIMIT 1) AS transcript,
              COALESCE((SELECT json_agg(mp.display_name) FROM meeting_participants mp WHERE mp.meeting_id = m.id), '[]'::json) AS participants
       FROM meetings m
       LEFT JOIN departments d ON d.id = m.department_id
       WHERE m.id = $1 AND m.company_id = $2
       LIMIT 1`,
      [req.params.id, req.companyId]
    );
    if (!rows[0]) throw new HttpError(404, "Meeting not found.");

    const [actionsRes, draftsRes, recordingsRes] = await Promise.all([
      pool.query(
        `SELECT id, meeting_id AS "meetingId", assignee_name AS "assigneeName",
                department_name AS "departmentName", title, description,
                deadline_at AS "deadlineAt", priority, status, created_at AS "createdAt",
                (deadline_at IS NOT NULL AND deadline_at < NOW() AND status NOT IN ('Completed', 'Cancelled')) AS "isOverdue"
         FROM action_items
         WHERE meeting_id = $1 AND company_id = $2
         ORDER BY deadline_at ASC NULLS LAST, created_at DESC`,
        [req.params.id, req.companyId]
      ),
      pool.query(
        `SELECT id, meeting_id AS "meetingId", subject, body,
                recipients_json AS recipients, status,
                automation_status AS "automationStatus", provider,
                sent_at AS "sentAt", updated_at AS "updatedAt"
         FROM email_drafts
         WHERE meeting_id = $1 AND company_id = $2
         ORDER BY updated_at DESC`,
        [req.params.id, req.companyId]
      ),
      pool.query(
        `SELECT id, meeting_id AS "meetingId", recording_type AS "recordingType",
                file_name AS "fileName", mime_type AS "mimeType",
                size_bytes AS "sizeBytes", duration_seconds AS "durationSeconds",
                processing_status AS "processingStatus",
                consent_confirmed AS "consentConfirmed",
                retention_expires_at AS "retentionExpiresAt",
                created_at AS "createdAt"
         FROM recordings
         WHERE meeting_id = $1 AND company_id = $2
         ORDER BY created_at DESC`,
        [req.params.id, req.companyId]
      ),
    ]);

    res.json({
      meeting: {
        ...rows[0],
        actionItems: actionsRes.rows,
        emailDrafts: draftsRes.rows,
        recordings: recordingsRes.rows,
      },
    });
  } catch (err) {
    next(err);
  }
});

router.post("/", async (req, res, next) => {
  try {
    const data = meetingCreateSchema.parse(req.body);
    const client = await pool.connect();
    let meeting;
    try {
      await client.query("BEGIN");
      const mtgRes = await client.query(
        `INSERT INTO meetings (company_id, department_id, created_by_user_id, title, project, meeting_date, duration_minutes, status, capture_mode, teams_meeting_id, decisions_json, unresolved_issues_json, postponed_items_json)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)
         RETURNING id, title, project, meeting_date AS date, duration_minutes AS "durationMinutes", status, capture_mode AS "captureMode"`,
        [
          req.companyId,
          data.departmentId || null,
          req.user.id,
          data.title.trim(),
          data.project || "",
          data.meetingDate || new Date().toISOString(),
          data.durationMinutes,
          data.status,
          data.captureMode,
          data.teamsMeetingId || "",
          JSON.stringify(data.decisions),
          JSON.stringify(data.unresolvedIssues),
          JSON.stringify(data.postponedItems),
        ]
      );
      meeting = mtgRes.rows[0];

      for (const p of data.participants) {
        await client.query(
          `INSERT INTO meeting_participants (company_id, meeting_id, display_name, email, consent_confirmed)
           VALUES ($1,$2,$3,$4,$5)`,
          [req.companyId, meeting.id, p.displayName, p.email || "", p.consentConfirmed]
        );
      }
      await client.query("COMMIT");
    } catch (err) {
      await client.query("ROLLBACK");
      throw err;
    } finally {
      client.release();
    }

    await writeAuditLog({
      companyId: req.companyId,
      userId: req.user.id,
      actorName: req.user.name,
      actorRole: req.user.role,
      action: "MEETING_CREATED",
      target: meeting.title,
      detail: `Mode: ${meeting.captureMode}, Duration: ${meeting.durationMinutes} min`,
      ipAddress: req.ip,
    });

    res.status(201).json({ meeting });
  } catch (err) {
    next(err);
  }
});

router.post("/:id/process", async (req, res, next) => {
  try {
    const { language = "en", forceTranscribe = false } = req.body || {};
    const processing = await processMeetingPipeline({
      companyId: req.companyId,
      user: req.user,
      meetingId: req.params.id,
      language,
      forceTranscribe: Boolean(forceTranscribe),
      ipAddress: req.ip,
    });
    res.json({ processing });
  } catch (err) {
    next(err);
  }
});

router.delete(
  "/:id",
  requireRole(["Super Admin", "Company Admin", "Manager"]),
  async (req, res, next) => {
    try {
      const { rowCount } = await pool.query(
        `DELETE FROM meetings WHERE id = $1 AND company_id = $2`,
        [req.params.id, req.companyId]
      );
      if (rowCount === 0) throw new HttpError(404, "Meeting not found.");
      res.json({ deleted: true });
    } catch (err) {
      next(err);
    }
  }
);

export default router;
