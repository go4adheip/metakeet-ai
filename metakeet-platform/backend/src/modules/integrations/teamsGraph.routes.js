import { Router } from "express";
import { env } from "../../config/env.js";
import { pool } from "../../db/pool.js";
import { authenticate } from "../../middleware/auth.js";
import { HttpError } from "../../middleware/errorHandler.js";
import { writeAuditLog } from "../../services/audit.js";
import {
  extractEmailDomain,
  isGenericMicrosoftTenant,
  normalizeDomain,
  PERSONAL_EMAIL_DOMAINS,
} from "./microsoftWorkspaceAuth.js";
import {
  fetchLatestTeamsTranscript,
  fetchTeamsCalendarMeetings,
  getValidTeamsToken,
  graphFetch,
  resolveOnlineMeetingId,
  upsertTeamsMeetingInDb,
} from "./teamsGraph.service.js";

const router = Router();
router.use(authenticate);

router.get("/status", async (req, res, next) => {
  try {
    const [intRes, compRes, syncCountRes] = await Promise.all([
      pool.query(
        `SELECT provider_key AS id, status,
                (token_encrypted IS NOT NULL) AS "hasToken",
                config_json AS config,
                updated_at AS "updatedAt"
         FROM integrations
         WHERE company_id = $1 AND provider_key IN ('int_teams', 'int_m365')
         ORDER BY CASE WHEN provider_key = 'int_teams' THEN 0 ELSE 1 END`,
        [req.companyId]
      ),
      pool.query(
        `SELECT domain, microsoft_tenant_id AS "microsoftTenantId" FROM companies WHERE id = $1 LIMIT 1`,
        [req.companyId]
      ),
      pool.query(
        `SELECT COUNT(*)::int AS count, MAX(updated_at) AS "lastSyncedAt"
         FROM meetings
         WHERE company_id = $1 AND capture_mode = 'microsoft_teams_graph'`,
        [req.companyId]
      ),
    ]);

    const teamsRow =
      intRes.rows.find((r) => r.status === "Connected" && r.hasToken) ||
      intRes.rows[0];
    const cfg = teamsRow?.config || {};
    const comp = compRes.rows[0] || {};
    const allowPersonal = env.allowPersonalMsAccounts;
    const effectiveTenantId =
      cfg.tenantId ||
      comp.microsoftTenantId ||
      env.azureTenantId ||
      (allowPersonal ? "common" : "");
    const dedicatedTenantConfigured =
      Boolean(effectiveTenantId) && !isGenericMicrosoftTenant(effectiveTenantId);
    const tenantConfigured = allowPersonal || dedicatedTenantConfigured;
    const clientConfigured = Boolean(cfg.clientId || env.azureClientId);
    const secretConfigured = Boolean(env.azureClientSecret);
    const workspaceDomain = normalizeDomain(comp.domain || "");
    const connectedAccountEmail = cfg.connectedAccountEmail || "";
    const emailDomain = extractEmailDomain(connectedAccountEmail);
    const connectedAccountType =
      cfg.connectedAccountType ||
      (connectedAccountEmail
        ? PERSONAL_EMAIL_DOMAINS.has(emailDomain)
          ? "personal"
          : "workspace"
        : null);
    const connected = Boolean(
      teamsRow?.status === "Connected" && teamsRow?.hasToken
    );

    const missingEnvVars = [];
    if (!tenantConfigured) missingEnvVars.push("AZURE_TENANT_ID");
    if (!clientConfigured) missingEnvVars.push("AZURE_CLIENT_ID");
    if (!secretConfigured) missingEnvVars.push("AZURE_CLIENT_SECRET");

    const effectiveStatus =
      missingEnvVars.length > 0
        ? "Configuration Required"
        : connected
        ? "Connected"
        : "OAuth Authorization Required";

    const teamsTranscriptsSupported =
      connected &&
      (connectedAccountType === "workspace" || dedicatedTenantConfigured);

    res.json({
      connected,
      status: effectiveStatus,
      oauthRequired: missingEnvVars.length === 0 && !connected,
      tenantConfigured,
      dedicatedTenantConfigured,
      clientConfigured,
      secretConfigured,
      missingEnvVars,
      workspaceDomain,
      connectedAccountEmail,
      connectedAccountType,
      teamsTranscriptsSupported,
      workspaceEmailOnly: !allowPersonal,
      allowPersonalAccounts: allowPersonal,
      redirectUri: cfg.redirectUri || env.microsoftRedirectUri,
      syncedMeetingsCount: syncCountRes.rows[0]?.count || 0,
      lastSyncedAt: syncCountRes.rows[0]?.lastSyncedAt || null,
      requiredPermissions: [
        "User.Read",
        "Calendars.Read",
        "OnlineMeetings.Read",
        "OnlineMeetingTranscript.Read.All",
      ],
    });
  } catch (err) {
    next(err);
  }
});

router.get("/meetings", async (req, res, next) => {
  try {
    const accessToken = await getValidTeamsToken(req.companyId);
    const meetings = await fetchTeamsCalendarMeetings(accessToken, {
      daysBack: Number(req.query.daysBack) || 14,
      daysAhead: Number(req.query.daysAhead) || 7,
      top: Number(req.query.top) || 25,
    });
    res.json({ meetings });
  } catch (err) {
    next(err);
  }
});

router.get("/meetings/:onlineMeetingId/transcripts", async (req, res, next) => {
  try {
    const accessToken = await getValidTeamsToken(req.companyId);
    const url = `https://graph.microsoft.com/v1.0/me/onlineMeetings/${encodeURIComponent(
      req.params.onlineMeetingId
    )}/transcripts`;

    const graphRes = await graphFetch(
      url,
      { headers: { Authorization: `Bearer ${accessToken}` } },
      15000,
      "Microsoft Graph transcripts"
    );

    if (!graphRes.ok) {
      const errText = await graphRes.text();
      throw new HttpError(
        502,
        `Microsoft Graph transcripts query failed (${graphRes.status}): ${errText}`
      );
    }

    const data = await graphRes.json();
    res.json({ transcripts: data.value || [] });
  } catch (err) {
    next(err);
  }
});

router.post("/sync", async (req, res, next) => {
  try {
    const {
      daysBack = 14,
      daysAhead = 7,
      includeTranscripts = true,
    } = req.body || {};

    const accessToken = await getValidTeamsToken(req.companyId);
    const meetings = await fetchTeamsCalendarMeetings(accessToken, {
      daysBack,
      daysAhead,
      top: 25,
    });

    const SYNC_CONCURRENCY = 4;
    const TRANSCRIPT_TIME_BUDGET_MS = 55000;
    const syncStartedAt = Date.now();

    let importedCount = 0;
    let updatedCount = 0;
    let transcriptsImported = 0;
    let transcriptsSkippedDueToBudget = 0;
    const syncedMeetings = [];

    for (let i = 0; i < meetings.length; i += SYNC_CONCURRENCY) {
      const batch = meetings.slice(i, i + SYNC_CONCURRENCY);
      const batchResults = await Promise.all(
        batch.map(async (m) => {
          let transcriptData = null;
          if (includeTranscripts && m.joinUrl) {
            if (Date.now() - syncStartedAt < TRANSCRIPT_TIME_BUDGET_MS) {
              const onlineMeetingId = await resolveOnlineMeetingId(
                accessToken,
                m.joinUrl
              );
              if (onlineMeetingId) {
                transcriptData = await fetchLatestTeamsTranscript(
                  accessToken,
                  onlineMeetingId
                );
              }
            } else {
              transcriptsSkippedDueToBudget += 1;
            }
          }

          return upsertTeamsMeetingInDb({
            companyId: req.companyId,
            userId: req.user.id,
            graphEventId: m.graphEventId,
            title: m.title,
            startTime: m.startTime,
            durationMinutes: m.durationMinutes,
            attendees: m.attendees,
            transcriptData,
          });
        })
      );

      for (const result of batchResults) {
        if (result.created) importedCount += 1;
        else updatedCount += 1;
        if (result.transcriptImported) transcriptsImported += 1;
        syncedMeetings.push({
          ...result.meeting,
          transcriptImported: result.transcriptImported,
        });
      }
    }

    await writeAuditLog({
      companyId: req.companyId,
      userId: req.user.id,
      actorName: req.user.name,
      actorRole: req.user.role,
      action: "TEAMS_CALENDAR_SYNCED",
      target: "Microsoft Teams (Graph API)",
      detail: `Fetched ${meetings.length} meeting(s): ${importedCount} created, ${updatedCount} updated, ${transcriptsImported} transcript(s) imported${
        transcriptsSkippedDueToBudget > 0
          ? `, ${transcriptsSkippedDueToBudget} transcript fetch(es) deferred`
          : ""
      }`,
      ipAddress: req.ip,
    });

    res.json({
      fetchedCount: meetings.length,
      importedCount,
      updatedCount,
      transcriptsImported,
      transcriptsSkippedDueToBudget,
      meetings: syncedMeetings,
    });
  } catch (err) {
    next(err);
  }
});

router.post("/meetings/import", async (req, res, next) => {
  try {
    const {
      graphEventId,
      title,
      startTime,
      durationMinutes = 30,
      joinUrl = "",
      attendees = [],
      includeTranscript = true,
    } = req.body || {};

    if (!title) {
      throw new HttpError(400, "Meeting title is required to import a Teams meeting.");
    }

    let transcriptData = null;
    if (includeTranscript && joinUrl) {
      try {
        const accessToken = await getValidTeamsToken(req.companyId);
        const onlineMeetingId = await resolveOnlineMeetingId(accessToken, joinUrl);
        if (onlineMeetingId) {
          transcriptData = await fetchLatestTeamsTranscript(accessToken, onlineMeetingId);
        }
      } catch {
        // Keep metadata import working if transcript fetch isn't accessible yet
      }
    }

    const result = await upsertTeamsMeetingInDb({
      companyId: req.companyId,
      userId: req.user.id,
      graphEventId,
      title,
      startTime,
      durationMinutes,
      attendees,
      transcriptData,
    });

    await writeAuditLog({
      companyId: req.companyId,
      userId: req.user.id,
      actorName: req.user.name,
      actorRole: req.user.role,
      action: "TEAMS_MEETING_IMPORTED",
      target: result.meeting.title,
      detail: `Graph Event ID: ${graphEventId || "manual"}${
        result.transcriptImported ? " (transcript imported)" : ""
      }`,
      ipAddress: req.ip,
    });

    res.status(201).json({
      meeting: result.meeting,
      created: result.created,
      transcriptImported: result.transcriptImported,
    });
  } catch (err) {
    next(err);
  }
});

export default router;
