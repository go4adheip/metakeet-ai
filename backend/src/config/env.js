import dotenv from "dotenv";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

dotenv.config({ path: path.resolve(__dirname, "../../.env") });

export const env = {
  host: process.env.HOST || "127.0.0.1",
  port: Number(process.env.PORT) || 5000,
  nodeEnv: process.env.NODE_ENV || "development",
  frontendOrigin: process.env.FRONTEND_ORIGIN || "http://localhost:5173",
  databaseUrl: process.env.DATABASE_URL || "",
  jwtSecret:
    process.env.JWT_SECRET || "metakeet-dev-only-secret-change-in-production",
  jwtExpiresIn: process.env.JWT_EXPIRES_IN || "7d",
  allowDemoFallback: process.env.ALLOW_DEMO_FALLBACK !== "false",
  mediaStorageDir:
    process.env.MEDIA_STORAGE_DIR ||
    path.resolve(__dirname, "../../storage/media"),
  sttProvider: process.env.STT_PROVIDER || "faster-whisper",
  fasterWhisperUrl: process.env.FASTER_WHISPER_URL || "http://localhost:8000",
  ocrServiceUrl: process.env.OCR_SERVICE_URL || "",
  llmProvider: process.env.LLM_PROVIDER || "ollama",
  llmApiUrl: process.env.LLM_API_URL || "http://localhost:11434/v1",
  llmApiKey: process.env.LLM_API_KEY || "",
  llmModel: process.env.LLM_MODEL || "llama3.1:8b",
  azureTenantId: process.env.AZURE_TENANT_ID || "common",
  azureClientId: process.env.AZURE_CLIENT_ID || "",
  azureClientSecret: process.env.AZURE_CLIENT_SECRET || "",
  microsoftRedirectUri:
    process.env.MICROSOFT_REDIRECT_URI ||
    "http://localhost:5000/api/integrations/microsoft/callback",
  googleClientId: process.env.GOOGLE_CLIENT_ID || "",
  googleClientSecret: process.env.GOOGLE_CLIENT_SECRET || "",
  googleRedirectUri:
    process.env.GOOGLE_REDIRECT_URI ||
    "http://localhost:5000/api/integrations/google/callback",
};
