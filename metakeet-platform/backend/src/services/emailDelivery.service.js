import { env } from "../config/env.js";
import { pool } from "../db/pool.js";
import { HttpError } from "../middleware/errorHandler.js";
import { writeAuditLog } from "./audit.js";
import { decryptToken, encryptToken } from "./tokenCrypto.js";
import { graphFetch } from "../modules/integrations/teamsGraph.service.js";

async function refreshOutlookAccessToken({ companyId, integ, tokenData }) {
  if (!tokenData?.refresh_token || !env.azureClientId || !env.azureClientSecret) {
    return tokenData?.access_token || "";
  }
  const cfg = integ.config || {};
  const isPersonalAccount =
    tokenData.account_type === "personal" ||
    tokenData.tenant_id === "9188040d-6c67-4c5b-b112-36a304b66dad";
  const tenantId = isPersonalAccount
    ? "common"
    : tokenData.tenant_id ||
      cfg.tenantId ||
      env.azureTenantId ||
      (env.allowPersonalMsAccounts ? "common" : "");
  if (!tenantId) return tokenData.access_token || "";

  const refreshRes = await graphFetch(
    `https://login.microsoftonline.com/${encodeURIComponent(tenantId)}/oauth2/v2.0/token`,
    {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        client_id: cfg.clientId || env.azureClientId,
        client_secret: env.azureClientSecret,
        refresh_token: tokenData.refresh_token,
        scope:
          tokenData.scope ||
          "openid profile offline_access User.Read Mail.Send Mail.ReadWrite",
        grant_type: "refresh_token",
      }),
    },
    15000,
    "Outlook OAuth token refresh"
  );
  const refreshed = await refreshRes.json().catch(() => ({}));
  if (!refreshRes.ok || !refreshed.access_token) {
    throw new HttpError(
      401,
      refreshed.error_description ||
        "Outlook OAuth token expired and refresh failed. Reconnect Outlook under Integrations."
    );
  }

  const nextTokens = {
    ...tokenData,
    ...refreshed,
    refresh_token: refreshed.refresh_token || tokenData.refresh_token,
    expires_at: Date.now() + (Number(refreshed.expires_in) || 3600) * 1000,
  };
  await pool.query(
    `UPDATE integrations SET token_encrypted = $3, updated_at = NOW()
     WHERE company_id = $1 AND provider_key = $2`,
    [companyId, "int_outlook", encryptToken(nextTokens)]
  ).catch(() => {});

  return nextTokens.access_token;
}

function encodeMimeHeaderUtf8(value = "") {
  const clean = String(value || "").replace(/[\r\n]+/g, " ").trim();
  if (/^[\x20-\x7E]*$/.test(clean)) return clean;
  return `=?UTF-8?B?${Buffer.from(clean, "utf8").toString("base64")}?=`;
}

async function refreshGmailAccessToken({ companyId, integ, tokenData }) {
  const cfg = integ.config || {};
  const clientId = cfg.clientId || env.googleClientId;
  if (!tokenData?.refresh_token || !clientId || !env.googleClientSecret) {
    return tokenData?.access_token || "";
  }

  const refreshRes = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: clientId,
      client_secret: env.googleClientSecret,
      refresh_token: tokenData.refresh_token,
      grant_type: "refresh_token",
    }),
  });
  const refreshed = await refreshRes.json().catch(() => ({}));
  if (!refreshRes.ok || !refreshed.access_token) {
    throw new HttpError(
      401,
      refreshed.error_description ||
        "Gmail OAuth token expired and refresh failed. Reconnect Gmail under Integrations."
    );
  }

  const nextTokens = {
    ...tokenData,
    ...refreshed,
    refresh_token: refreshed.refresh_token || tokenData.refresh_token,
    expires_at: Date.now() + (Number(refreshed.expires_in) || 3600) * 1000,
  };
  await pool
    .query(
      `UPDATE integrations SET token_encrypted = $3, updated_at = NOW()
       WHERE company_id = $1 AND provider_key = $2`,
      [companyId, "int_gmail", encryptToken(nextTokens)]
    )
    .catch(() => {});

  return nextTokens.access_token;
}

/**
 * Sends an explicitly approved email draft through the company's connected
 * Microsoft Outlook or Gmail OAuth integration and persists delivery state.
 * Prevents duplicate sends if the draft has already been sent.
 */
export async function deliverApprovedEmailDraft({
  companyId,
  draftId,
  provider,
  approvedByUserId = null,
  actorName = "METAKEET AI",
  actorRole = "User",
  ipAddress = "",
}) {
  const draftRes = await pool.query(
    `SELECT id, subject, body, recipients_json AS recipients, status,
            automation_status AS "automationStatus", sent_at AS "sentAt"
     FROM email_drafts WHERE id = $1 AND company_id = $2 LIMIT 1`,
    [draftId, companyId]
  );
  const draft = draftRes.rows[0];
  if (!draft) throw new HttpError(404, "Email draft not found.");

  // Idempotent guard against duplicate sends during retries or repeated clicks
  if (
    draft.sentAt ||
    draft.automationStatus === "sent" ||
    String(draft.status || "").startsWith("Sent via")
  ) {
    return {
      ...draft,
      alreadySent: true,
      duplicatePrevented: true,
    };
  }

  if (!draft.recipients?.length) {
    throw new HttpError(400, "Add at least one recipient before sending.");
  }

  const providerKey = provider === "Gmail" ? "int_gmail" : "int_outlook";
  const intRes = await pool.query(
    `SELECT status, token_encrypted AS "tokenEncrypted", config_json AS config
     FROM integrations WHERE company_id = $1 AND provider_key = $2 LIMIT 1`,
    [companyId, providerKey]
  );
  const integ = intRes.rows[0];
  if (!integ || integ.status !== "Connected" || !integ.tokenEncrypted) {
    throw new HttpError(
      412,
      `${provider} OAuth is not connected. Complete OAuth authentication under Integrations first.`
    );
  }

  const tokenData = decryptToken(integ.tokenEncrypted);
  if (!tokenData?.access_token) {
    throw new HttpError(412, `Stored OAuth token for ${provider} is invalid.`);
  }

  if (provider === "Outlook") {
    let accessToken = tokenData.access_token;
    const expiresAt = Number(tokenData.expires_at || 0);
    if (expiresAt > 0 && Date.now() >= expiresAt - 60_000 && tokenData.refresh_token) {
      accessToken = await refreshOutlookAccessToken({ companyId, integ, tokenData });
    }

    const sendPayload = JSON.stringify({
      message: {
        subject: draft.subject,
        body: { contentType: "Text", content: draft.body },
        toRecipients: draft.recipients.map((address) => ({
          emailAddress: { address },
        })),
      },
      saveToSentItems: true,
    });

    let mailRes = await graphFetch(
      "https://graph.microsoft.com/v1.0/me/sendMail",
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${accessToken}`,
          "Content-Type": "application/json",
        },
        body: sendPayload,
      },
      15000,
      "Microsoft Graph sendMail"
    );

    if (mailRes.status === 401 && tokenData.refresh_token) {
      accessToken = await refreshOutlookAccessToken({ companyId, integ, tokenData });
      mailRes = await graphFetch(
        "https://graph.microsoft.com/v1.0/me/sendMail",
        {
          method: "POST",
          headers: {
            Authorization: `Bearer ${accessToken}`,
            "Content-Type": "application/json",
          },
          body: sendPayload,
        },
        15000,
        "Microsoft Graph sendMail"
      );
    }

    if (!mailRes.ok) {
      const errBody = await mailRes.json().catch(() => ({}));
      const errMsg = errBody?.error?.message || `HTTP ${mailRes.status}`;
      throw new HttpError(
        mailRes.status === 403 ? 403 : 502,
        `Microsoft Graph sendMail failed (${mailRes.status}): ${errMsg}`
      );
    }
  } else {
    let accessToken = tokenData.access_token;
    const expiresAt = Number(tokenData.expires_at || 0);
    if (expiresAt > 0 && Date.now() >= expiresAt - 60_000 && tokenData.refresh_token) {
      accessToken = await refreshGmailAccessToken({ companyId, integ, tokenData });
    }

    const rawMime = [
      `To: ${draft.recipients.join(", ")}`,
      `Subject: ${encodeMimeHeaderUtf8(draft.subject)}`,
      "MIME-Version: 1.0",
      "Content-Type: text/plain; charset=utf-8",
      "",
      draft.body,
    ].join("\r\n");
    const raw = Buffer.from(rawMime, "utf8").toString("base64url");
    let gmailRes = await fetch(
      "https://gmail.googleapis.com/gmail/v1/users/me/messages/send",
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${accessToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ raw }),
      }
    );

    if (gmailRes.status === 401 && tokenData.refresh_token) {
      accessToken = await refreshGmailAccessToken({ companyId, integ, tokenData });
      gmailRes = await fetch(
        "https://gmail.googleapis.com/gmail/v1/users/me/messages/send",
        {
          method: "POST",
          headers: {
            Authorization: `Bearer ${accessToken}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ raw }),
        }
      );
    }

    if (!gmailRes.ok) {
      const errBody = await gmailRes.json().catch(() => ({}));
      const errMsg =
        errBody?.error?.message ||
        errBody?.error_description ||
        `HTTP ${gmailRes.status}`;
      throw new HttpError(
        gmailRes.status === 403 ? 403 : 502,
        `Gmail API send failed (${gmailRes.status}): ${errMsg}`
      );
    }
  }

  const updated = await pool.query(
    `UPDATE email_drafts
     SET status = $3,
         provider = $4,
         automation_status = 'sent',
         approved_by_user_id = COALESCE($5, approved_by_user_id),
         sent_at = NOW(),
         updated_at = NOW()
     WHERE id = $1 AND company_id = $2
     RETURNING id, subject, status, provider, automation_status AS "automationStatus", sent_at AS "sentAt"`,
    [draftId, companyId, `Sent via ${provider}`, provider, approvedByUserId]
  );

  await writeAuditLog({
    companyId,
    userId: approvedByUserId,
    actorName,
    actorRole,
    action: "EMAIL_SENT",
    target: draft.subject,
    detail: `Delivered via ${provider} to ${draft.recipients.length} recipient(s)`,
    ipAddress,
  });

  return { ...updated.rows[0], alreadySent: false, duplicatePrevented: false };
}
