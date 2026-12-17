import crypto from "node:crypto";
import { env } from "../../config/env.js";

const deriveKey = () =>
  crypto.createHash("sha256").update(env.jwtSecret).digest();

export function encryptTokenPayload(payload) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", deriveKey(), iv);
  const encrypted = Buffer.concat([
    cipher.update(JSON.stringify(payload), "utf8"),
    cipher.final(),
  ]);
  const tag = cipher.getAuthTag();
  return `${iv.toString("hex")}:${tag.toString("hex")}:${encrypted.toString("hex")}`;
}

export function decryptTokenPayload(serialized) {
  if (!serialized || typeof serialized !== "string") return null;
  const parts = serialized.split(":");
  if (parts.length !== 3) return null;
  const [ivHex, tagHex, dataHex] = parts;
  const decipher = crypto.createDecipheriv(
    "aes-256-gcm",
    deriveKey(),
    Buffer.from(ivHex, "hex")
  );
  decipher.setAuthTag(Buffer.from(tagHex, "hex"));
  const decrypted = Buffer.concat([
    decipher.update(Buffer.from(dataHex, "hex")),
    decipher.final(),
  ]);
  return JSON.parse(decrypted.toString("utf8"));
}

const MICROSOFT_PROVIDERS = new Set(["int_teams", "int_m365", "int_outlook"]);
const GOOGLE_PROVIDERS = new Set(["int_gmail", "int_gcal"]);

export function getOAuthReadiness(providerKey, overrides = {}) {
  if (MICROSOFT_PROVIDERS.has(providerKey)) {
    const clientId = overrides.clientId || env.azureClientId;
    const tenantId = overrides.tenantId || env.azureTenantId || "common";
    const clientSecret = env.azureClientSecret;
    const redirectUri = overrides.redirectUri || env.microsoftRedirectUri;

    const missing = [];
    if (!clientId) missing.push("AZURE_CLIENT_ID");
    if (!clientSecret) missing.push("AZURE_CLIENT_SECRET");

    const scopes =
      providerKey === "int_outlook"
        ? "openid profile offline_access User.Read Mail.Send Mail.ReadWrite"
        : providerKey === "int_teams"
        ? "openid profile offline_access User.Read OnlineMeetings.Read"
        : "openid profile offline_access User.Read Directory.Read.All";

    const state = Buffer.from(
      JSON.stringify({ providerKey, companyId: overrides.companyId || "" })
    ).toString("base64url");

    const authorizeUrl =
      missing.length === 0
        ? `https://login.microsoftonline.com/${encodeURIComponent(
            tenantId
          )}/oauth2/v2.0/authorize?client_id=${encodeURIComponent(
            clientId
          )}&response_type=code&redirect_uri=${encodeURIComponent(
            redirectUri
          )}&response_mode=query&scope=${encodeURIComponent(
            scopes
          )}&state=${encodeURIComponent(state)}`
        : null;

    return {
      providerKey,
      family: "microsoft",
      configured: missing.length === 0,
      missingEnvVars: missing,
      authorizeUrl,
      redirectUri,
    };
  }

  if (GOOGLE_PROVIDERS.has(providerKey)) {
    const clientId = overrides.clientId || env.googleClientId;
    const clientSecret = env.googleClientSecret;
    const redirectUri = overrides.redirectUri || env.googleRedirectUri;

    const missing = [];
    if (!clientId) missing.push("GOOGLE_CLIENT_ID");
    if (!clientSecret) missing.push("GOOGLE_CLIENT_SECRET");

    const scopes =
      providerKey === "int_gmail"
        ? "https://www.googleapis.com/auth/gmail.send https://www.googleapis.com/auth/gmail.compose"
        : "https://www.googleapis.com/auth/calendar.readonly";

    const state = Buffer.from(
      JSON.stringify({ providerKey, companyId: overrides.companyId || "" })
    ).toString("base64url");

    const authorizeUrl =
      missing.length === 0
        ? `https://accounts.google.com/o/oauth2/v2/auth?client_id=${encodeURIComponent(
            clientId
          )}&redirect_uri=${encodeURIComponent(
            redirectUri
          )}&response_type=code&access_type=offline&prompt=consent&scope=${encodeURIComponent(
            scopes
          )}&state=${encodeURIComponent(state)}`
        : null;

    return {
      providerKey,
      family: "google",
      configured: missing.length === 0,
      missingEnvVars: missing,
      authorizeUrl,
      redirectUri,
    };
  }

  return {
    providerKey,
    family: "unknown",
    configured: false,
    missingEnvVars: ["UNKNOWN_PROVIDER"],
    authorizeUrl: null,
  };
}

export async function exchangeMicrosoftCode({ code, tenantId = "common", redirectUri }) {
  const tokenUrl = `https://login.microsoftonline.com/${encodeURIComponent(
    tenantId || env.azureTenantId || "common"
  )}/oauth2/v2.0/token`;

  const body = new URLSearchParams({
    client_id: env.azureClientId,
    client_secret: env.azureClientSecret,
    code,
    redirect_uri: redirectUri || env.microsoftRedirectUri,
    grant_type: "authorization_code",
  });

  const res = await fetch(tokenUrl, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body,
  });
  const data = await res.json();
  if (!res.ok || !data.access_token) {
    throw new Error(data.error_description || data.error || "Microsoft OAuth exchange failed");
  }
  return data;
}

export async function exchangeGoogleCode({ code, redirectUri }) {
  const body = new URLSearchParams({
    client_id: env.googleClientId,
    client_secret: env.googleClientSecret,
    code,
    redirect_uri: redirectUri || env.googleRedirectUri,
    grant_type: "authorization_code",
  });

  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body,
  });
  const data = await res.json();
  if (!res.ok || !data.access_token) {
    throw new Error(data.error_description || data.error || "Google OAuth exchange failed");
  }
  return data;
}
