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

const router = Router();
router.use(authenticate);

const tempDir = path.resolve(env.mediaStorageDir, "stt-temp");
fs.mkdirSync(tempDir, { recursive: true });
const upload = multer({ dest: tempDir, limits: { fileSize: 50 * 1024 * 1024 } });

const saveNoteSchema = z.object({
  title: z.string().min(1).max(180).default("Voice Dictation"),
  language: z.string().max(20).default("en-US"),
  source: z.string().max(80).default("browser-speech-recognition"),
  transcriptText: z.string().min(1),
  durationSeconds: z.number().int().min(0).default(0),
});

router.get("/status", async (_req, res) => {
  let sttReachable = false;
  let workerHealth = null;
  if (env.sttApiUrl) {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 1200);
      const r = await fetch(`${env.sttApiUrl}/health`, { signal: controller.signal });
      clearTimeout(timer);
      sttReachable = r.ok;
      if (r.ok) {
        workerHealth = await r.json().catch(() => null);
      }
    } catch {
      sttReachable = false;
    }
  }

  res.json({
    provider: env.sttProvider,
    model: workerHealth?.model || null,
    vadEnabled: Boolean(workerHealth?.vad_filter),
    endpointConfigured: Boolean(env.sttApiUrl),
    endpointReachable: sttReachable,
    supportedModes: ["browser_speech_recognition", "faster_whisper_upload"],
  });
});

router.get("/notes", async (req, res, next) => {
  try {
    const { rows } = await pool.query(
      `SELECT id, title, language, source, transcript_text AS "transcriptText",
              duration_seconds AS "durationSeconds", created_at AS "createdAt"
       FROM voice_notes
       WHERE company_id = $1
       ORDER BY created_at DESC`,
      [req.companyId]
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

router.post("/transcribe", upload.single("audio"), async (req, res, next) => {
  try {
    if (!req.file) {
      throw new HttpError(400, "Audio file is required under field 'audio'.");
    }

    if (!env.sttApiUrl) {
      throw new HttpError(
        412,
        "STT_API_URL is not configured in backend/.env. Configure Faster-Whisper or use live browser SpeechRecognition."
      );
    }

    const userHints = String(req.body?.prompt || req.body?.vocabulary || "").trim();
    let companyTerms = [];
    try {
      const [usersRes, deptRes] = await Promise.all([
        pool.query(`SELECT name FROM users WHERE company_id = $1 LIMIT 40`, [
          req.companyId,
        ]),
        pool.query(`SELECT name FROM departments WHERE company_id = $1 LIMIT 20`, [
          req.companyId,
        ]),
      ]);
      companyTerms = [
        ...usersRes.rows.map((r) => r.name),
        ...deptRes.rows.map((r) => r.name),
      ].filter(Boolean);
    } catch {
      companyTerms = [];
    }

    const promptParts = [
      "Clear, accurately punctuated English workplace dictation and meeting transcription.",
    ];
    if (companyTerms.length > 0) {
      promptParts.push(`Names and departments: ${[...new Set(companyTerms)].join(", ")}.`);
    }
    if (userHints) {
      promptParts.push(`Vocabulary: ${userHints}.`);
    }

    const bytes = await fs.promises.readFile(req.file.path);
    const form = new FormData();
    form.append(
      "file",
      new Blob([bytes], { type: req.file.mimetype || "audio/webm" }),
      req.file.originalname || "audio.webm"
    );
    form.append("language", String(req.body?.language || "en").split("-")[0]);
    form.append("prompt", promptParts.join(" "));

    const upstream = await fetch(`${env.sttApiUrl}/v1/audio/transcriptions`, {
      method: "POST",
      headers: env.sttApiKey
        ? { Authorization: `Bearer ${env.sttApiKey}` }
        : undefined,
      body: form,
    });

    if (!upstream.ok) {
      const msg = await upstream.text();
      throw new HttpError(502, `STT service error (${upstream.status}): ${msg}`);
    }

    const data = await upstream.json();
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
    const { rowCount } = await pool.query(
      `DELETE FROM voice_notes WHERE id = $1 AND company_id = $2`,
      [req.params.id, req.companyId]
    );
    if (rowCount === 0) throw new HttpError(404, "Voice note not found.");
    res.json({ deleted: true });
  } catch (err) {
    next(err);
  }
});

export default router;
