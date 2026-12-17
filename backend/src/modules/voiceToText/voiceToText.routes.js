import fs from "node:fs";
import path from "node:path";
import { Router } from "express";
import multer from "multer";
import { env } from "../../config/env.js";
import { authenticate } from "../../middleware/auth.js";
import { repository } from "../../services/repository.js";
import {
  getVoiceToTextStatus,
  transcribeAudio,
} from "./voiceToText.service.js";

const router = Router();
router.use(authenticate);

const uploadDir = path.resolve(env.mediaStorageDir, "stt-temp");
fs.mkdirSync(uploadDir, { recursive: true });

const upload = multer({
  dest: uploadDir,
  limits: { fileSize: 50 * 1024 * 1024 },
});

router.get("/status", async (_req, res, next) => {
  try {
    const status = await getVoiceToTextStatus();
    res.json(status);
  } catch (err) {
    next(err);
  }
});

router.post("/transcribe", upload.single("audio"), async (req, res, next) => {
  try {
    const language = req.body?.language || "en-IN";
    const durationSeconds = Number(req.body?.durationSeconds || 0);
    const demoMode = req.body?.demoMode !== "false" && req.body?.demoMode !== false;

    const result = await transcribeAudio({
      filePath: req.file?.path,
      originalName: req.file?.originalname,
      mimeType: req.file?.mimetype,
      language,
      durationSeconds,
      demoMode,
    });

    // Clean up temporary STT upload file after processing
    if (req.file?.path) {
      fs.promises.unlink(req.file.path).catch(() => {});
    }

    await repository.createAuditLog(req.companyId, {
      userId: req.user.id,
      actorName: req.user.name,
      actorRole: req.user.role,
      action: "VOICE_TO_TEXT_TRANSCRIBED",
      target: req.file?.originalname || "Voice Clip",
      detail: `Provider: ${result.provider} (simulated=${result.isSimulatedFallback})`,
      ipAddress: req.ip,
    });

    res.json(result);
  } catch (err) {
    next(err);
  }
});

export default router;
