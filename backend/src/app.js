import express from "express";
import cors from "cors";
import helmet from "helmet";
import { env } from "./config/env.js";
import { errorHandler } from "./middleware/errorHandler.js";
import { getStorageMode } from "./services/repository.js";
import authRoutes from "./routes/auth.routes.js";
import companyRoutes from "./routes/company.routes.js";
import meetingsRoutes from "./routes/meetings.routes.js";
import actionItemsRoutes from "./routes/actionItems.routes.js";
import emailsAndIntegrationsRoutes from "./routes/emailsAndIntegrations.routes.js";
import voiceToTextRoutes from "./modules/voiceToText/voiceToText.routes.js";
import meetingIntelligenceRoutes from "./modules/meetingIntelligence/intelligence.routes.js";
import aiWritingRoutes from "./modules/aiWriting/aiWriting.routes.js";
import meetingMemoryRoutes from "./modules/meetingMemory/meetingMemory.routes.js";
import commitmentTrackingRoutes from "./modules/commitmentTracking/commitmentTracking.routes.js";
import integrationsOAuthRoutes from "./modules/integrations/integrationsOAuth.routes.js";

export function createApp() {
  const app = express();

  app.use(helmet());
  app.use(
    cors({
      origin: env.frontendOrigin,
      credentials: true,
    })
  );
  app.use(express.json({ limit: "2mb" }));

  app.get("/api/health", async (_req, res) => {
    try {
      const storage = await getStorageMode();
      res.json({
        status: "ok",
        service: "metakeet-ai-backend",
        ...storage,
        timestamp: new Date().toISOString(),
      });
    } catch (err) {
      res.status(503).json({
        status: "degraded",
        service: "metakeet-ai-backend",
        databaseConnected: false,
        error: err.message,
      });
    }
  });

  app.use("/api/auth", authRoutes);
  app.use("/api/company", companyRoutes);
  app.use("/api/meetings", meetingsRoutes);
  app.use("/api/action-items", actionItemsRoutes);
  app.use("/api", emailsAndIntegrationsRoutes);
  app.use("/api/voice-to-text", voiceToTextRoutes);
  app.use("/api/intelligence", meetingIntelligenceRoutes);
  app.use("/api/ai-writing", aiWritingRoutes);
  app.use("/api/meeting-memory", meetingMemoryRoutes);
  app.use("/api/commitments", commitmentTrackingRoutes);
  app.use("/api/integrations", integrationsOAuthRoutes);

  app.use((req, res) => {
    res.status(404).json({
      error: "Route not found",
      path: req.originalUrl,
    });
  });

  app.use(errorHandler);
  return app;
}
