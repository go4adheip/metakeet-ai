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

const router = Router();
router.use(authenticate);

// Store uploaded recordings on managed disk storage (not PostgreSQL bytea)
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

const recordingsMetadata = [];

router.get("/recordings", (req, res) => {
  const list = recordingsMetadata.filter((r) => r.companyId === req.companyId);
  res.json({ recordings: list });
});

router.post(
  "/recordings/upload",
  upload.single("media"),
  async (req, res, next) => {
    try {
      if (!req.file) {
        throw new HttpError(400, "No media file uploaded under field 'media'.");
      }

      const consentGiven = req.body?.consentGiven === "true" || req.body?.consentGiven === true;
      if (!consentGiven) {
        fs.promises.unlink(req.file.path).catch(() => {});
        throw new HttpError(400, "Participant recording consent must be confirmed.");
      }

      const retentionDays = Number(req.body?.retentionDays || 90);
      const expiresAt = new Date();
      expiresAt.setDate(expiresAt.getDate() + retentionDays);

      const record = {
        id: `rec_${Date.now()}`,
        companyId: req.companyId,
        meetingId: req.body?.meetingId || null,
        recordingType: req.body?.recordingType || "audio_only",
        audioFileLocation: req.file.path,
        fileName: req.file.filename,
        sizeBytes: req.file.size,
        durationSeconds: Number(req.body?.durationSeconds || 0),
        processingStatus: "stored",
        retentionExpiresAt: expiresAt.toISOString(),
        createdAt: new Date().toISOString(),
      };

      recordingsMetadata.unshift(record);

      await repository.createAuditLog(req.companyId, {
        userId: req.user.id,
        actorName: req.user.name,
        actorRole: req.user.role,
        action: "RECORDING_UPLOADED",
        target: record.fileName,
        detail: `Type: ${record.recordingType}, Size: ${record.sizeBytes} bytes`,
        ipAddress: req.ip,
      });

      res.status(201).json({ recording: record });
    } catch (err) {
      next(err);
    }
  }
);

router.delete(
  "/recordings/:id",
  requireRole(["Super Admin", "Company Admin", "Manager"]),
  async (req, res, next) => {
    try {
      const idx = recordingsMetadata.findIndex(
        (r) => r.id === req.params.id && r.companyId === req.companyId
      );
      if (idx === -1) throw new HttpError(404, "Recording not found");

      const [removed] = recordingsMetadata.splice(idx, 1);
      if (removed.audioFileLocation) {
        await fs.promises.unlink(removed.audioFileLocation).catch(() => {});
      }

      await repository.createAuditLog(req.companyId, {
        userId: req.user.id,
        actorName: req.user.name,
        actorRole: req.user.role,
        action: "RECORDING_DELETED",
        target: removed.fileName,
        detail: "Securely removed media file and metadata",
        ipAddress: req.ip,
      });

      res.json({ deleted: true });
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
