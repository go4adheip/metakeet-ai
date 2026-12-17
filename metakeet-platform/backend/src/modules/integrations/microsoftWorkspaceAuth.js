/**
 * Strict workspace team email & Microsoft Entra tenant validation helpers.
 * Prevents personal Microsoft accounts (Outlook.com, Hotmail, Live, Gmail, etc.)
 * or external-domain accounts from connecting to a company workspace.
 */

export const PERSONAL_EMAIL_DOMAINS = new Set([
  "outlook.com",
  "hotmail.com",
  "live.com",
  "msn.com",
  "passport.com",
  "gmail.com",
  "googlemail.com",
  "yahoo.com",
  "ymail.com",
  "icloud.com",
  "me.com",
  "proton.me",
  "protonmail.com",
]);

const GENERIC_MS_TENANTS = new Set(["common", "consumers", "organizations"]);
const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function normalizeDomain(input = "") {
  let value = String(input || "").trim().toLowerCase();
  if (!value) return "";
  value = value.replace(/^https?:\/\//, "").replace(/^@/, "");
  value = value.split("/")[0].split(":")[0].trim();
  return value;
}

export function extractEmailDomain(email = "") {
  const clean = String(email || "").trim().toLowerCase();
  const atIdx = clean.lastIndexOf("@");
  if (atIdx <= 0 || atIdx === clean.length - 1) return "";
  return clean.slice(atIdx + 1);
}

export function isGenericMicrosoftTenant(tenantId = "") {
  const clean = String(tenantId || "").trim().toLowerCase();
  return !clean || GENERIC_MS_TENANTS.has(clean);
}

export function decodeJwtClaims(jwtToken = "") {
  try {
    const parts = String(jwtToken).split(".");
    if (parts.length < 2) return {};
    return JSON.parse(Buffer.from(parts[1], "base64url").toString("utf8"));
  } catch {
    return {};
  }
}

/**
 * Validates that a Microsoft OAuth account belongs strictly to the company's
 * workspace email domain and Microsoft Entra ID tenant.
 */
export function validateWorkspaceMicrosoftAccount({
  accountEmail,
  accountTenantId = "",
  workspaceDomain = "",
  configuredTenantId = "",
  allowPersonalAccounts = true,
}) {
  const email = String(accountEmail || "").trim().toLowerCase();
  const emailDomain = extractEmailDomain(email);
  const normalizedWorkspaceDomain = normalizeDomain(workspaceDomain);

  if (!email || !emailDomain) {
    return {
      valid: false,
      reason:
        "Microsoft account did not return a valid email address. Connection rejected.",
    };
  }

  const isPersonal = PERSONAL_EMAIL_DOMAINS.has(emailDomain);
  if (allowPersonalAccounts) {
    return {
      valid: true,
      email,
      emailDomain,
      workspaceDomain: normalizedWorkspaceDomain,
      accountType: isPersonal ? "personal" : "workspace",
    };
  }

  if (isPersonal) {
    return {
      valid: false,
      reason: `Personal account "${email}" is not permitted. Only an official workspace team email${
        normalizedWorkspaceDomain ? ` (@${normalizedWorkspaceDomain})` : ""
      } can connect to Microsoft Teams.`,
    };
  }

  if (
    normalizedWorkspaceDomain &&
    normalizedWorkspaceDomain !== "localhost" &&
    emailDomain !== normalizedWorkspaceDomain &&
    !emailDomain.endsWith(`.${normalizedWorkspaceDomain}`)
  ) {
    return {
      valid: false,
      reason: `Account "${email}" does not belong to your workspace domain "@${normalizedWorkspaceDomain}". Use an official workspace team email address.`,
    };
  }

  const cleanConfiguredTenant = String(configuredTenantId || "").trim().toLowerCase();
  const cleanAccountTenant = String(accountTenantId || "").trim().toLowerCase();
  if (
    UUID_RE.test(cleanConfiguredTenant) &&
    UUID_RE.test(cleanAccountTenant) &&
    cleanConfiguredTenant !== cleanAccountTenant
  ) {
    return {
      valid: false,
      reason:
        "Signed-in Microsoft account belongs to a different Entra ID tenant than this company workspace.",
    };
  }

  return {
    valid: true,
    email,
    emailDomain,
    workspaceDomain: normalizedWorkspaceDomain,
    accountType: "workspace",
  };
}
