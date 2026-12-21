import fs from "node:fs";
import path from "node:path";
import { Router } from "express";
import multer from "multer";
import { z } from "zod";
import { env } from "../../config/env.js";
import { pool } from "../../db/pool.js";
import { authenticate } from "../../middleware/auth.js";
import { HttpError } from "../../middleware/errorHandler.js";
import { createRateLimiter } from "../../middleware/rateLimit.js";
import { writeAuditLog } from "../../services/audit.js";
import {
  checkSttWorkerHealth,
  requestFasterWhisperTranscription,
} from "../../services/sttClient.service.js";

const router = Router();
router.use(authenticate);

// Authenticated per-user rate limit sized for continuous live PCM streaming
// (~6–13 chunks/min per active meeting plus ad-hoc dictation) without blocking
// multiple employees sharing the same office NAT IP.
const transcribeLimiter = createRateLimiter({
  windowMs: 60_000,
  max: 60,
  message: "Transcription rate limit reached for your account. Please wait a moment.",
  keyGenerator: (req) =>
    req.user?.id ? `user:${req.user.id}` : `ip:${req.ip || "unknown"}`,
});

const tempDir = path.resolve(env.mediaStorageDir, "stt-temp");
fs.mkdirSync(tempDir, { recursive: true });
const ALLOWED_AUDIO_EXT = new Set([".webm", ".wav", ".mp3", ".m4a", ".ogg", ".flac", ".aac", ".mp4", ".opus"]);
const upload = multer({
  dest: tempDir,
  limits: { fileSize: 50 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file.originalname || "").toLowerCase();
    const mime = String(file.mimetype || "").toLowerCase();
    if (mime.startsWith("audio/") || mime.startsWith("video/") || ALLOWED_AUDIO_EXT.has(ext)) {
      return cb(null, true);
    }
    return cb(new HttpError(400, "Unsupported audio file format."));
  },
});

const saveNoteSchema = z.object({
  title: z.string().min(1).max(180).default("Voice Dictation"),
  language: z.string().max(20).default("en-US"),
  source: z.string().max(80).default("browser-speech-recognition"),
  transcriptText: z.string().min(1),
  durationSeconds: z.number().int().min(0).default(0),
});

router.get("/status", async (_req, res) => {
  const { reachable, statusCode, error, workerHealth } = await checkSttWorkerHealth();

  res.json({
    provider: env.sttProvider,
    model: workerHealth?.model || null,
    vadEnabled: Boolean(workerHealth?.vad_filter),
    speakerDiarization: Boolean(workerHealth?.speaker_diarization),
    endpointConfigured: Boolean(env.sttApiUrl),
    endpointReachable: reachable,
    workerStatusCode: statusCode,
    workerError: error,
    authConfigured: Boolean(env.sttApiKey),
    timeoutMs: env.sttTimeoutMs,
    supportedModes: ["browser_speech_recognition", "faster_whisper_upload"],
  });
});

router.get("/notes", async (req, res, next) => {
  try {
    const isAdmin = ["Super Admin", "Company Admin"].includes(req.user.role);
    const includeCompany = isAdmin && req.query?.scope === "company";
    const { rows } = await pool.query(
      `SELECT id, user_id AS "userId", title, language, source, transcript_text AS "transcriptText",
              duration_seconds AS "durationSeconds", created_at AS "createdAt"
       FROM voice_notes
       WHERE company_id = $1
         ${includeCompany ? "" : "AND user_id = $2"}
       ORDER BY created_at DESC`,
      includeCompany ? [req.companyId] : [req.companyId, req.user.id]
    );
    res.json({ notes: rows });
  } catch (err) {
    next(err);
  }
});

router.post("/notes", async (req, res, next) => {
  try {
    const data = saveNoteSchema.parse(req.body);
    const { rows } = await pool.query(
      `INSERT INTO voice_notes (company_id, user_id, title, language, source, transcript_text, duration_seconds)
       VALUES ($1,$2,$3,$4,$5,$6,$7)
       RETURNING id, title, language, source, transcript_text AS "transcriptText",
                 duration_seconds AS "durationSeconds", created_at AS "createdAt"`,
      [
        req.companyId,
        req.user.id,
        data.title,
        data.language,
        data.source,
        data.transcriptText,
        data.durationSeconds,
      ]
    );

    await writeAuditLog({
      companyId: req.companyId,
      userId: req.user.id,
      actorName: req.user.name,
      actorRole: req.user.role,
      action: "VOICE_NOTE_SAVED",
      target: data.title,
      detail: `Saved ${data.transcriptText.length} chars via ${data.source}`,
      ipAddress: req.ip,
    });

    res.status(201).json({ note: rows[0] });
  } catch (err) {
    next(err);
  }
});

router.post("/transcribe", transcribeLimiter, upload.single("audio"), async (req, res, next) => {
  try {
    if (!req.file) {
      throw new HttpError(400, "Audio file is required under field 'audio'.");
    }

    const userHints = String(req.body?.prompt || req.body?.vocabulary || "").trim();
    const data = await requestFasterWhisperTranscription({
      companyId: req.companyId,
      filePath: req.file.path,
      mimeType: req.file.mimetype || "audio/webm",
      fileName: req.file.originalname || "audio.webm",
      language: req.body?.language || "en",
      userHints,
    });
    const text = data.text || "";
    const segments = Array.isArray(data.segments)
      ? data.segments.map((s, idx) => ({
          id: `seg_${idx}`,
          time: s.start != null ? `${Math.floor(s.start)}s` : "0s",
          speaker: s.speaker || "Speaker",
          text: s.text || "",
          important: false,
        }))
      : [];

    res.json({
      provider: env.sttProvider,
      model: data.model || null,
      speakerDiarization: Boolean(data.speaker_diarization),
      text,
      segments,
    });
  } catch (err) {
    next(err);
  } finally {
    if (req.file?.path) {
      fs.promises.unlink(req.file.path).catch(() => {});
    }
  }
});

router.delete("/notes/:id", async (req, res, next) => {
  try {
    const isAdmin = ["Super Admin", "Company Admin"].includes(req.user.role);
    const { rowCount } = await pool.query(
      `DELETE FROM voice_notes
       WHERE id = $1 AND company_id = $2 ${isAdmin ? "" : "AND user_id = $3"}`,
      isAdmin
        ? [req.params.id, req.companyId]
        : [req.params.id, req.companyId, req.user.id]
    );
    if (rowCount === 0) throw new HttpError(404, "Voice note not found.");
    res.json({ deleted: true });
  } catch (err) {
    next(err);
  }
});

export default router;
