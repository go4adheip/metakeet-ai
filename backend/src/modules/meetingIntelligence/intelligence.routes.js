import fs from "node:fs";
import path from "node:path";
import { Router } from "express";
import multer from "multer";
import { z } from "zod";
import { env } from "../../config/env.js";
import { authenticate, requireRole } from "../../middleware/auth.js";
import { HttpError } from "../../middleware/errorHandler.js";
import { repository } from "../../services/repository.js";
import { analyzeMeetingContent } from "./intelligence.service.js";
import { extractScreenFrameIntelligence } from "./screenOcr.service.js";

const router = Router();
router.use(authenticate);

// Store uploaded media in managed storage outside PostgreSQL
const storage = multer.diskStorage({
  destination: (req, _file, cb) => {
    const companyDir = path.resolve(env.mediaStorageDir, req.companyId);
    fs.mkdirSync(companyDir, { recursive: true });
    cb(null, companyDir);
  },
  filename: (_req, file, cb) => {
    const safeName = file.originalname.replace(/[^a-zA-Z0-9._-]/g, "_");
    cb(null, `${Date.now()}-${safeName}`);
  },
});

const upload = multer({
  storage,
  limits: { fileSize: 100 * 1024 * 1024 },
});

router.get("/recordings", async (req, res, next) => {
  try {
    const list = await repository.listRecordings(req.companyId);
    res.json({ recordings: list });
  } catch (err) {
    next(err);
  }
});

router.post(
  "/recordings/upload",
  upload.single("media"),
  async (req, res, next) => {
    try {
      if (!req.file) {
        throw new HttpError(400, "No media file uploaded under field 'media'.");
      }

      const consentGiven =
        req.body?.consentGiven === "true" || req.body?.consentGiven === true;
      if (!consentGiven) {
        fs.promises.unlink(req.file.path).catch(() => {});
        throw new HttpError(400, "Participant recording consent must be confirmed.");
      }

      const allowedTypes = [
        "audio_only",
        "audio_video",
        "screen_share",
        "demo_simulation",
      ];
      const recordingType = allowedTypes.includes(req.body?.recordingType)
        ? req.body.recordingType
        : "audio_only";

      const retentionDays = Number(req.body?.retentionDays || 90);
      const expiresAt = new Date();
      expiresAt.setDate(expiresAt.getDate() + retentionDays);

      const record = await repository.createRecording(req.companyId, {
        meetingId: req.body?.meetingId || null,
        recordingType,
        audioFileLocation:
          recordingType === "audio_only" || recordingType === "audio_video"
            ? req.file.path
            : null,
        videoFileLocation:
          recordingType === "audio_video" || recordingType === "screen_share"
            ? req.file.path
            : null,
        fileName: req.file.filename,
        sizeBytes: req.file.size,
        durationSeconds: Number(req.body?.durationSeconds || 0),
        processingStatus: "stored",
        retentionExpiresAt: expiresAt.toISOString(),
      });

      await repository.createAuditLog(req.companyId, {
        userId: req.user.id,
        actorName: req.user.name,
        actorRole: req.user.role,
        action: "RECORDING_UPLOADED",
        target: req.file.filename,
        detail: `Type: ${record.recordingType}, Size: ${req.file.size} bytes`,
        ipAddress: req.ip,
      });

      res.status(201).json({ recording: record });
    } catch (err) {
      next(err);
    }
  }
);

router.get("/recordings/:id/download", async (req, res, next) => {
  try {
    const rec = await repository.getRecordingById(req.companyId, req.params.id);
    if (!rec) throw new HttpError(404, "Recording not found");

    const filePath = rec.audioFileLocation || rec.videoFileLocation;
    if (!filePath || !fs.existsSync(filePath)) {
      throw new HttpError(404, "Stored media file not found on disk");
    }

    await repository.createAuditLog(req.companyId, {
      userId: req.user.id,
      actorName: req.user.name,
      actorRole: req.user.role,
      action: "RECORDING_DOWNLOADED",
      target: rec.id,
      detail: `Downloaded ${path.basename(filePath)}`,
      ipAddress: req.ip,
    });

    res.download(filePath);
  } catch (err) {
    next(err);
  }
});

router.delete(
  "/recordings/:id",
  requireRole(["Super Admin", "Company Admin", "Manager"]),
  async (req, res, next) => {
    try {
      const removed = await repository.deleteRecording(req.companyId, req.params.id);
      if (!removed) throw new HttpError(404, "Recording not found");

      const filesToDelete = [
        removed.audioFileLocation,
        removed.videoFileLocation,
      ].filter(Boolean);
      for (const file of new Set(filesToDelete)) {
        await fs.promises.unlink(file).catch(() => {});
      }

      await repository.createAuditLog(req.companyId, {
        userId: req.user.id,
        actorName: req.user.name,
        actorRole: req.user.role,
        action: "RECORDING_DELETED",
        target: removed.id,
        detail: "Securely removed media file and metadata",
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
      const purged = await repository.purgeExpiredRecordings(req.companyId);
      for (const rec of purged) {
        for (const file of new Set(
          [rec.audioFileLocation, rec.videoFileLocation].filter(Boolean)
        )) {
          await fs.promises.unlink(file).catch(() => {});
        }
      }
      await repository.createAuditLog(req.companyId, {
        userId: req.user.id,
        actorName: req.user.name,
        actorRole: req.user.role,
        action: "RECORDINGS_PURGED",
        target: `${purged.length} expired recordings`,
        detail: "Retention policy cleanup executed",
        ipAddress: req.ip,
      });
      res.json({ purgedCount: purged.length });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  "/screen-frame",
  upload.single("frame"),
  async (req, res, next) => {
    try {
      const consentGiven =
        req.body?.consentGiven === "true" || req.body?.consentGiven === true;
      if (!consentGiven) {
        if (req.file?.path) fs.promises.unlink(req.file.path).catch(() => {});
        throw new HttpError(400, "Participant screen-capture consent required.");
      }

      const demoMode = req.body?.demoMode !== "false" && req.body?.demoMode !== false;
      const result = await extractScreenFrameIntelligence({
        filePath: req.file?.path,
        originalName: req.file?.originalname,
        mimeType: req.file?.mimetype,
        timestampLabel: req.body?.timestampLabel || "Live Frame",
        demoMode,
      });

      if (req.file?.path) {
        fs.promises.unlink(req.file.path).catch(() => {});
      }

      res.json(result);
    } catch (err) {
      next(err);
    }
  }
);

const analyzeSchema = z.object({
  title: z.string().min(2).max(200),
  participants: z.array(z.string()).optional(),
  segments: z
    .array(
      z.object({
        time: z.string().optional(),
        speaker: z.string().optional(),
        text: z.string(),
      })
    )
    .default([]),
  visualObservations: z.array(z.string()).default([]),
});

router.post("/analyze", async (req, res, next) => {
  try {
    const payload = analyzeSchema.parse(req.body);
    const analysis = await analyzeMeetingContent(payload);

    await repository.createAuditLog(req.companyId, {
      userId: req.user.id,
      actorName: req.user.name,
      actorRole: req.user.role,
      action: "INTELLIGENCE_ANALYZED",
      target: payload.title,
      detail: `Provider: ${analysis.provider}`,
      ipAddress: req.ip,
    });

    res.json(analysis);
  } catch (err) {
    next(err);
  }
});

export default router;
