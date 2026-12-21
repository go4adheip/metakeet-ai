import fs, { openAsBlob } from "node:fs";
import path from "node:path";
import { Router } from "express";
import multer from "multer";
import { env } from "../../config/env.js";
import { pool } from "../../db/pool.js";
import { authenticate, requireRole } from "../../middleware/auth.js";
import { HttpError } from "../../middleware/errorHandler.js";
import { writeAuditLog } from "../../services/audit.js";
import { processMeetingPipeline } from "../../services/meetingProcessing.service.js";
import {
  getCompanyFifoLimit,
  runFifoCleanupForCompany,
} from "../../services/recordingCleanup.service.js";

const router = Router();
router.use(authenticate);

const storage = multer.diskStorage({
  destination: (req, _file, cb) => {
    const dir = path.resolve(env.mediaStorageDir, req.companyId);
    fs.mkdirSync(dir, { recursive: true });
    cb(null, dir);
  },
  filename: (_req, file, cb) => {
    const safe = file.originalname.replace(/[^a-zA-Z0-9._-]/g, "_");
    cb(null, `${Date.now()}-${safe}`);
  },
});

const ALLOWED_MEDIA_EXT = new Set([
  ".webm", ".wav", ".mp3", ".m4a", ".ogg", ".flac", ".aac", ".mp4", ".mov", ".mkv", ".opus",
  ".png", ".jpg", ".jpeg", ".webp",
]);
const upload = multer({
  storage,
  limits: { fileSize: 150 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file.originalname || "").toLowerCase();
    const mime = String(file.mimetype || "").toLowerCase();
    if (
      mime.startsWith("audio/") ||
      mime.startsWith("video/") ||
      mime.startsWith("image/") ||
      ALLOWED_MEDIA_EXT.has(ext)
    ) {
      return cb(null, true);
    }
    return cb(new HttpError(400, "Unsupported media or image file format."));
  },
});

router.get("/recordings", async (req, res, next) => {
  try {
    const includeCleaned = req.query?.includeCleaned === "true";
    const [recRes, fifoLimit] = await Promise.all([
      pool.query(
        `SELECT id, meeting_id AS "meetingId", recording_type AS "recordingType",
                file_name AS "fileName", mime_type AS "mimeType",
                size_bytes AS "sizeBytes", duration_seconds AS "durationSeconds",
                processing_status AS "processingStatus", consent_confirmed AS "consentConfirmed",
                storage_deleted AS "storageDeleted", storage_deleted_at AS "storageDeletedAt",
                cleanup_status AS "cleanupStatus", cleanup_reason AS "cleanupReason",
                retention_expires_at AS "retentionExpiresAt", created_at AS "createdAt"
         FROM recordings
         WHERE company_id = $1
           ${includeCleaned ? "" : "AND storage_deleted = FALSE"}
         ORDER BY created_at DESC`,
        [req.companyId]
      ),
      getCompanyFifoLimit(req.companyId),
    ]);
    res.json({ recordings: recRes.rows, maxStoredRecordings: fifoLimit });
  } catch (err) {
    next(err);
  }
});

router.post("/recordings/upload", upload.single("media"), async (req, res, next) => {
  try {
    if (!req.file) {
      throw new HttpError(400, "No media file uploaded under field 'media'.");
    }

    const consentConfirmed =
      req.body?.consentConfirmed === "true" || req.body?.consentConfirmed === true;
    if (!consentConfirmed) {
      fs.promises.unlink(req.file.path).catch(() => {});
      throw new HttpError(400, "Participant consent must be confirmed before storing media.");
    }

    const allowed = ["audio_only", "audio_video", "screen_share"];
    const recordingType = allowed.includes(req.body?.recordingType)
      ? req.body.recordingType
      : "audio_only";

    if (req.body?.meetingId) {
      const mtgCheck = await pool.query(
        `SELECT id FROM meetings WHERE id = $1 AND company_id = $2 LIMIT 1`,
        [req.body.meetingId, req.companyId]
      );
      if (!mtgCheck.rows[0]) {
        fs.promises.unlink(req.file.path).catch(() => {});
        throw new HttpError(404, "Referenced meeting not found in this company.");
      }
    }

    const compRes = await pool.query(
      `SELECT retention_days AS "retentionDays" FROM companies WHERE id = $1`,
      [req.companyId]
    );
    const retentionDays = compRes.rows[0]?.retentionDays || 90;
    const expiresAt = new Date();
    expiresAt.setDate(expiresAt.getDate() + retentionDays);

    const initialStatus =
      req.body?.meetingId && req.body?.autoProcess !== "false"
        ? "processing"
        : "stored";

    let rows;
    try {
      ({ rows } = await pool.query(
        `INSERT INTO recordings (company_id, meeting_id, uploaded_by_user_id, recording_type, file_name, storage_path, mime_type, size_bytes, duration_seconds, processing_status, consent_confirmed, retention_expires_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)
         RETURNING id, meeting_id AS "meetingId", recording_type AS "recordingType",
                   file_name AS "fileName", mime_type AS "mimeType",
                   size_bytes AS "sizeBytes", duration_seconds AS "durationSeconds",
                   processing_status AS "processingStatus", consent_confirmed AS "consentConfirmed",
                   storage_deleted AS "storageDeleted", cleanup_status AS "cleanupStatus",
                   retention_expires_at AS "retentionExpiresAt", created_at AS "createdAt"`,
        [
          req.companyId,
          req.body?.meetingId || null,
          req.user.id,
          recordingType,
          req.file.filename,
          req.file.path,
          req.file.mimetype || "audio/webm",
          req.file.size,
          Number(req.body?.durationSeconds || 0),
          initialStatus,
          true,
          expiresAt.toISOString(),
        ]
      ));
    } catch (dbErr) {
      fs.promises.unlink(req.file.path).catch(() => {});
      throw dbErr;
    }

    await writeAuditLog({
      companyId: req.companyId,
      userId: req.user.id,
      actorName: req.user.name,
      actorRole: req.user.role,
      action: "RECORDING_UPLOADED",
      target: req.file.filename,
      detail: `Type: ${recordingType}, Size: ${req.file.size} bytes`,
      ipAddress: req.ip,
    });

    let processing = null;
    if (req.body?.meetingId && req.body?.autoProcess !== "false") {
      processing = await processMeetingPipeline({
        companyId: req.companyId,
        user: req.user,
        meetingId: req.body.meetingId,
        recordingId: rows[0].id,
        language: req.body?.language || "en",
        ipAddress: req.ip,
      });
    }

    res.status(201).json({ recording: rows[0], processing });
  } catch (err) {
    next(err);
  }
});

router.get("/recordings/:id/download", async (req, res, next) => {
  try {
    const { rows } = await pool.query(
      `SELECT id, file_name AS "fileName", storage_path AS "storagePath",
              storage_deleted AS "storageDeleted", cleanup_status AS "cleanupStatus"
       FROM recordings WHERE id = $1 AND company_id = $2 LIMIT 1`,
      [req.params.id, req.companyId]
    );
    const rec = rows[0];
    if (!rec) throw new HttpError(404, "Recording not found.");
    if (rec.storageDeleted) {
      throw new HttpError(
        404,
        "Original audio was removed by FIFO cleanup; transcripts and MOMs remain preserved."
      );
    }
    if (!fs.existsSync(rec.storagePath)) {
      throw new HttpError(404, "Media file missing from managed storage.");
    }

    await writeAuditLog({
      companyId: req.companyId,
      userId: req.user.id,
      actorName: req.user.name,
      actorRole: req.user.role,
      action: "RECORDING_DOWNLOADED",
      target: rec.fileName,
      ipAddress: req.ip,
    });

    res.download(rec.storagePath, rec.fileName);
  } catch (err) {
    next(err);
  }
});

router.delete(
  "/recordings/:id",
  requireRole(["Super Admin", "Company Admin", "Manager"]),
  async (req, res, next) => {
    try {
      const { rows } = await pool.query(
        `DELETE FROM recordings WHERE id = $1 AND company_id = $2
         RETURNING id, file_name AS "fileName", storage_path AS "storagePath"`,
        [req.params.id, req.companyId]
      );
      if (!rows[0]) throw new HttpError(404, "Recording not found.");
      if (rows[0].storagePath) {
        fs.promises.unlink(rows[0].storagePath).catch(() => {});
      }

      await writeAuditLog({
        companyId: req.companyId,
        userId: req.user.id,
        actorName: req.user.name,
        actorRole: req.user.role,
        action: "RECORDING_DELETED",
        target: rows[0].fileName,
        ipAddress: req.ip,
      });

      res.json({ deleted: true });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  "/recordings/purge-expired",
  requireRole(["Super Admin", "Company Admin"]),
  async (req, res, next) => {
    try {
      const { rows } = await pool.query(
        `DELETE FROM recordings
         WHERE company_id = $1 AND retention_expires_at IS NOT NULL AND retention_expires_at < NOW()
         RETURNING storage_path AS "storagePath"`,
        [req.companyId]
      );
      for (const r of rows) {
        if (r.storagePath) fs.promises.unlink(r.storagePath).catch(() => {});
      }
      res.json({ purgedCount: rows.length });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  "/recordings/fifo-cleanup",
  requireRole(["Super Admin", "Company Admin"]),
  async (req, res, next) => {
    try {
      const summary = await runFifoCleanupForCompany(req.companyId);
      res.json(summary);
    } catch (err) {
      next(err);
    }
  }
);

router.post("/screen-ocr", upload.single("frame"), async (req, res, next) => {
  try {
    if (!env.ocrApiUrl) {
      throw new HttpError(
        412,
        "OCR_API_URL is not configured in backend/.env. Connect a Tesseract/Vision OCR service to extract text from screen frames."
      );
    }
    if (!req.file) {
      throw new HttpError(400, "Image frame is required under field 'frame'.");
    }

    const frameBlob = await openAsBlob(req.file.path, {
      type: req.file.mimetype || "image/png",
    });
    const form = new FormData();
    form.append(
      "frame",
      frameBlob,
      req.file.originalname || "frame.png"
    );

    const ocrKey = env.ocrApiKey || env.sttApiKey;
    const upstream = await fetch(`${env.ocrApiUrl}/extract`, {
      method: "POST",
      headers: ocrKey ? { Authorization: `Bearer ${ocrKey}` } : undefined,
      body: form,
    });
    if (!upstream.ok) {
      throw new HttpError(502, `OCR service error (${upstream.status})`);
    }
    const data = await upstream.json();
    res.json(data);
  } catch (err) {
    next(err);
  } finally {
    if (req.file?.path) fs.promises.unlink(req.file.path).catch(() => {});
  }
});

export default router;
