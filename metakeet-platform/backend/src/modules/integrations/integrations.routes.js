import crypto from "node:crypto";
import { Router } from "express";
import { z } from "zod";
import { env } from "../../config/env.js";
import { pool } from "../../db/pool.js";
import { authenticate, requireRole } from "../../middleware/auth.js";
import { HttpError } from "../../middleware/errorHandler.js";
import { writeAuditLog } from "../../services/audit.js";
import { encryptToken } from "../../services/tokenCrypto.js";
import {
  decodeJwtClaims,
  extractEmailDomain,
  isGenericMicrosoftTenant,
  normalizeDomain,
  validateWorkspaceMicrosoftAccount,
} from "./microsoftWorkspaceAuth.js";
import {
  fetchTeamsCalendarMeetings,
  upsertTeamsMeetingInDb,
} from "./teamsGraph.service.js";

const router = Router();
const MS_PROVIDERS = new Set(["int_teams", "int_m365", "int_outlook"]);
const OAUTH_STATE_TTL_MS = 15 * 60_000;

export function signOAuthState(payload, secret = env.jwtSecret) {
  const body = Buffer.from(
    JSON.stringify({
      providerKey: payload.providerKey,
      companyId: payload.companyId,
      nonce: crypto.randomBytes(12).toString("hex"),
      exp: Date.now() + OAUTH_STATE_TTL_MS,
    })
  ).toString("base64url");
  const sig = crypto.createHmac("sha256", secret).update(body).digest("base64url");
  return `${body}.${sig}`;
}

export function verifyOAuthState(stateStr, secret = env.jwtSecret) {
  const raw = String(stateStr || "");
  const dotIdx = raw.lastIndexOf(".");
  if (dotIdx <= 0) {
    throw new HttpError(400, "Invalid or unsigned OAuth state parameter.");
  }
  const body = raw.slice(0, dotIdx);
  const sig = raw.slice(dotIdx + 1);
  const expectedSig = crypto
    .createHmac("sha256", secret)
    .update(body)
    .digest("base64url");
  const a = Buffer.from(sig);
  const b = Buffer.from(expectedSig);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    throw new HttpError(400, "OAuth state signature verification failed.");
  }
  let parsed;
  try {
    parsed = JSON.parse(Buffer.from(body, "base64url").toString("utf8"));
  } catch {
    throw new HttpError(400, "Malformed OAuth state payload.");
  }
  if (!parsed?.companyId || !parsed?.providerKey) {
    throw new HttpError(400, "Incomplete OAuth state payload.");
  }
  if (!Number.isFinite(Number(parsed.exp)) || Date.now() > Number(parsed.exp)) {
    throw new HttpError(400, "OAuth authorization session expired. Please try again.");
  }
  return parsed;
}

export function getFrontendRedirectOrigin(frontendOrigin = env.frontendOrigin) {
  const first = String(frontendOrigin || "http://localhost:5174")
    .split(",")[0]
    .trim()
    .replace(/\/+$/, "");
  return first || "http://localhost:5174";
}

export function buildAuthorizeCheck(
  providerKey,
  config = {},
  companyId = "",
  { workspaceDomain = "", companyTenantId = "", userEmail = "" } = {},
  runtimeEnv = env
) {
  if (MS_PROVIDERS.has(providerKey)) {
    const allowPersonal = runtimeEnv.allowPersonalMsAccounts;
    const clientId = config.clientId || runtimeEnv.azureClientId;
    const tenantId = allowPersonal
      ? config.tenantId || runtimeEnv.azureTenantId || "common"
      : config.tenantId || companyTenantId || runtimeEnv.azureTenantId;
    const redirectUri = config.redirectUri || runtimeEnv.microsoftRedirectUri;
    const normalizedDomain = normalizeDomain(workspaceDomain);

    const missing = [];
    if (!allowPersonal && (!tenantId || isGenericMicrosoftTenant(tenantId))) {
      missing.push(
        "AZURE_TENANT_ID (Dedicated Company M365 Tenant ID — generic 'common'/'consumers' not permitted)"
      );
    }
    if (!clientId) missing.push("AZURE_CLIENT_ID");
    if (!runtimeEnv.azureClientSecret) missing.push("AZURE_CLIENT_SECRET");

    const dedicatedTenant =
      Boolean(tenantId) && !isGenericMicrosoftTenant(tenantId);
    const scopes =
      providerKey === "int_outlook"
        ? "openid profile offline_access User.Read Mail.Send Mail.ReadWrite"
        : providerKey === "int_teams"
        ? allowPersonal && !dedicatedTenant
          ? "openid profile offline_access User.Read Calendars.Read"
          : "openid profile offline_access User.Read Calendars.Read OnlineMeetings.Read OnlineMeetingTranscript.Read.All"
        : "openid profile offline_access User.Read";

    const state = signOAuthState({ providerKey, companyId });

    let authorizeUrl = null;
    if (missing.length === 0) {
      const params = new URLSearchParams({
        client_id: clientId,
        response_type: "code",
        redirect_uri: redirectUri,
        response_mode: "query",
        scope: scopes,
        state,
        prompt: "select_account",
      });
      if (allowPersonal) {
        if (userEmail) params.set("login_hint", userEmail);
      } else if (normalizedDomain && normalizedDomain !== "localhost") {
        params.set("domain_hint", normalizedDomain);
        if (extractEmailDomain(userEmail) === normalizedDomain) {
          params.set("login_hint", userEmail);
        }
      }
      authorizeUrl = `https://login.microsoftonline.com/${encodeURIComponent(
        tenantId
      )}/oauth2/v2.0/authorize?${params.toString()}`;
    }

    return {
      configured: missing.length === 0,
      missingEnvVars: missing,
      authorizeUrl,
      redirectUri,
      workspaceDomain: normalizedDomain,
      workspaceEmailOnly: !allowPersonal,
      allowPersonalAccounts: allowPersonal,
    };
  }

  const clientId = config.clientId || runtimeEnv.googleClientId;
  const redirectUri = config.redirectUri || runtimeEnv.googleRedirectUri;
  const missing = [];
  if (!clientId) missing.push("GOOGLE_CLIENT_ID");
  if (!runtimeEnv.googleClientSecret) missing.push("GOOGLE_CLIENT_SECRET");

  const scopes =
    providerKey === "int_gmail"
      ? "openid email profile https://www.googleapis.com/auth/gmail.send"
      : "https://www.googleapis.com/auth/calendar.readonly";

  const state = signOAuthState({ providerKey, companyId });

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
    configured: missing.length === 0,
    missingEnvVars: missing,
    authorizeUrl,
    redirectUri,
  };
}

/**
 * Derives effective integration status from actual server configuration and
 * persisted OAuth token state rather than stale DB placeholder text:
 * - "Configuration Required": required server env/config is missing
 * - "OAuth Authorization Required": server config is complete, user OAuth pending
 * - "Connected": valid persisted OAuth token exists
 */
export function resolveIntegrationStatus(
  row,
  companyContext = {},
  runtimeEnv = env
) {
  const providerKey = row.id || row.provider_key;
  const check = buildAuthorizeCheck(
    providerKey,
    row.config || {},
    companyContext.companyId || "",
    companyContext,
    runtimeEnv
  );
  const hasToken = Boolean(row.hasToken);
  const connected = row.status === "Connected" && hasToken;
  const status = !check.configured
    ? "Configuration Required"
    : connected
    ? "Connected"
    : "OAuth Authorization Required";

  return {
    status,
    connected,
    oauthRequired: check.configured && !connected,
    configured: check.configured,
    missingEnvVars: check.missingEnvVars,
  };
}

export function getAiServicesStatus(currentEnv = env) {
  return {
    sttConfigured: Boolean(currentEnv.sttApiUrl),
    llmConfigured: Boolean(currentEnv.llmApiUrl),
    ocrConfigured: Boolean(currentEnv.ocrApiUrl),
    ocrRequired: false,
    sttProvider: currentEnv.sttProvider,
    llmProvider: currentEnv.llmProvider,
    llmModel: currentEnv.llmApiUrl ? currentEnv.llmModel : null,
  };
}

router.get("/", authenticate, async (req, res, next) => {
  try {
    const [intRes, compRes] = await Promise.all([
      pool.query(
        `SELECT provider_key AS id, name, category, status,
                (token_encrypted IS NOT NULL) AS "hasToken",
                config_json AS config, updated_at AS "updatedAt"
         FROM integrations WHERE company_id = $1 ORDER BY name ASC`,
        [req.companyId]
      ),
      pool.query(
        `SELECT domain, microsoft_tenant_id AS "microsoftTenantId" FROM companies WHERE id = $1 LIMIT 1`,
        [req.companyId]
      ),
    ]);
    const comp = compRes.rows[0] || {};
    const companyContext = {
      companyId: req.companyId,
      workspaceDomain: comp.domain || "",
      companyTenantId: comp.microsoftTenantId || "",
      userEmail: req.user?.email || "",
    };
    const integrations = intRes.rows.map((row) => {
      const resolved = resolveIntegrationStatus(row, companyContext);
      return {
        id: row.id,
        name: row.name,
        category: row.category,
        status: resolved.status,
        connected: resolved.connected,
        oauthRequired: resolved.oauthRequired,
        missingEnvVars: resolved.missingEnvVars,
        config: row.config,
        updatedAt: row.updatedAt,
      };
    });
    res.json({
      integrations,
      aiServices: getAiServicesStatus(),
    });
  } catch (err) {
    next(err);
  }
});

router.put(
  "/:providerKey",
  authenticate,
  requireRole(["Super Admin", "Company Admin"]),
  async (req, res, next) => {
    try {
      const config = z
        .object({
          clientId: z.string().max(200).optional(),
          tenantId: z.string().max(200).optional(),
          redirectUri: z.string().max(300).optional(),
        })
        .parse(req.body);

      const { rows } = await pool.query(
        `UPDATE integrations
         SET config_json = $3,
             status = CASE
               WHEN token_encrypted IS NOT NULL AND status = 'Connected' THEN 'Connected'
               ELSE 'Configuration Saved (OAuth Pending)'
             END,
             updated_at = NOW()
         WHERE company_id = $1 AND provider_key = $2
         RETURNING provider_key AS id, name, category, status, config_json AS config`,
        [req.companyId, req.params.providerKey, JSON.stringify(config)]
      );
      if (!rows[0]) throw new HttpError(404, "Integration provider not found.");

      await writeAuditLog({
        companyId: req.companyId,
        userId: req.user.id,
        actorName: req.user.name,
        actorRole: req.user.role,
        action: "INTEGRATION_CONFIGURED",
        target: rows[0].name,
        ipAddress: req.ip,
      });

      res.json({ integration: rows[0] });
    } catch (err) {
      next(err);
    }
  }
);

router.get("/oauth/:providerKey/authorize-url", authenticate, async (req, res, next) => {
  try {
    const [intRes, compRes] = await Promise.all([
      pool.query(
        `SELECT provider_key AS id, config_json AS config
         FROM integrations WHERE company_id = $1 AND provider_key = $2 LIMIT 1`,
        [req.companyId, req.params.providerKey]
      ),
      pool.query(
        `SELECT domain, microsoft_tenant_id AS "microsoftTenantId" FROM companies WHERE id = $1 LIMIT 1`,
        [req.companyId]
      ),
    ]);
    if (!intRes.rows[0]) throw new HttpError(404, "Integration provider not found.");

    const comp = compRes.rows[0] || {};
    res.json(
      buildAuthorizeCheck(req.params.providerKey, intRes.rows[0].config || {}, req.companyId, {
        workspaceDomain: comp.domain || "",
        companyTenantId: comp.microsoftTenantId || "",
        userEmail: req.user?.email || "",
      })
    );
  } catch (err) {
    next(err);
  }
});

router.get("/microsoft/callback", async (req, res, next) => {
  const targetOrigin = getFrontendRedirectOrigin();

  try {
    const { code, state, error, error_description: errorDesc } = req.query;
    if (error) {
      return res.redirect(
        `${targetOrigin}/?oauthError=${encodeURIComponent(errorDesc || String(error))}`
      );
    }
    if (!code || !state) throw new HttpError(400, "Missing code or state.");

    const parsed = verifyOAuthState(state);
    const [intRes, compRes] = await Promise.all([
      pool.query(
        `SELECT config_json AS config FROM integrations WHERE company_id = $1 AND provider_key = $2`,
        [parsed.companyId, parsed.providerKey]
      ),
      pool.query(
        `SELECT domain, microsoft_tenant_id AS "microsoftTenantId" FROM companies WHERE id = $1 LIMIT 1`,
        [parsed.companyId]
      ),
    ]);
    const cfg = intRes.rows[0]?.config || {};
    const comp = compRes.rows[0] || {};
    const allowPersonal = env.allowPersonalMsAccounts;
    const tenantId = allowPersonal
      ? cfg.tenantId || env.azureTenantId || "common"
      : cfg.tenantId || comp.microsoftTenantId || env.azureTenantId;

    if (!allowPersonal && (!tenantId || isGenericMicrosoftTenant(tenantId))) {
      return res.redirect(
        `${targetOrigin}/?oauthError=${encodeURIComponent(
          "A dedicated company Microsoft Entra Tenant ID is required. Personal Microsoft tenants are not allowed."
        )}&provider=${encodeURIComponent(parsed.providerKey)}`
      );
    }

    const tokenRes = await fetch(
      `https://login.microsoftonline.com/${encodeURIComponent(tenantId)}/oauth2/v2.0/token`,
      {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
          client_id: cfg.clientId || env.azureClientId,
          client_secret: env.azureClientSecret,
          code: String(code),
          redirect_uri: cfg.redirectUri || env.microsoftRedirectUri,
          grant_type: "authorization_code",
        }),
      }
    );
    const tokens = await tokenRes.json();
    if (!tokenRes.ok || !tokens.access_token) {
      return res.redirect(
        `${targetOrigin}/?oauthError=${encodeURIComponent(
          tokens.error_description || tokens.error || "Microsoft token exchange failed."
        )}&provider=${encodeURIComponent(parsed.providerKey)}`
      );
    }

    const claims = decodeJwtClaims(tokens.id_token);
    let profile = {};
    try {
      const meRes = await fetch(
        "https://graph.microsoft.com/v1.0/me?$select=id,displayName,mail,userPrincipalName",
        { headers: { Authorization: `Bearer ${tokens.access_token}` } }
      );
      if (meRes.ok) {
        profile = await meRes.json();
      }
    } catch {
      // Fallback to id_token claims if /me call fails
    }

    const accountEmail =
      profile.mail ||
      profile.userPrincipalName ||
      claims.preferred_username ||
      claims.email ||
      claims.upn ||
      "";

    const validation = validateWorkspaceMicrosoftAccount({
      accountEmail,
      accountTenantId: claims.tid || "",
      workspaceDomain: comp.domain || "",
      configuredTenantId: tenantId,
      allowPersonalAccounts: allowPersonal,
    });

    if (!validation.valid) {
      await writeAuditLog({
        companyId: parsed.companyId,
        actorName: accountEmail || "Microsoft OAuth",
        actorRole: "OAuth",
        action: "MICROSOFT_OAUTH_REJECTED",
        target: parsed.providerKey,
        detail: validation.reason,
        ipAddress: req.ip,
      });

      return res.redirect(
        `${targetOrigin}/?oauthError=${encodeURIComponent(
          validation.reason
        )}&provider=${encodeURIComponent(parsed.providerKey)}`
      );
    }

    const storedTokens = {
      ...tokens,
      expires_at: Date.now() + (Number(tokens.expires_in) || 3600) * 1000,
      connected_email: validation.email,
      connected_name: profile.displayName || claims.name || "",
      account_type: validation.accountType,
      tenant_id: claims.tid || tenantId,
    };

    const nextConfig = {
      ...cfg,
      connectedAccountEmail: validation.email,
      connectedAccountType: validation.accountType,
    };

    await pool.query(
      `UPDATE integrations
       SET status = 'Connected', token_encrypted = $3, config_json = $4, updated_at = NOW()
       WHERE company_id = $1 AND provider_key = $2`,
      [
        parsed.companyId,
        parsed.providerKey,
        encryptToken(storedTokens),
        JSON.stringify(nextConfig),
      ]
    );

    if (parsed.providerKey === "int_teams") {
      try {
        const calendarMeetings = await fetchTeamsCalendarMeetings(tokens.access_token, {
          daysBack: 7,
          daysAhead: 14,
          top: 15,
        });
        for (const m of calendarMeetings) {
          await upsertTeamsMeetingInDb({
            companyId: parsed.companyId,
            userId: null,
            graphEventId: m.graphEventId,
            title: m.title,
            startTime: m.startTime,
            durationMinutes: m.durationMinutes,
            attendees: m.attendees,
            transcriptData: null,
          });
        }
      } catch {
        // Non-blocking: OAuth connection still succeeds even if initial calendar sync has 0 meetings
      }
    }

    await writeAuditLog({
      companyId: parsed.companyId,
      actorName: validation.email,
      actorRole: "OAuth",
      action: "MICROSOFT_OAUTH_CONNECTED",
      target: parsed.providerKey,
      detail: `Verified ${validation.accountType} account ${validation.email}`,
      ipAddress: req.ip,
    });

    res.redirect(
      `${targetOrigin}/?oauthConnected=${encodeURIComponent(
        parsed.providerKey
      )}&email=${encodeURIComponent(validation.email)}&accountType=${encodeURIComponent(
        validation.accountType
      )}`
    );
  } catch (err) {
    return res.redirect(
      `${targetOrigin}/?oauthError=${encodeURIComponent(
        err?.message || "Microsoft OAuth callback failed."
      )}`
    );
  }
});

router.get("/google/callback", async (req, res) => {
  const targetOrigin = getFrontendRedirectOrigin();
  try {
    const { code, state, error } = req.query;
    if (error) {
      return res.redirect(
        `${targetOrigin}/?oauthError=${encodeURIComponent(String(error))}`
      );
    }
    if (!code || !state) throw new HttpError(400, "Missing code or state.");

    const parsed = verifyOAuthState(state);
    const intRes = await pool.query(
      `SELECT config_json AS config FROM integrations WHERE company_id = $1 AND provider_key = $2`,
      [parsed.companyId, parsed.providerKey]
    );
    const cfg = intRes.rows[0]?.config || {};

    const tokenRes = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        client_id: cfg.clientId || env.googleClientId,
        client_secret: env.googleClientSecret,
        code: String(code),
        redirect_uri: cfg.redirectUri || env.googleRedirectUri,
        grant_type: "authorization_code",
      }),
    });
    const tokens = await tokenRes.json();
    if (!tokenRes.ok || !tokens.access_token) {
      throw new HttpError(400, tokens.error_description || "Google token exchange failed.");
    }

    let profile = {};
    if (parsed.providerKey === "int_gmail") {
      try {
        const userInfoRes = await fetch(
          "https://www.googleapis.com/oauth2/v3/userinfo",
          { headers: { Authorization: `Bearer ${tokens.access_token}` } }
        );
        if (userInfoRes.ok) {
          profile = await userInfoRes.json();
        }
      } catch {
        // Non-blocking: token exchange still succeeds even if userinfo lookup is unavailable
      }
    }

    const connectedEmail = String(profile.email || "").trim().toLowerCase();
    const connectedName = String(profile.name || "").trim();

    const storedTokens = {
      ...tokens,
      expires_at: Date.now() + (Number(tokens.expires_in) || 3600) * 1000,
      ...(connectedEmail ? { connected_email: connectedEmail } : {}),
      ...(connectedName ? { connected_name: connectedName } : {}),
    };

    const nextConfig =
      connectedEmail && parsed.providerKey === "int_gmail"
        ? { ...cfg, connectedAccountEmail: connectedEmail }
        : cfg;

    await pool.query(
      `UPDATE integrations
       SET status = 'Connected', token_encrypted = $3, config_json = $4, updated_at = NOW()
       WHERE company_id = $1 AND provider_key = $2`,
      [
        parsed.companyId,
        parsed.providerKey,
        encryptToken(storedTokens),
        JSON.stringify(nextConfig),
      ]
    );

    await writeAuditLog({
      companyId: parsed.companyId,
      actorName: connectedEmail || "Google OAuth",
      actorRole: "OAuth",
      action: "GOOGLE_OAUTH_CONNECTED",
      target: parsed.providerKey,
      detail: connectedEmail
        ? `Connected Google OAuth account ${connectedEmail} via signed state`
        : "Connected Google OAuth integration via signed state",
      ipAddress: req.ip,
    });

    res.redirect(
      `${targetOrigin}/?oauthConnected=${encodeURIComponent(parsed.providerKey)}${
        connectedEmail ? `&email=${encodeURIComponent(connectedEmail)}` : ""
      }`
    );
  } catch (err) {
    return res.redirect(
      `${targetOrigin}/?oauthError=${encodeURIComponent(
        err?.message || "Google OAuth callback failed."
      )}`
    );
  }
});

router.get("/teams/manifest", authenticate, async (req, res, next) => {
  try {
    const [intRes, compRes] = await Promise.all([
      pool.query(
        `SELECT config_json AS config FROM integrations WHERE company_id = $1 AND provider_key = 'int_teams' LIMIT 1`,
        [req.companyId]
      ),
      pool.query(
        `SELECT name, domain, microsoft_tenant_id AS "microsoftTenantId" FROM companies WHERE id = $1 LIMIT 1`,
        [req.companyId]
      ),
    ]);

    const cfg = intRes.rows[0]?.config || {};
    const comp = compRes.rows[0] || {};
    const clientId = cfg.clientId || env.azureClientId || "YOUR-AZURE-ENTRA-CLIENT-ID";
    const appOrigin = String(req.query.origin || env.frontendOrigin || "https://localhost:5174").replace(/\/$/, "");
    let domainHost = "localhost";
    try {
      domainHost = new URL(appOrigin).hostname;
    } catch {
      domainHost = comp.domain || "localhost";
    }

    const manifest = {
      $schema: "https://developer.microsoft.com/en-us/json-schemas/teams/v1.17/MicrosoftTeams.schema.json",
      manifestVersion: "1.17",
      version: "2.0.0",
      id: "c394b1e0-88a1-4e72-9d01-202600000002",
      developer: {
        name: comp.name || "METAKEET AI",
        websiteUrl: appOrigin,
        privacyUrl: `${appOrigin}/privacy`,
        termsOfUseUrl: `${appOrigin}/terms`,
      },
      icons: { color: "color.png", outline: "outline.png" },
      name: {
        short: "METAKEET AI",
        full: "METAKEET AI — Enterprise Meeting Intelligence",
      },
      description: {
        short: "Microsoft 365 tenant-authorized meeting intelligence & action tracking.",
        full: "Captures permitted Microsoft Teams meeting transcripts, tracks commitments in PostgreSQL, and prepares human-approved follow-up emails.",
      },
      accentColor: "#2563EB",
      configurableTabs: [
        {
          configurationUrl: `${appOrigin}/?teamsSidePanel=1`,
          canUpdateConfiguration: true,
          scopes: ["groupchat", "team"],
          context: ["meetingSidePanel", "meetingChatTab", "meetingStage"],
        },
      ],
      permissions: ["identity", "messageTeamMembers"],
      devicePermissions: ["media"],
      validDomains: [domainHost],
      webApplicationInfo: {
        id: clientId,
        resource: `api://${domainHost}/${clientId}`,
      },
    };

    res.json({ manifest });
  } catch (err) {
    next(err);
  }
});

router.post(
  "/:providerKey/disconnect",
  authenticate,
  requireRole(["Super Admin", "Company Admin"]),
  async (req, res, next) => {
    try {
      const { rows } = await pool.query(
        `UPDATE integrations
         SET status = 'Not Connected',
             token_encrypted = NULL,
             config_json = COALESCE(config_json, '{}'::jsonb) - 'connectedAccountEmail' - 'connectedAccountType',
             updated_at = NOW()
         WHERE company_id = $1 AND provider_key = $2
         RETURNING provider_key AS id, name, category, status`,
        [req.companyId, req.params.providerKey]
      );
      if (!rows[0]) throw new HttpError(404, "Integration not found.");
      res.json({ integration: rows[0] });
    } catch (err) {
      next(err);
    }
  }
);

export default router;
