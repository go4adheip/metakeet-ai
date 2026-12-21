import express from "express";
import cors from "cors";
import helmet from "helmet";
import { env } from "./config/env.js";
import { verifyDatabaseConnection } from "./db/pool.js";
import { errorHandler } from "./middleware/errorHandler.js";
import { createRateLimiter } from "./middleware/rateLimit.js";
import authRoutes from "./modules/auth/auth.routes.js";
import voiceToTextRoutes from "./modules/voiceToText/voiceToText.routes.js";
import meetingsRoutes from "./modules/meetings/meetings.routes.js";
import transcriptionRoutes from "./modules/transcription/transcription.routes.js";
import mediaRoutes from "./modules/mediaIntelligence/media.routes.js";
import summariesRoutes from "./modules/summaries/summaries.routes.js";
import meetingMemoryRoutes from "./modules/meetingMemory/memory.routes.js";
import actionItemsRoutes from "./modules/actionItems/actionItems.routes.js";
import aiWriterRoutes from "./modules/aiWriter/aiWriter.routes.js";
import emailCenterRoutes from "./modules/emailCenter/emailCenter.routes.js";
import companyRoutes from "./modules/company/company.routes.js";
import integrationsRoutes from "./modules/integrations/integrations.routes.js";
import teamsGraphRoutes from "./modules/integrations/teamsGraph.routes.js";
import automationRoutes from "./modules/automation/automation.routes.js";

export function createApp() {
  const app = express();
  app.set("trust proxy", 1);

  const allowedOrigins = new Set([
    "http://127.0.0.1:5174",
    "http://localhost:5174",
    "https://metakeet-ai-web.vercel.app",
    ...String(env.frontendOrigin || "")
      .split(",")
      .map((s) => s.trim().replace(/\/$/, ""))
      .filter(Boolean),
  ]);

  const allowOrigin = (origin) => {
    if (!origin) return true;
    const clean = origin.replace(/\/$/, "");
    if (allowedOrigins.has(clean)) return true;
    if (
      process.env.ALLOW_VERCEL_PREVIEWS === "true" &&
      /^https:\/\/[a-z0-9-]+\.vercel\.app$/i.test(clean)
    ) {
      return true;
    }
    return false;
  };

  app.use(
    helmet({
      crossOriginResourcePolicy: { policy: "cross-origin" },
      contentSecurityPolicy: false,
    })
  );
  app.use(
    cors({
      origin: (origin, callback) => {
        if (allowOrigin(origin)) {
          return callback(null, true);
        }
        return callback(new Error(`Origin ${origin} not allowed by CORS`));
      },
      credentials: true,
    })
  );
  app.use(express.json({ limit: "4mb" }));

  const handleHealth = async (_req, res) => {
    const db = await verifyDatabaseConnection();
    res.status(db.connected ? 200 : 503).json({
      status: db.connected ? "ok" : "database_unavailable",
      service: "metakeet-platform-backend",
      postgresql: db,
      timestamp: new Date().toISOString(),
    });
  };

  app.get("/", (_req, res) => {
    res.json({
      status: "ok",
      service: "metakeet-platform-backend",
      health: "/health",
      apiHealth: "/api/health",
    });
  });

  app.get("/health", handleHealth);
  app.get("/api/health", handleHealth);

  const authLimiter = createRateLimiter({
    windowMs: 15 * 60_000,
    max: 40,
    message: "Too many authentication attempts. Please wait before retrying.",
  });
  const heavyAiLimiter = createRateLimiter({
    windowMs: 60_000,
    max: 30,
    message: "Too many transcription or AI processing requests. Please slow down.",
  });

  app.use("/api/auth/login", authLimiter);
  app.use("/api/auth/register", authLimiter);
  app.use("/api/media/recordings/upload", heavyAiLimiter);
  app.use("/api/media/screen-ocr", heavyAiLimiter);
  app.use("/api/ai-writer/compose", heavyAiLimiter);

  app.use("/api/auth", authRoutes);
  app.use("/api/voice-to-text", voiceToTextRoutes);
  app.use("/api/meetings", meetingsRoutes);
  app.use("/api/transcripts", transcriptionRoutes);
  app.use("/api/media", mediaRoutes);
  app.use("/api/summaries", summariesRoutes);
  app.use("/api/meeting-memory", meetingMemoryRoutes);
  app.use("/api/action-items", actionItemsRoutes);
  app.use("/api/ai-writer", aiWriterRoutes);
  app.use("/api/email-center", emailCenterRoutes);
  app.use("/api/company", companyRoutes);
  app.use("/api/integrations", integrationsRoutes);
  app.use("/api/teams", teamsGraphRoutes);
  app.use("/api/automation", automationRoutes);

  app.use((req, res) => {
    res.status(404).json({ error: "Not found", path: req.originalUrl });
  });

  app.use(errorHandler);
  return app;
}
