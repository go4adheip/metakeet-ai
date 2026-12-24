import { env } from "../../config/env.js";
import { pool } from "../../db/pool.js";
import { HttpError } from "../../middleware/errorHandler.js";
import { decryptToken, encryptToken } from "../../services/tokenCrypto.js";
import { validateWorkspaceMicrosoftAccount } from "./microsoftWorkspaceAuth.js";

const GRAPH_DEFAULT_TIMEOUT_MS = 15000;

/**
 * Bounded fetch wrapper for Microsoft Graph and Microsoft OAuth endpoints so
 * stalled upstream requests fail cleanly with HTTP 504 instead of hanging.
 */
export async function graphFetch(
  url,
  options = {},
  timeoutMs = GRAPH_DEFAULT_TIMEOUT_MS,
  contextLabel = "Microsoft Graph"
) {
  try {
    return await fetch(url, {
      ...options,
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (err) {
    if (err?.name === "TimeoutError" || err?.name === "AbortError") {
      throw new HttpError(
        504,
        `${contextLabel} request timed out after ${Math.round(timeoutMs / 1000)}s. Please try again in a moment.`
      );
    }
    throw new HttpError(
      502,
      `${contextLabel} request failed: ${err?.message || "network error"}`
    );
  }
}

function formatVttTimestamp(rawTs = "") {
  const clean = String(rawTs).trim().split(".")[0];
  const parts = clean.split(":");
  if (parts.length === 3 && parts[0] === "00") {
    return `${parts[1]}:${parts[2]}`;
  }
  return clean || "00:00";
}

function stripVttTags(text = "") {
  return String(text)
    .replace(/<[^>]+>/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Parses a Microsoft Teams Graph WebVTT transcript into structured segments.
 * Handles `<v Speaker Name>Utterance</v>` speaker tags and multi-line cues.
 * @param {string} vttText
 */
export function parseVttToSegments(vttText = "") {
  const normalized = String(vttText).replace(/\r\n/g, "\n").replace(/\r/g, "\n");
  const blocks = normalized.split(/\n{2,}/);
  const segments = [];

  for (const block of blocks) {
    const lines = block
      .split("\n")
      .map((l) => l.trim())
      .filter(Boolean);
    if (lines.length === 0) continue;

    const arrowIdx = lines.findIndex((l) => l.includes("-->"));
    if (arrowIdx === -1) continue;

    const timeLine = lines[arrowIdx];
    const startTs = timeLine.split("-->")[0]?.trim() || "00:00:00.000";
    const payloadLines = lines.slice(arrowIdx + 1);
    if (payloadLines.length === 0) continue;

    const rawContent = payloadLines.join(" ").trim();
    const voiceMatch = rawContent.match(/^<v\s+([^>]+)>([\s\S]*?)(?:<\/v>)?$/i);
    const speaker = voiceMatch ? voiceMatch[1].trim() : "Participant";
    const text = stripVttTags(voiceMatch ? voiceMatch[2] : rawContent);
    if (!text) continue;

    segments.push({
      id: `vtt_${segments.length + 1}`,
      time: formatVttTimestamp(startTs),
      speaker,
      text,
      important: false,
    });
  }

  return segments;
}

/**
 * Returns a valid Microsoft Graph access token for the company, automatically
 * refreshing via OAuth 2.0 refresh_token when near expiry.
 * @param {string} companyId
 */
export async function getValidTeamsToken(companyId) {
  const [intRes, compRes] = await Promise.all([
    pool.query(
      `SELECT provider_key AS id, status, token_encrypted AS "tokenEncrypted", config_json AS config
       FROM integrations
       WHERE company_id = $1 AND provider_key IN ('int_teams', 'int_m365')
       ORDER BY CASE WHEN provider_key = 'int_teams' THEN 0 ELSE 1 END`,
      [companyId]
    ),
    pool.query(
      `SELECT domain, microsoft_tenant_id AS "microsoftTenantId" FROM companies WHERE id = $1 LIMIT 1`,
      [companyId]
    ),
  ]);

  const connectedRow = intRes.rows.find(
    (r) => r.status === "Connected" && r.tokenEncrypted
  );
  if (!connectedRow) {
    throw new HttpError(
      412,
      env.allowPersonalMsAccounts
        ? "Microsoft Teams is not connected yet. Set AZURE_CLIENT_ID and AZURE_CLIENT_SECRET in backend/.env (Personal Microsoft accounts supported) and click Connect OAuth under Integrations."
        : "Microsoft Teams (M365) is not connected. Configure Entra ID credentials and complete OAuth authorization with your workspace team email under Integrations first."
    );
  }

  const tokens = decryptToken(connectedRow.tokenEncrypted);
  if (!tokens?.access_token) {
    throw new HttpError(
      412,
      "Stored Microsoft Teams OAuth token is invalid or missing. Reconnect under Integrations."
    );
  }

  const cfg = connectedRow.config || {};
  const comp = compRes.rows[0] || {};
  const connectedEmail = tokens.connected_email || cfg.connectedAccountEmail || "";
  if (connectedEmail) {
    const check = validateWorkspaceMicrosoftAccount({
      accountEmail: connectedEmail,
      accountTenantId: tokens.tenant_id || "",
      workspaceDomain: comp.domain || "",
      configuredTenantId: cfg.tenantId || comp.microsoftTenantId || env.azureTenantId,
      allowPersonalAccounts: env.allowPersonalMsAccounts,
    });
    if (!check.valid) {
      throw new HttpError(403, check.reason);
    }
  }

  const expiresAt = Number(tokens.expires_at || 0);
  const needsRefresh = expiresAt > 0 && Date.now() >= expiresAt - 60_000;
  if (!needsRefresh || !tokens.refresh_token) {
    return tokens.access_token;
  }

  const isPersonalAccount =
    tokens.account_type === "personal" ||
    tokens.tenant_id === "9188040d-6c67-4c5b-b112-36a304b66dad";
  const tenantId = isPersonalAccount
    ? "common"
    : tokens.tenant_id ||
      cfg.tenantId ||
      comp.microsoftTenantId ||
      env.azureTenantId ||
      (env.allowPersonalMsAccounts ? "common" : "");
  const clientId = cfg.clientId || env.azureClientId;
  if (!tenantId || !clientId || !env.azureClientSecret) {
    return tokens.access_token;
  }

  const refreshRes = await graphFetch(
    `https://login.microsoftonline.com/${encodeURIComponent(tenantId)}/oauth2/v2.0/token`,
    {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        client_id: clientId,
        client_secret: env.azureClientSecret,
        refresh_token: tokens.refresh_token,
        scope:
          tokens.scope ||
          "openid profile offline_access User.Read Calendars.Read",
        grant_type: "refresh_token",
      }),
    },
    GRAPH_DEFAULT_TIMEOUT_MS,
    "Microsoft OAuth token refresh"
  );
  const refreshed = await refreshRes.json();
  if (!refreshRes.ok || !refreshed.access_token) {
    throw new HttpError(
      401,
      refreshed.error_description ||
        "Microsoft Teams OAuth token expired and refresh failed. Please reconnect under Integrations."
    );
  }

  const nextTokens = {
    ...tokens,
    ...refreshed,
    refresh_token: refreshed.refresh_token || tokens.refresh_token,
    expires_at: Date.now() + (Number(refreshed.expires_in) || 3600) * 1000,
  };

  await pool.query(
    `UPDATE integrations SET token_encrypted = $3, updated_at = NOW()
     WHERE company_id = $1 AND provider_key = $2`,
    [companyId, connectedRow.id, encryptToken(nextTokens)]
  );

  return nextTokens.access_token;
}

function computeDurationMinutes(startIso, endIso) {
  const startMs = Date.parse(startIso || "");
  const endMs = Date.parse(endIso || "");
  if (Number.isFinite(startMs) && Number.isFinite(endMs) && endMs > startMs) {
    return Math.max(1, Math.round((endMs - startMs) / 60_000));
  }
  return 30;
}

export async function fetchTeamsCalendarMeetings(
  accessToken,
  { daysBack = 14, daysAhead = 7, top = 25 } = {}
) {
  const now = Date.now();
  const startDateTime = new Date(now - daysBack * 86_400_000).toISOString();
  const endDateTime = new Date(now + daysAhead * 86_400_000).toISOString();
  const params = new URLSearchParams({
    startDateTime,
    endDateTime,
    $top: String(Math.min(Math.max(Number(top) || 25, 1), 50)),
    $select: "id,subject,start,end,isOnlineMeeting,onlineMeeting,attendees",
    $orderby: "start/dateTime desc",
  });

  const graphRes = await graphFetch(
    `https://graph.microsoft.com/v1.0/me/calendarView?${params.toString()}`,
    {
      headers: {
        Authorization: `Bearer ${accessToken}`,
        Prefer: 'outlook.timezone="UTC"',
      },
    },
    GRAPH_DEFAULT_TIMEOUT_MS,
    "Microsoft Graph calendar"
  );

  if (!graphRes.ok) {
    const errText = await graphRes.text();
    throw new HttpError(
      502,
      `Microsoft Graph calendar query failed (${graphRes.status}): ${errText}`
    );
  }

  const data = await graphRes.json();
  return (data.value || [])
    .filter((ev) => ev.isOnlineMeeting || ev.onlineMeeting?.joinUrl)
    .map((ev) => {
      const startTime = ev.start?.dateTime
        ? ev.start.dateTime.endsWith("Z")
          ? ev.start.dateTime
          : `${ev.start.dateTime}Z`
        : null;
      const endTime = ev.end?.dateTime
        ? ev.end.dateTime.endsWith("Z")
          ? ev.end.dateTime
          : `${ev.end.dateTime}Z`
        : null;
      return {
        graphEventId: ev.id,
        title: ev.subject || "Microsoft Teams Meeting",
        startTime,
        endTime,
        durationMinutes: computeDurationMinutes(startTime, endTime),
        joinUrl: ev.onlineMeeting?.joinUrl || "",
        attendees: (ev.attendees || []).map((a) => ({
          displayName: a.emailAddress?.name || a.emailAddress?.address || "Participant",
          email: a.emailAddress?.address || "",
        })),
      };
    });
}

export async function resolveOnlineMeetingId(accessToken, joinUrl) {
  if (!joinUrl) return null;
  const escaped = joinUrl.replace(/'/g, "''");
  const filter = encodeURIComponent(`JoinWebUrl eq '${escaped}'`);
  let res;
  try {
    res = await graphFetch(
      `https://graph.microsoft.com/v1.0/me/onlineMeetings?$filter=${filter}`,
      { headers: { Authorization: `Bearer ${accessToken}` } },
      10000,
      "Microsoft Graph online meeting lookup"
    );
  } catch {
    return null;
  }
  if (!res.ok) return null;
  const data = await res.json();
  return data?.value?.[0]?.id || null;
}

export async function fetchLatestTeamsTranscript(accessToken, onlineMeetingId) {
  if (!onlineMeetingId) return null;
  let listRes;
  try {
    listRes = await graphFetch(
      `https://graph.microsoft.com/v1.0/me/onlineMeetings/${encodeURIComponent(
        onlineMeetingId
      )}/transcripts`,
      { headers: { Authorization: `Bearer ${accessToken}` } },
      10000,
      "Microsoft Graph transcripts"
    );
  } catch (err) {
    return { accessible: false, status: err?.status || 504, segments: [] };
  }
  if (!listRes.ok) {
    return { accessible: false, status: listRes.status, segments: [] };
  }

  const listData = await listRes.json();
  const transcripts = (listData.value || []).sort((a, b) =>
    String(b.createdDateTime || "").localeCompare(String(a.createdDateTime || ""))
  );
  if (!transcripts[0]?.id) {
    return { accessible: true, segments: [] };
  }

  let vttRes;
  try {
    vttRes = await graphFetch(
      `https://graph.microsoft.com/v1.0/me/onlineMeetings/${encodeURIComponent(
        onlineMeetingId
      )}/transcripts/${encodeURIComponent(transcripts[0].id)}/content?$format=text/vtt`,
      { headers: { Authorization: `Bearer ${accessToken}` } },
      12000,
      "Microsoft Graph transcript content"
    );
  } catch (err) {
    return { accessible: false, status: err?.status || 504, segments: [] };
  }
  if (!vttRes.ok) {
    return { accessible: false, status: vttRes.status, segments: [] };
  }

  const vttText = await vttRes.text();
  const segments = parseVttToSegments(vttText);
  return {
    accessible: true,
    transcriptId: transcripts[0].id,
    createdDateTime: transcripts[0].createdDateTime,
    segments,
    fullText: segments.map((s) => `[${s.time}] ${s.speaker}: ${s.text}`).join("\n"),
  };
}

export async function upsertTeamsMeetingInDb({
  companyId,
  userId,
  graphEventId,
  title,
  startTime,
  durationMinutes = 30,
  attendees = [],
  transcriptData = null,
}) {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");

    let meetingRow = null;
    if (graphEventId) {
      const existing = await client.query(
        `SELECT id FROM meetings WHERE company_id = $1 AND teams_meeting_id = $2 LIMIT 1`,
        [companyId, graphEventId]
      );
      if (existing.rows[0]) {
        const upd = await client.query(
          `UPDATE meetings
           SET title = $3, meeting_date = $4, duration_minutes = $5, updated_at = NOW()
           WHERE id = $1 AND company_id = $2
           RETURNING id, title, meeting_date AS date, duration_minutes AS "durationMinutes",
                     status, capture_mode AS "captureMode", teams_meeting_id AS "teamsMeetingId"`,
          [
            existing.rows[0].id,
            companyId,
            title,
            startTime || new Date().toISOString(),
            Number(durationMinutes) || 30,
          ]
        );
        meetingRow = upd.rows[0];
      }
    }

    const isNew = !meetingRow;
    if (!meetingRow) {
      const ins = await client.query(
        `INSERT INTO meetings (company_id, created_by_user_id, title, meeting_date, duration_minutes, status, capture_mode, teams_meeting_id)
         VALUES ($1,$2,$3,$4,$5,'Completed','microsoft_teams_graph',$6)
         RETURNING id, title, meeting_date AS date, duration_minutes AS "durationMinutes",
                   status, capture_mode AS "captureMode", teams_meeting_id AS "teamsMeetingId"`,
        [
          companyId,
          userId,
          title,
          startTime || new Date().toISOString(),
          Number(durationMinutes) || 30,
          graphEventId || "",
        ]
      );
      meetingRow = ins.rows[0];
    }

    if (isNew && attendees.length > 0) {
      for (const att of attendees) {
        await client.query(
          `INSERT INTO meeting_participants (company_id, meeting_id, display_name, email, consent_confirmed)
           VALUES ($1,$2,$3,$4,true)`,
          [companyId, meetingRow.id, att.displayName || "Participant", att.email || ""]
        );
      }
    }

    let transcriptImported = false;
    if (transcriptData?.segments?.length > 0) {
      await client.query(
        `INSERT INTO transcripts (company_id, meeting_id, language, provider, segments_json, full_text)
         VALUES ($1,$2,'en-US','microsoft-teams-graph',$3,$4)
         ON CONFLICT (meeting_id) DO UPDATE
         SET provider = 'microsoft-teams-graph', segments_json = $3, full_text = $4, updated_at = NOW()`,
        [
          companyId,
          meetingRow.id,
          JSON.stringify(transcriptData.segments),
          transcriptData.fullText,
        ]
      );
      transcriptImported = true;
    }

    await client.query("COMMIT");
    return { meeting: meetingRow, created: isNew, transcriptImported };
  } catch (err) {
    await client.query("ROLLBACK");
    throw err;
  } finally {
    client.release();
  }
}
