import { Router } from "express";
import { z } from "zod";
import { pool } from "../../db/pool.js";
import { authenticate } from "../../middleware/auth.js";
import { HttpError } from "../../middleware/errorHandler.js";
import { writeAuditLog } from "../../services/audit.js";
import { deliverApprovedEmailDraft } from "../../services/emailDelivery.service.js";

const router = Router();
router.use(authenticate);

const draftSchema = z.object({
  meetingId: z.string().uuid().optional().nullable(),
  subject: z.string().min(2).max(240),
  body: z.string().min(5),
  recipients: z.array(z.string().email()).default([]),
});

const sendSchema = z.object({
  provider: z.enum(["Gmail", "Outlook"]),
  explicitApproval: z.literal(true),
});

router.get("/drafts", async (req, res, next) => {
  try {
    const { rows } = await pool.query(
      `SELECT ed.id, ed.meeting_id AS "meetingId", m.title AS "meetingTitle",
              ed.subject, ed.body, ed.recipients_json AS recipients,
              ed.status, ed.automation_status AS "automationStatus",
              ed.provider, ed.sent_at AS "sentAt", ed.updated_at AS "updatedAt"
       FROM email_drafts ed
       LEFT JOIN meetings m ON m.id = ed.meeting_id
       WHERE ed.company_id = $1
       ORDER BY ed.updated_at DESC`,
      [req.companyId]
    );
    res.json({ drafts: rows });
  } catch (err) {
    next(err);
  }
});

router.post("/drafts", async (req, res, next) => {
  try {
    const data = draftSchema.parse(req.body);
    if (data.meetingId) {
      const mRes = await pool.query(
        `SELECT id FROM meetings WHERE id = $1 AND company_id = $2 LIMIT 1`,
        [data.meetingId, req.companyId]
      );
      if (!mRes.rows[0]) throw new HttpError(404, "Referenced meeting not found in this company.");
    }
    const { rows } = await pool.query(
      `INSERT INTO email_drafts (company_id, meeting_id, created_by_user_id, subject, body, recipients_json)
       VALUES ($1,$2,$3,$4,$5,$6)
       RETURNING id, meeting_id AS "meetingId", subject, body, recipients_json AS recipients, status, provider, updated_at AS "updatedAt"`,
      [
        req.companyId,
        data.meetingId || null,
        req.user.id,
        data.subject,
        data.body,
        JSON.stringify(data.recipients),
      ]
    );
    res.status(201).json({ draft: rows[0] });
  } catch (err) {
    next(err);
  }
});

router.patch("/drafts/:id", async (req, res, next) => {
  try {
    const data = draftSchema.partial().parse(req.body);
    const curRes = await pool.query(
      `SELECT * FROM email_drafts WHERE id = $1 AND company_id = $2 LIMIT 1`,
      [req.params.id, req.companyId]
    );
    const cur = curRes.rows[0];
    if (!cur) throw new HttpError(404, "Email draft not found.");
    if (cur.sent_at || cur.automation_status === "sent" || String(cur.status || "").startsWith("Sent via")) {
      throw new HttpError(409, "Cannot edit an email draft that has already been sent.");
    }
    if (data.meetingId) {
      const mRes = await pool.query(
        `SELECT id FROM meetings WHERE id = $1 AND company_id = $2 LIMIT 1`,
        [data.meetingId, req.companyId]
      );
      if (!mRes.rows[0]) throw new HttpError(404, "Referenced meeting not found in this company.");
    }

    const { rows } = await pool.query(
      `UPDATE email_drafts
       SET subject = $3, body = $4, recipients_json = $5, updated_at = NOW()
       WHERE id = $1 AND company_id = $2
       RETURNING id, meeting_id AS "meetingId", subject, body, recipients_json AS recipients, status, provider, updated_at AS "updatedAt"`,
      [
        req.params.id,
        req.companyId,
        data.subject ?? cur.subject,
        data.body ?? cur.body,
        JSON.stringify(data.recipients ?? cur.recipients_json),
      ]
    );
    res.json({ draft: rows[0] });
  } catch (err) {
    next(err);
  }
});

router.post("/drafts/:id/send", async (req, res, next) => {
  try {
    const { provider } = sendSchema.parse(req.body);
    const updatedDraft = await deliverApprovedEmailDraft({
      companyId: req.companyId,
      draftId: req.params.id,
      provider,
      approvedByUserId: req.user.id,
      actorName: req.user.name,
      actorRole: req.user.role,
      ipAddress: req.ip,
    });
    res.json({
      delivered: true,
      duplicatePrevented: Boolean(updatedDraft?.duplicatePrevented),
      draft: updatedDraft,
    });
  } catch (err) {
    next(err);
  }
});

export default router;
