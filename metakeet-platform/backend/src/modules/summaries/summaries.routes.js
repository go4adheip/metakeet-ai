import { Router } from "express";
import { pool } from "../../db/pool.js";
import { authenticate } from "../../middleware/auth.js";
import { HttpError } from "../../middleware/errorHandler.js";
import { writeAuditLog } from "../../services/audit.js";
import {
  createOrUpdateMeetingEmailDraft,
  generateMeetingSummaryFromDb,
  summarySchema,
  syncActionItemsFromSummary,
} from "../../services/meetingProcessing.service.js";
import { dispatchMeetingCompletedEvent } from "../../services/automationWebhook.service.js";

const router = Router();
router.use(authenticate);

router.get("/", async (req, res, next) => {
  try {
    const { rows } = await pool.query(
      `SELECT ms.id, ms.meeting_id AS "meetingId", m.title AS "meetingTitle",
              m.meeting_date AS "meetingDate", m.duration_minutes AS "durationMinutes",
              ms.summary_json AS summary, ms.ai_provider AS "aiProvider",
              ms.updated_at AS "updatedAt"
       FROM meeting_summaries ms
       JOIN meetings m ON m.id = ms.meeting_id
       WHERE ms.company_id = $1
       ORDER BY m.meeting_date DESC`,
      [req.companyId]
    );
    res.json({ summaries: rows });
  } catch (err) {
    next(err);
  }
});

router.put("/:meetingId", async (req, res, next) => {
  try {
    const data = summarySchema.parse(req.body);
    const mtg = await pool.query(
      `SELECT id, title FROM meetings WHERE id = $1 AND company_id = $2 LIMIT 1`,
      [req.params.meetingId, req.companyId]
    );
    if (!mtg.rows[0]) throw new HttpError(404, "Meeting not found.");

    const { rows } = await pool.query(
      `INSERT INTO meeting_summaries (company_id, meeting_id, summary_json, ai_provider)
       VALUES ($1,$2,$3,'manual')
       ON CONFLICT (meeting_id) DO UPDATE
       SET summary_json = $3, updated_at = NOW()
       RETURNING id, meeting_id AS "meetingId", summary_json AS summary, ai_provider AS "aiProvider", updated_at AS "updatedAt"`,
      [req.companyId, req.params.meetingId, JSON.stringify(data)]
    );

    await writeAuditLog({
      companyId: req.companyId,
      userId: req.user.id,
      actorName: req.user.name,
      actorRole: req.user.role,
      action: "SUMMARY_SAVED",
      target: mtg.rows[0].title,
      ipAddress: req.ip,
    });

    res.json({ summary: rows[0] });
  } catch (err) {
    next(err);
  }
});

router.post("/:meetingId/generate", async (req, res, next) => {
  try {
    const summaryRow = await generateMeetingSummaryFromDb({
      companyId: req.companyId,
      user: req.user,
      meetingId: req.params.meetingId,
      ipAddress: req.ip,
    });

    const mtg = await pool.query(
      `SELECT title FROM meetings WHERE id = $1 AND company_id = $2 LIMIT 1`,
      [req.params.meetingId, req.companyId]
    );

    const actionItemsCreated = await syncActionItemsFromSummary({
      companyId: req.companyId,
      meetingId: req.params.meetingId,
      summary: summaryRow.summary,
    });

    const emailDraftCreated = Boolean(
      await createOrUpdateMeetingEmailDraft({
        companyId: req.companyId,
        userId: req.user.id,
        meetingId: req.params.meetingId,
        meetingTitle: mtg.rows[0]?.title || "Meeting",
        summary: summaryRow.summary,
        senderName: req.user?.name || "METAKEET AI",
      })
    );

    const n8nEvent = await dispatchMeetingCompletedEvent({
      companyId: req.companyId,
      meetingId: req.params.meetingId,
      userId: req.user.id,
    });

    res.json({
      summary: summaryRow,
      actionItemsCreated,
      emailDraftCreated,
      n8nEvent,
    });
  } catch (err) {
    next(err);
  }
});

export default router;
