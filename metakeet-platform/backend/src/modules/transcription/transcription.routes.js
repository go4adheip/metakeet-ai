import { Router } from "express";
import { z } from "zod";
import { pool } from "../../db/pool.js";
import { authenticate } from "../../middleware/auth.js";
import { HttpError } from "../../middleware/errorHandler.js";
import { writeAuditLog } from "../../services/audit.js";

const router = Router();
router.use(authenticate);

const transcriptSchema = z.object({
  language: z.string().max(20).default("en-US"),
  provider: z.string().max(60).default("manual"),
  segments: z.array(
    z.object({
      id: z.string(),
      time: z.string().default("00:00"),
      speaker: z.string().default("Speaker"),
      text: z.string().min(1),
      important: z.boolean().default(false),
    })
  ),
});

router.get("/", async (req, res, next) => {
  try {
    const { rows } = await pool.query(
      `SELECT t.id, t.meeting_id AS "meetingId", m.title AS "meetingTitle",
              t.language, t.provider, t.segments_json AS segments,
              t.full_text AS "fullText", t.updated_at AS "updatedAt"
       FROM transcripts t
       JOIN meetings m ON m.id = t.meeting_id
       WHERE t.company_id = $1
       ORDER BY t.updated_at DESC`,
      [req.companyId]
    );
    res.json({ transcripts: rows });
  } catch (err) {
    next(err);
  }
});

router.put("/:meetingId", async (req, res, next) => {
  try {
    const data = transcriptSchema.parse(req.body);
    const mtgCheck = await pool.query(
      `SELECT id FROM meetings WHERE id = $1 AND company_id = $2`,
      [req.params.meetingId, req.companyId]
    );
    if (!mtgCheck.rows[0]) throw new HttpError(404, "Meeting not found.");

    const fullText = data.segments
      .map((s) => `[${s.time}] ${s.speaker}: ${s.text}`)
      .join("\n");

    const { rows } = await pool.query(
      `INSERT INTO transcripts (company_id, meeting_id, language, provider, segments_json, full_text)
       VALUES ($1,$2,$3,$4,$5,$6)
       ON CONFLICT (meeting_id) DO UPDATE
       SET language = $3, provider = $4, segments_json = $5, full_text = $6, updated_at = NOW()
       RETURNING id, meeting_id AS "meetingId", language, provider, segments_json AS segments, full_text AS "fullText", updated_at AS "updatedAt"`,
      [
        req.companyId,
        req.params.meetingId,
        data.language,
        data.provider,
        JSON.stringify(data.segments),
        fullText,
      ]
    );

    await writeAuditLog({
      companyId: req.companyId,
      userId: req.user.id,
      actorName: req.user.name,
      actorRole: req.user.role,
      action: "TRANSCRIPT_UPDATED",
      target: req.params.meetingId,
      detail: `Updated ${data.segments.length} transcript segment(s)`,
      ipAddress: req.ip,
    });

    res.json({ transcript: rows[0] });
  } catch (err) {
    next(err);
  }
});

export default router;
