import dotenv from "dotenv";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

dotenv.config({ path: path.resolve(__dirname, "../../.env") });

const stripTrailingSlash = (val = "") =>
  String(val || "").trim().replace(/\/+$/, "");

export function normalizeSttBaseUrl(val = "") {
  return stripTrailingSlash(val).replace(
    /\/(v1\/audio\/transcriptions|health)$/i,
    ""
  );
}

export function normalizeLlmBaseUrl(val = "") {
  return stripTrailingSlash(val).replace(/\/chat\/completions$/i, "");
}

export function resolveGoogleRedirectUri(procEnv = process.env) {
  if (procEnv.GOOGLE_REDIRECT_URI) return procEnv.GOOGLE_REDIRECT_URI;
  if (procEnv.RENDER_EXTERNAL_URL) {
    return `${stripTrailingSlash(
      procEnv.RENDER_EXTERNAL_URL
    )}/api/integrations/google/callback`;
  }
  return "http://127.0.0.1:5060/api/integrations/google/callback";
}

export const env = {
  host:
    process.env.HOST ||
    (process.env.NODE_ENV === "production" ? "0.0.0.0" : "127.0.0.1"),
  port: Number(process.env.PORT) || 5060,
  nodeEnv: process.env.NODE_ENV || "development",
  frontendOrigin: process.env.FRONTEND_ORIGIN || "http://127.0.0.1:5174",
  databaseUrl: process.env.DATABASE_URL || "",
  pgHost: process.env.PGHOST || "127.0.0.1",
  pgPort: Number(process.env.PGPORT) || 5432,
  pgUser: process.env.PGUSER || "postgres",
  pgPassword: process.env.PGPASSWORD || "",
  pgDatabase: process.env.PGDATABASE || "metakeet_platform",
  jwtSecret: process.env.JWT_SECRET || "dev-only-change-in-production-secret",
  jwtExpiresIn: process.env.JWT_EXPIRES_IN || "7d",
  mediaStorageDir:
    process.env.MEDIA_STORAGE_DIR ||
    path.resolve(__dirname, "../../storage/media"),
  maxStoredRecordings: Math.max(
    1,
    Number(process.env.MAX_STORED_RECORDINGS) || 4
  ),
  sttProvider: process.env.STT_PROVIDER || "faster-whisper",
  sttApiUrl: normalizeSttBaseUrl(
    process.env.STT_API_URL || process.env.FASTER_WHISPER_URL
  ),
  sttApiKey: process.env.STT_API_KEY || "",
  sttTimeoutMs: Number(process.env.STT_TIMEOUT_MS) || 120000,
  sttHealthTimeoutMs: Number(process.env.STT_HEALTH_TIMEOUT_MS) || 15000,
  llmProvider: process.env.LLM_PROVIDER || "ollama",
  llmApiUrl: normalizeLlmBaseUrl(process.env.LLM_API_URL),
  llmApiKey: process.env.LLM_API_KEY || "",
  llmModel: process.env.LLM_MODEL || "llama3.1:8b",
  llmTimeoutMs: Number(process.env.LLM_TIMEOUT_MS) || 120000,
  ocrApiUrl: stripTrailingSlash(
    process.env.OCR_API_URL || process.env.OCR_SERVICE_URL
  ),
  ocrApiKey: process.env.OCR_API_KEY || "",
  azureTenantId: process.env.AZURE_TENANT_ID || "",
  azureClientId: process.env.AZURE_CLIENT_ID || "",
  azureClientSecret: process.env.AZURE_CLIENT_SECRET || "",
  allowPersonalMsAccounts: process.env.ALLOW_PERSONAL_MS_ACCOUNTS !== "false",
  microsoftRedirectUri:
    process.env.MICROSOFT_REDIRECT_URI ||
    (process.env.RENDER_EXTERNAL_URL
      ? `${stripTrailingSlash(
          process.env.RENDER_EXTERNAL_URL
        )}/api/integrations/microsoft/callback`
      : "http://127.0.0.1:5060/api/integrations/microsoft/callback"),
  googleClientId: process.env.GOOGLE_CLIENT_ID || "",
  googleClientSecret: process.env.GOOGLE_CLIENT_SECRET || "",
  googleRedirectUri: resolveGoogleRedirectUri(process.env),
  automationApiKey: process.env.AUTOMATION_API_KEY || "",
  automationCompanyId: String(process.env.AUTOMATION_COMPANY_ID || "").trim(),
  n8nWebhookSecret: process.env.N8N_WEBHOOK_SECRET || "",
  n8nMomWebhookUrl: stripTrailingSlash(
    process.env.N8N_MEETING_COMPLETED_WEBHOOK_URL ||
      process.env.N8N_MOM_WEBHOOK_URL
  ),
};

export function validateRuntimeConfig(runtimeEnv = env) {
  if (runtimeEnv.nodeEnv === "production") {
    const secret = String(runtimeEnv.jwtSecret || "").trim();
    if (!secret || secret === "dev-only-change-in-production-secret" || secret.length < 32) {
      throw new Error(
        "FATAL: JWT_SECRET must be set to a strong random secret (>= 32 chars) in production."
      );
    }
  }
}
