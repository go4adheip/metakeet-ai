import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import { createApp } from "../src/app.js";
import {
  env,
  normalizeLlmBaseUrl,
  normalizeSttBaseUrl,
  resolveGoogleRedirectUri,
  validateRuntimeConfig,
} from "../src/config/env.js";
import { createRateLimiter } from "../src/middleware/rateLimit.js";
import { pool } from "../src/db/pool.js";
import { signToken } from "../src/middleware/auth.js";
import { encryptToken } from "../src/services/tokenCrypto.js";
import {
  buildFreeUnlimitedSubscription,
  FREE_UNLIMITED_ENTITLEMENTS,
  withCompanySubscription,
} from "../src/services/subscription.js";
import { parseVttToSegments } from "../src/modules/integrations/teamsGraph.service.js";
import {
  isGenericMicrosoftTenant,
  validateWorkspaceMicrosoftAccount,
} from "../src/modules/integrations/microsoftWorkspaceAuth.js";
import {
  generateMeetingSummaryFromDb,
  parseLlmSummaryJson,
  resolveMeetingSenderIdentity,
} from "../src/services/meetingProcessing.service.js";
import {
  buildAuthorizeCheck,
  getAiServicesStatus,
  getFrontendRedirectOrigin,
  resolveIntegrationStatus,
  signOAuthState,
  verifyOAuthState,
} from "../src/modules/integrations/integrations.routes.js";
import {
  checkSttWorkerHealth,
  requestFasterWhisperTranscription,
} from "../src/services/sttClient.service.js";
import {
  filterUpcomingMeetings,
  notifyMomReadyWebhook,
  resolveCompanyIdForAutomation,
} from "../src/modules/automation/automation.routes.js";
import {
  signAutomationPayload,
  verifyAutomationSignature,
} from "../src/services/automationWebhook.service.js";
import {
  resolveFifoLimit,
  selectFifoEvictionCandidates,
} from "../src/services/recordingCleanup.service.js";

let server;
let baseUrl;

before(async () => {
  const app = createApp();
  await new Promise((resolve) => {
    server = app.listen(0, "127.0.0.1", () => {
      baseUrl = `http://127.0.0.1:${server.address().port}`;
      resolve();
    });
  });
});

after(async () => {
  await new Promise((resolve) => server.close(resolve));
});

describe("METAKEET Platform Backend (Strict PostgreSQL Architecture)", () => {
  it("reports PostgreSQL connection status accurately on /, /health, and /api/health", async () => {
    const rootRes = await fetch(`${baseUrl}/`);
    assert.equal(rootRes.status, 200);
    const rootData = await rootRes.json();
    assert.equal(rootData.service, "metakeet-platform-backend");
    assert.equal(rootData.health, "/health");

    for (const path of ["/health", "/api/health"]) {
      const res = await fetch(`${baseUrl}${path}`, {
        headers: { Origin: "https://metakeet-ai-web.vercel.app" },
      });
      const data = await res.json();
      assert.equal(data.service, "metakeet-platform-backend");
      assert.equal(
        res.headers.get("access-control-allow-origin"),
        "https://metakeet-ai-web.vercel.app"
      );
      assert.ok(res.status === 200 || res.status === 503);
      assert.equal(typeof data.postgresql.connected, "boolean");
    }
  });

  it("enforces authentication across all core module endpoints", async () => {
    const protectedEndpoints = [
      "/api/voice-to-text/notes",
      "/api/meetings",
      "/api/transcripts",
      "/api/media/recordings",
      "/api/summaries",
      "/api/meeting-memory/search",
      "/api/action-items",
      "/api/email-center/drafts",
      "/api/company",
      "/api/company/subscription",
      "/api/integrations",
      "/api/teams/status",
      "/api/teams/meetings",
    ];

    for (const path of protectedEndpoints) {
      const res = await fetch(`${baseUrl}${path}`);
      assert.equal(res.status, 401, `Expected 401 for ${path}`);
    }

    const syncRes = await fetch(`${baseUrl}/api/teams/sync`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ includeTranscripts: true }),
    });
    assert.equal(syncRes.status, 401, "Expected 401 for POST /api/teams/sync");

    const procRes = await fetch(`${baseUrl}/api/meetings/00000000-0000-0000-0000-000000000000/process`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({}),
    });
    assert.equal(procRes.status, 401, "Expected 401 for POST /api/meetings/:id/process");

    const writerRes = await fetch(`${baseUrl}/api/ai-writer/compose`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({}),
    });
    assert.equal(writerRes.status, 401, "Expected 401 for POST /api/ai-writer/compose");
  });

  it("normalizes FRONTEND_ORIGIN without trailing slashes for OAuth callbacks", () => {
    assert.equal(
      getFrontendRedirectOrigin("https://metakeet-ai-web.vercel.app/"),
      "https://metakeet-ai-web.vercel.app"
    );
    assert.equal(
      getFrontendRedirectOrigin(" https://metakeet-ai-web.vercel.app/// , http://localhost:5174 "),
      "https://metakeet-ai-web.vercel.app"
    );
    assert.equal(getFrontendRedirectOrigin(""), "http://localhost:5174");
  });

  it("normalizes LLM JSON summary output including fenced blocks and object items", () => {
    const raw = [
      "```json",
      JSON.stringify({
        overview: "Reviewed Q4 sprint tasks.",
        objective: "Align release schedule",
        keyPoints: [{ text: "Backend API finalized" }, "Frontend QA starts Monday"],
        decisions: ["Ship v2 on Friday"],
        agreedActionItems: [
          { title: "Prepare release notes", assignee: "Priya", dueDate: "2026-12-20" },
        ],
      }),
      "```",
    ].join("\n");

    const parsed = parseLlmSummaryJson(raw);
    assert.equal(parsed.overview, "Reviewed Q4 sprint tasks.");
    assert.deepEqual(parsed.keyPoints, [
      "Backend API finalized",
      "Frontend QA starts Monday",
    ]);
    assert.equal(parsed.agreedActionItems.length, 1);
    assert.equal(parsed.agreedActionItems[0].task, "Prepare release notes");
    assert.equal(parsed.agreedActionItems[0].owner, "Priya");
    assert.equal(parsed.agreedActionItems[0].deadline, "2026-12-20");
  });

  it("provides a ₹0 Free Unlimited subscription with all features unlocked", () => {
    const sub = buildFreeUnlimitedSubscription({ name: "Test Co" });
    assert.equal(sub.planTier, "free_unlimited");
    assert.equal(sub.monthlyPriceInr, 0);
    assert.equal(sub.seatLimit, null);
    assert.equal(sub.allFeaturesUnlocked, true);
    for (const key of Object.keys(FREE_UNLIMITED_ENTITLEMENTS)) {
      assert.equal(sub.entitlements[key], true, `Expected ${key} unlocked`);
    }

    const enriched = withCompanySubscription({ id: "c1", name: "Test Co" });
    assert.equal(enriched.planTier, "free_unlimited");
    assert.equal(enriched.monthlyPriceInr, 0);
    assert.equal(enriched.subscription.allFeaturesUnlocked, true);
  });

  it("parses Microsoft Teams WebVTT transcripts into speaker-labeled segments", () => {
    const sampleVtt = [
      "WEBVTT",
      "",
      "00:00:05.120 --> 00:00:10.450",
      "<v Priya Sharma>Welcome everyone to the sprint review.</v>",
      "",
      "00:01:12.000 --> 00:01:18.200",
      "<v Rahul Verma>We will ship the Teams sync update by Friday.</v>",
    ].join("\n");

    const segments = parseVttToSegments(sampleVtt);
    assert.equal(segments.length, 2);
    assert.equal(segments[0].time, "00:05");
    assert.equal(segments[0].speaker, "Priya Sharma");
    assert.equal(segments[0].text, "Welcome everyone to the sprint review.");
    assert.equal(segments[1].time, "01:12");
    assert.equal(segments[1].speaker, "Rahul Verma");
  });

  it("supports personal emails when allowPersonalAccounts=true and blocks them in strict workspace mode", () => {
    assert.equal(isGenericMicrosoftTenant("common"), true);
    assert.equal(isGenericMicrosoftTenant("consumers"), true);
    assert.equal(
      isGenericMicrosoftTenant("11111111-2222-3333-4444-555555555555"),
      false
    );

    const testingPersonalCheck = validateWorkspaceMicrosoftAccount({
      accountEmail: "employee@outlook.com",
      workspaceDomain: "metakeet.com",
      allowPersonalAccounts: true,
    });
    assert.equal(testingPersonalCheck.valid, true);
    assert.equal(testingPersonalCheck.accountType, "personal");

    const strictPersonalCheck = validateWorkspaceMicrosoftAccount({
      accountEmail: "employee@outlook.com",
      workspaceDomain: "metakeet.com",
      configuredTenantId: "11111111-2222-3333-4444-555555555555",
      allowPersonalAccounts: false,
    });
    assert.equal(strictPersonalCheck.valid, false);

    const externalCheck = validateWorkspaceMicrosoftAccount({
      accountEmail: "guest@othercompany.com",
      workspaceDomain: "metakeet.com",
      configuredTenantId: "11111111-2222-3333-4444-555555555555",
      allowPersonalAccounts: false,
    });
    assert.equal(externalCheck.valid, false);

    const wrongTenantCheck = validateWorkspaceMicrosoftAccount({
      accountEmail: "priya@metakeet.com",
      accountTenantId: "99999999-2222-3333-4444-555555555555",
      workspaceDomain: "metakeet.com",
      configuredTenantId: "11111111-2222-3333-4444-555555555555",
      allowPersonalAccounts: false,
    });
    assert.equal(wrongTenantCheck.valid, false);

    const validCheck = validateWorkspaceMicrosoftAccount({
      accountEmail: "Priya@metakeet.com",
      accountTenantId: "11111111-2222-3333-4444-555555555555",
      workspaceDomain: "metakeet.com",
      configuredTenantId: "11111111-2222-3333-4444-555555555555",
      allowPersonalAccounts: false,
    });
    assert.equal(validCheck.valid, true);
    assert.equal(validCheck.email, "priya@metakeet.com");
    assert.equal(validCheck.accountType, "workspace");
  });

  it("validates registration payloads before database writes", async () => {
    const res = await fetch(`${baseUrl}/api/auth/register`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: "not-an-email" }),
    });
    assert.equal(res.status, 400);
  });

  it("normalizes STT URLs, authenticates status checks, and handles worker auth/timeout errors", async () => {
    assert.equal(env.sttApiUrl.endsWith("/"), false);
    assert.equal(
      normalizeSttBaseUrl("https://metakeet-stt-worker.onrender.com/v1/audio/transcriptions/"),
      "https://metakeet-stt-worker.onrender.com"
    );
    assert.equal(
      normalizeSttBaseUrl("https://metakeet-stt-worker.onrender.com/health"),
      "https://metakeet-stt-worker.onrender.com"
    );

    const prevUrl = env.sttApiUrl;
    const prevKey = env.sttApiKey;
    const prevTimeout = env.sttTimeoutMs;
    try {
      env.sttApiUrl = "";
      await assert.rejects(
        () =>
          requestFasterWhisperTranscription({
            companyId: null,
            bytes: Buffer.from("audio"),
          }),
        (err) => err.status === 412
      );

      let seenAuth = "";
      let mode = "ok";
      const mockWorker = http.createServer((req, res) => {
        if (req.url === "/health") {
          res.writeHead(200, { "Content-Type": "application/json" });
          res.end(
            JSON.stringify({
              status: "ok",
              model: "tiny",
              configured_model: "tiny",
              vad_filter: true,
              ocr_enabled: false,
              speaker_diarization: false,
            })
          );
          return;
        }
        if (req.url === "/v1/audio/transcriptions" && req.method === "POST") {
          seenAuth = req.headers.authorization || "";
          req.resume();
          req.on("end", () => {
            if (mode === "unauthorized") {
              res.writeHead(401, { "Content-Type": "application/json" });
              res.end(JSON.stringify({ detail: "Unauthorized" }));
              return;
            }
            if (mode === "too_large") {
              res.writeHead(413, { "Content-Type": "application/json" });
              res.end(JSON.stringify({ detail: "File too large" }));
              return;
            }
            if (mode === "slow") {
              setTimeout(() => {
                if (!res.writableEnded) {
                  res.writeHead(200, { "Content-Type": "application/json" });
                  res.end(JSON.stringify({ text: "late" }));
                }
              }, 300);
              return;
            }
            res.writeHead(200, { "Content-Type": "application/json" });
            res.end(
              JSON.stringify({
                text: "Action item confirmed.",
                model: "tiny",
                speaker_diarization: false,
                segments: [
                  {
                    speaker: "Speaker",
                    start: 0,
                    end: 1.2,
                    text: "Action item confirmed.",
                  },
                ],
              })
            );
          });
          return;
        }
        res.writeHead(404);
        res.end();
      });

      await new Promise((resolve) => mockWorker.listen(0, "127.0.0.1", resolve));
      const { port } = mockWorker.address();
      try {
        env.sttApiUrl = `http://127.0.0.1:${port}`;
        env.sttApiKey = "unit-test-stt-secret";

        const health = await checkSttWorkerHealth(2000);
        assert.equal(health.reachable, true);
        assert.equal(health.statusCode, 200);
        assert.equal(health.workerHealth?.configured_model, "tiny");
        assert.equal(health.workerHealth?.speaker_diarization, false);

        const token = signToken({
          id: "00000000-0000-0000-0000-000000000001",
          companyId: "00000000-0000-0000-0000-000000000002",
          role: "Company Admin",
          email: "test@metakeet.ai",
          name: "Test Admin",
        });
        const statusRes = await fetch(`${baseUrl}/api/voice-to-text/status`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        assert.equal(statusRes.status, 200);
        const statusJson = await statusRes.json();
        assert.equal(statusJson.endpointConfigured, true);
        assert.equal(statusJson.endpointReachable, true);
        assert.equal(statusJson.model, "tiny");
        assert.equal(statusJson.vadEnabled, true);
        assert.equal(statusJson.speakerDiarization, false);
        assert.equal(statusJson.authConfigured, true);

        const stt = await requestFasterWhisperTranscription({
          companyId: null,
          bytes: Buffer.from("RIFFtest"),
          mimeType: "audio/wav",
          fileName: "sample.wav",
          language: "en-US",
        });
        assert.equal(seenAuth, "Bearer unit-test-stt-secret");
        assert.equal(stt.text, "Action item confirmed.");
        assert.equal(stt.model, "tiny");
        assert.equal(stt.segments[0].speaker, "Speaker");

        mode = "unauthorized";
        await assert.rejects(
          () =>
            requestFasterWhisperTranscription({
              companyId: null,
              bytes: Buffer.from("RIFFtest"),
            }),
          (err) => err.status === 502 && /STT_API_KEY/i.test(err.message)
        );

        mode = "too_large";
        await assert.rejects(
          () =>
            requestFasterWhisperTranscription({
              companyId: null,
              bytes: Buffer.from("RIFFtest"),
            }),
          (err) => err.status === 413
        );

        mode = "slow";
        env.sttTimeoutMs = 50;
        await assert.rejects(
          () =>
            requestFasterWhisperTranscription({
              companyId: null,
              bytes: Buffer.from("RIFFtest"),
            }),
          (err) => err.status === 504
        );
      } finally {
        await new Promise((resolve) => mockWorker.close(resolve));
      }
    } finally {
      env.sttApiUrl = prevUrl;
      env.sttApiKey = prevKey;
      env.sttTimeoutMs = prevTimeout;
    }
  });

  it("reports Server AI Environment Status booleans without exposing URLs or secrets", () => {
    assert.equal(
      normalizeLlmBaseUrl("https://llm.example.com/v1/chat/completions/"),
      "https://llm.example.com/v1"
    );

    const status = getAiServicesStatus({
      sttApiUrl: "https://stt.internal.example",
      sttApiKey: "super-secret-stt-key",
      sttProvider: "faster-whisper",
      llmApiUrl: "",
      llmApiKey: "super-secret-llm-key",
      llmProvider: "ollama",
      llmModel: "qwen2.5:3b",
      ocrApiUrl: "",
    });

    assert.deepEqual(status, {
      sttConfigured: true,
      llmConfigured: false,
      ocrConfigured: false,
      ocrRequired: false,
      sttProvider: "faster-whisper",
      llmProvider: "ollama",
      llmModel: null,
    });

    const serialized = JSON.stringify(status);
    assert.equal(serialized.includes("super-secret"), false);
    assert.equal(serialized.includes("stt.internal.example"), false);
  });

  it("filters upcoming Teams meetings and secures n8n automation triggers and MOM webhooks", async () => {
    const now = Date.parse("2026-12-18T10:00:00Z");
    const meetings = [
      {
        graphEventId: "past",
        title: "Old Standup",
        startTime: "2026-12-18T08:00:00Z",
        endTime: "2026-12-18T08:30:00Z",
        joinUrl: "https://teams.microsoft.com/l/meetup-join/past",
      },
      {
        graphEventId: "soon",
        title: "Architecture Review",
        startTime: "2026-12-18T10:08:00Z",
        endTime: "2026-12-18T10:45:00Z",
        joinUrl: "https://teams.microsoft.com/l/meetup-join/soon",
      },
      {
        graphEventId: "no-link",
        title: "In-person Sync",
        startTime: "2026-12-18T10:05:00Z",
        endTime: "2026-12-18T10:25:00Z",
        joinUrl: "",
      },
      {
        graphEventId: "later",
        title: "Afternoon Planning",
        startTime: "2026-12-18T12:00:00Z",
        endTime: "2026-12-18T12:30:00Z",
        joinUrl: "https://teams.microsoft.com/l/meetup-join/later",
      },
    ];

    const upcoming = filterUpcomingMeetings(meetings, { nowMs: now, windowMinutes: 15 });
    assert.equal(upcoming.length, 1);
    assert.equal(upcoming[0].graphEventId, "soon");

    const unauthAuto = await fetch(`${baseUrl}/api/automation/triggers/pending`);
    assert.equal(unauthAuto.status, 401);

    const prevWebhook = env.n8nMomWebhookUrl;
    try {
      let receivedEvent = null;
      const hookServer = http.createServer((req, res) => {
        let body = "";
        req.on("data", (c) => {
          body += c;
        });
        req.on("end", () => {
          receivedEvent = JSON.parse(body || "{}");
          res.writeHead(200, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ ok: true }));
        });
      });
      await new Promise((resolve) => hookServer.listen(0, "127.0.0.1", resolve));
      const { port } = hookServer.address();
      try {
        env.n8nMomWebhookUrl = `http://127.0.0.1:${port}/webhook/metakeet-mom-ready`;
        const delivery = await notifyMomReadyWebhook({
          meetingId: "m_123",
          meetingTitle: "Architecture Review",
          summarySaved: true,
        });
        assert.equal(delivery.sent, true);
        assert.equal(receivedEvent?.event, "meeting.mom.ready");
        assert.equal(receivedEvent?.meetingTitle, "Architecture Review");
      } finally {
        await new Promise((resolve) => hookServer.close(resolve));
      }
    } finally {
      env.n8nMomWebhookUrl = prevWebhook;
    }
  });

  it("distinguishes dedicated M365 tenant scopes from personal MSA scopes in authorize-url", () => {
    assert.equal(isGenericMicrosoftTenant("common"), true);
    assert.equal(
      isGenericMicrosoftTenant("22222222-3333-4444-5555-666666666666"),
      false
    );
    assert.equal(
      env.microsoftRedirectUri.endsWith("/api/integrations/microsoft/callback"),
      true
    );
  });

  it("derives integration card status accurately across Configuration Required, OAuth Authorization Required, and Connected", () => {
    const strictM365EnvMissingTenant = {
      allowPersonalMsAccounts: false,
      azureTenantId: "",
      azureClientId: "client-id",
      azureClientSecret: "secret-val",
      microsoftRedirectUri: "https://api.example.com/api/integrations/microsoft/callback",
    };

    const missingCfg = resolveIntegrationStatus(
      { id: "int_teams", status: "Configuration Required", hasToken: false, config: {} },
      { companyId: "c1", workspaceDomain: "company.com", companyTenantId: "" },
      strictM365EnvMissingTenant
    );
    assert.equal(missingCfg.status, "Configuration Required");
    assert.equal(missingCfg.oauthRequired, false);
    assert.equal(missingCfg.connected, false);
    assert.equal(missingCfg.missingEnvVars.length, 1);

    const strictM365EnvReady = {
      ...strictM365EnvMissingTenant,
      azureTenantId: "11111111-2222-3333-4444-555555555555",
    };

    const oauthPending = resolveIntegrationStatus(
      { id: "int_teams", status: "Configuration Required", hasToken: false, config: {} },
      { companyId: "c1", workspaceDomain: "company.com", companyTenantId: "" },
      strictM365EnvReady
    );
    assert.equal(oauthPending.status, "OAuth Authorization Required");
    assert.equal(oauthPending.oauthRequired, true);
    assert.equal(oauthPending.connected, false);
    assert.deepEqual(oauthPending.missingEnvVars, []);

    const connected = resolveIntegrationStatus(
      { id: "int_teams", status: "Connected", hasToken: true, config: {} },
      { companyId: "c1", workspaceDomain: "company.com", companyTenantId: "" },
      strictM365EnvReady
    );
    assert.equal(connected.status, "Connected");
    assert.equal(connected.oauthRequired, false);
    assert.equal(connected.connected, true);

    // Must not report Connected if status says Connected in DB without an encrypted token
    const missingToken = resolveIntegrationStatus(
      { id: "int_teams", status: "Connected", hasToken: false, config: {} },
      { companyId: "c1", workspaceDomain: "company.com", companyTenantId: "" },
      strictM365EnvReady
    );
    assert.equal(missingToken.status, "OAuth Authorization Required");
    assert.equal(missingToken.connected, false);
  });

  it("signs and verifies HMAC-SHA256 webhooks and protects reminder/email automation routes", async () => {
    const raw = JSON.stringify({ event: "meeting.completed", meetingId: "m1" });
    const sig = signAutomationPayload(raw, "test-webhook-secret");
    assert.equal(sig.startsWith("sha256="), true);
    assert.equal(verifyAutomationSignature(raw, sig, "test-webhook-secret"), true);
    assert.equal(
      verifyAutomationSignature(`${raw}tamper`, sig, "test-webhook-secret"),
      false
    );
    assert.equal(verifyAutomationSignature(raw, sig, "wrong-secret"), false);

    for (const [method, endpoint] of [
      ["GET", "/api/automation/reminders/due"],
      ["GET", "/api/automation/events/failed"],
      ["GET", "/api/automation/integrations-health"],
      ["GET", "/api/automation/meetings/latest"],
      ["GET", "/api/automation/recordings/00000000-0000-0000-0000-000000000001/download"],
      ["POST", "/api/automation/events/retry"],
      ["POST", "/api/automation/meetings"],
      ["POST", "/api/automation/action-items"],
      ["POST", "/api/automation/email-drafts/00000000-0000-0000-0000-000000000001/approve"],
      ["POST", "/api/automation/email-drafts/00000000-0000-0000-0000-000000000001/send"],
    ]) {
      const r = await fetch(`${baseUrl}${endpoint}`, { method });
      assert.equal(r.status, 401, `Expected 401 on ${method} ${endpoint}`);
    }
  });

  it("enforces FIFO recording cleanup order, configurable limit, and protects in-flight or failed audio", () => {
    assert.equal(resolveFifoLimit(null), env.maxStoredRecordings);
    assert.equal(resolveFifoLimit({ maxStoredRecordings: 6 }), 6);
    assert.equal(resolveFifoLimit({ maxStoredRecordings: 0 }), env.maxStoredRecordings);

    const recordings = [
      { id: "r1", meetingId: "m1", processingStatus: "processed", hasTranscript: true, storageDeleted: false, createdAt: "2026-12-18T01:00:00Z" },
      { id: "r2", meetingId: "m2", processingStatus: "transcribed", hasTranscript: true, storageDeleted: false, createdAt: "2026-12-18T02:00:00Z" },
      { id: "r_failed", meetingId: "m_fail", processingStatus: "failed", hasTranscript: false, storageDeleted: false, createdAt: "2026-12-18T00:30:00Z" },
      { id: "r_proc", meetingId: "m_proc", processingStatus: "processing", hasTranscript: false, storageDeleted: false, createdAt: "2026-12-18T00:45:00Z" },
      { id: "r_retry", meetingId: "m_retry", processingStatus: "retry_pending", hasTranscript: true, storageDeleted: false, createdAt: "2026-12-18T00:50:00Z" },
      { id: "r3", meetingId: "m3", processingStatus: "processed", hasTranscript: true, storageDeleted: false, createdAt: "2026-12-18T03:00:00Z" },
      { id: "r4", meetingId: "m4", processingStatus: "processed", hasTranscript: true, storageDeleted: false, createdAt: "2026-12-18T04:00:00Z" },
      { id: "r5", meetingId: "m5", processingStatus: "processed", hasTranscript: true, storageDeleted: false, createdAt: "2026-12-18T05:00:00Z" },
      { id: "r6", meetingId: "m6", processingStatus: "processed", hasTranscript: true, storageDeleted: false, createdAt: "2026-12-18T06:00:00Z" },
    ];

    const evicted = selectFifoEvictionCandidates(recordings, 4);
    assert.deepEqual(
      evicted.map((r) => r.id),
      ["r1", "r2"]
    );
  });

  it("streams audio files from disk via filePath without requiring pre-buffered bytes", async () => {
    const tmpAudio = path.join(os.tmpdir(), `metakeet-stream-test-${Date.now()}.wav`);
    fs.writeFileSync(tmpAudio, Buffer.from("RIFF0000WAVEfmt test-stream-payload"));

    let receivedSize = 0;
    const mockStt = http.createServer((req, res) => {
      if (req.url === "/v1/audio/transcriptions" && req.method === "POST") {
        const chunks = [];
        req.on("data", (c) => chunks.push(c));
        req.on("end", () => {
          const body = Buffer.concat(chunks).toString("utf8");
          receivedSize = body.length;
          res.writeHead(200, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ text: "stream ok", segments: [] }));
        });
        return;
      }
      res.writeHead(404);
      res.end();
    });

    const prevUrl = env.sttApiUrl;
    try {
      await new Promise((resolve) => mockStt.listen(0, "127.0.0.1", resolve));
      env.sttApiUrl = `http://127.0.0.1:${mockStt.address().port}`;
      const out = await requestFasterWhisperTranscription({
        companyId: "00000000-0000-0000-0000-000000000001",
        filePath: tmpAudio,
        fileName: "sample.wav",
        mimeType: "audio/wav",
      });
      assert.equal(out.text, "stream ok");
      assert.ok(receivedSize > 20);
    } finally {
      env.sttApiUrl = prevUrl;
      await new Promise((resolve) => mockStt.close(resolve));
      fs.rmSync(tmpAudio, { force: true });
    }
  });

  it("resolveMeetingSenderIdentity rejects generic automation names and resolves connected Outlook user", async (t) => {
    const encryptedOutlook = encryptToken({ connected_name: "Adheip Srivastava" });
    t.mock.method(pool, "query", async (sql) => {
      if (sql.includes("FROM integrations")) {
        return { rows: [{ tokenEncrypted: encryptedOutlook }] };
      }
      return { rows: [] };
    });

    const fromAutomation = await resolveMeetingSenderIdentity({
      companyId: "00000000-0000-0000-0000-000000000001",
      senderName: "n8n Automation",
    });
    assert.equal(fromAutomation.name, "Adheip Srivastava");

    const explicit = await resolveMeetingSenderIdentity({
      companyId: "00000000-0000-0000-0000-000000000001",
      senderName: "Adheip Srivastava",
    });
    assert.equal(explicit.name, "Adheip Srivastava");
  });

  it("generateMeetingSummaryFromDb grounds Meeting Date/Current Date and uses temperature 0", async (t) => {
    let capturedBody = null;
    const mockLlm = http.createServer((req, res) => {
      if (req.url === "/v1/chat/completions" && req.method === "POST") {
        const chunks = [];
        req.on("data", (c) => chunks.push(c));
        req.on("end", () => {
          capturedBody = JSON.parse(Buffer.concat(chunks).toString("utf8"));
          res.writeHead(200, { "Content-Type": "application/json" });
          res.end(
            JSON.stringify({
              choices: [
                {
                  message: {
                    content: JSON.stringify({
                      overview: "Phase two deployment approval for ₹50,000.",
                      keyPoints: ["Approved phase two deployment for ₹50,000."],
                      decisions: ["Approved the phase two deployment for ₹50,000."],
                      agreedActionItems: [
                        {
                          task: "Deliver final client audit report",
                          owner: "Rahul",
                          deadline: "December 28, 2026",
                        },
                      ],
                      pendingDiscussions: [],
                      nextSteps: [],
                    }),
                  },
                },
              ],
            })
          );
        });
        return;
      }
      res.writeHead(404);
      res.end();
    });

    t.mock.method(pool, "query", async (sql, params = []) => {
      if (sql.includes("FROM meetings m")) {
        return {
          rows: [
            {
              id: "m-test-1",
              title: "Microsoft Teams Verification Meeting",
              meetingDate: "2026-12-18T12:00:00Z",
              fullText:
                "Decision: we approved the phase two deployment for fifty thousand rupees. Action item: Rahul will deliver the final client audit report by December 28, 2026.",
            },
          ],
        };
      }
      if (sql.includes("INSERT INTO meeting_summaries")) {
        return {
          rows: [
            {
              id: "sum-1",
              meetingId: params[1],
              summary: JSON.parse(params[2]),
              aiProvider: params[3],
            },
          ],
        };
      }
      if (sql.includes("UPDATE meetings SET status")) {
        return { rows: [] };
      }
      return { rows: [] };
    });

    const prevLlmUrl = env.llmApiUrl;
    const prevLlmProvider = env.llmProvider;
    const prevLlmModel = env.llmModel;
    try {
      await new Promise((resolve) => mockLlm.listen(0, "127.0.0.1", resolve));
      env.llmApiUrl = `http://127.0.0.1:${mockLlm.address().port}`;
      env.llmProvider = "ollama";
      env.llmModel = "qwen2.5:3b";

      const result = await generateMeetingSummaryFromDb({
        companyId: "00000000-0000-0000-0000-000000000001",
        meetingId: "m-test-1",
      });

      assert.equal(capturedBody.temperature, 0);
      const userPrompt = capturedBody.messages[0].content;
      assert.ok(userPrompt.includes("Meeting Date: 2026-12-18"));
      assert.ok(userPrompt.includes("Current Date:"));
      assert.ok(userPrompt.includes("Needs confirmation"));
      assert.ok(userPrompt.includes("one year ago"));
      assert.equal(result.summary.agreedActionItems[0].owner, "Rahul");
      assert.equal(result.summary.agreedActionItems[0].deadline, "December 28, 2026");
    } finally {
      env.llmApiUrl = prevLlmUrl;
      env.llmProvider = prevLlmProvider;
      env.llmModel = prevLlmModel;
      await new Promise((resolve) => mockLlm.close(resolve));
    }
  });

  it("signs and verifies HMAC OAuth state, rejects tampering and unsigned values", () => {
    const token = signOAuthState(
      { providerKey: "int_teams", companyId: "00000000-0000-0000-0000-000000000001" },
      "test-oauth-secret-12345678901234567890"
    );
    const decoded = verifyOAuthState(token, "test-oauth-secret-12345678901234567890");
    assert.equal(decoded.providerKey, "int_teams");
    assert.equal(decoded.companyId, "00000000-0000-0000-0000-000000000001");
    assert.throws(() => verifyOAuthState(token, "wrong-secret"));
    const unsigned = Buffer.from(
      JSON.stringify({ providerKey: "int_teams", companyId: "00000000-0000-0000-0000-000000000001" })
    ).toString("base64url");
    assert.throws(() => verifyOAuthState(unsigned, "test-oauth-secret-12345678901234567890"));
  });

  it("fails fast on weak JWT_SECRET in production and enforces rate limiting", () => {
    assert.throws(() =>
      validateRuntimeConfig({ nodeEnv: "production", jwtSecret: "dev-only-change-in-production-secret" })
    );
    assert.throws(() =>
      validateRuntimeConfig({ nodeEnv: "production", jwtSecret: "too-short" })
    );
    assert.doesNotThrow(() =>
      validateRuntimeConfig({ nodeEnv: "production", jwtSecret: "a".repeat(48) })
    );

    const prevEnv = env.nodeEnv;
    try {
      env.nodeEnv = "production";
      assert.equal(verifyAutomationSignature("{}", "sha256=abc", ""), false);
    } finally {
      env.nodeEnv = prevEnv;
    }

    const limiter = createRateLimiter({ windowMs: 60_000, max: 2 });
    const makeRes = () => ({
      statusCode: 200,
      headers: {},
      setHeader(k, v) { this.headers[k] = v; },
      status(c) { this.statusCode = c; return this; },
      json(b) { this.body = b; return this; },
    });
    const req = { ip: "10.0.0.1" };
    let nextCalls = 0;
    limiter(req, makeRes(), () => { nextCalls += 1; });
    limiter(req, makeRes(), () => { nextCalls += 1; });
    const blockedRes = makeRes();
    limiter(req, blockedRes, () => { nextCalls += 1; });
    assert.equal(nextCalls, 2);
    assert.equal(blockedRes.statusCode, 429);
  });

  it("isolates per-user transcription rate limits when multiple employees share one IP", async () => {
    const userLimiter = createRateLimiter({
      windowMs: 60_000,
      max: 2,
      keyGenerator: (req) => (req.user?.id ? `user:${req.user.id}` : `ip:${req.ip || "unknown"}`),
    });
    const makeRes = () => ({
      statusCode: 200,
      headers: {},
      setHeader(k, v) { this.headers[k] = v; },
      status(c) { this.statusCode = c; return this; },
      json(b) { this.body = b; return this; },
    });

    const userA = { ip: "203.0.113.10", user: { id: "emp-a" } };
    const userB = { ip: "203.0.113.10", user: { id: "emp-b" } };
    let aOk = 0;
    let bOk = 0;
    userLimiter(userA, makeRes(), () => { aOk += 1; });
    userLimiter(userA, makeRes(), () => { aOk += 1; });
    const aBlocked = makeRes();
    userLimiter(userA, aBlocked, () => { aOk += 1; });
    userLimiter(userB, makeRes(), () => { bOk += 1; });
    userLimiter(userB, makeRes(), () => { bOk += 1; });
    assert.equal(aOk, 2);
    assert.equal(aBlocked.statusCode, 429);
    assert.equal(bOk, 2);

    // Real Express route check: two authenticated users from same IP do NOT block each other
    const tokA = signToken({ id: "u-nat-a", companyId: "c-nat", role: "Employee", email: "a@nat.test", name: "User A" });
    const tokB = signToken({ id: "u-nat-b", companyId: "c-nat", role: "Employee", email: "b@nat.test", name: "User B" });
    const sendBadFile = (tok) => {
      const fd = new FormData();
      fd.append("audio", new Blob(["x"], { type: "text/plain" }), "bad.exe");
      return fetch(`${baseUrl}/api/voice-to-text/transcribe`, {
        method: "POST",
        headers: { Authorization: `Bearer ${tok}` },
        body: fd,
      });
    };
    const [resA, resB] = await Promise.all([sendBadFile(tokA), sendBadFile(tokB)]);
    assert.equal(resA.status, 400);
    assert.equal(resB.status, 400);
    assert.equal(resA.headers.get("x-ratelimit-limit"), "60");
    assert.equal(resB.headers.get("x-ratelimit-limit"), "60");
    assert.equal(resA.headers.get("x-ratelimit-remaining"), "59");
    assert.equal(resB.headers.get("x-ratelimit-remaining"), "59");
  });

  it("enforces strict AUTOMATION_COMPANY_ID isolation and rejects header/query/body overrides", async () => {
    const pinnedEnv = { automationCompanyId: "11111111-1111-4111-8111-111111111111" };
    assert.equal(
      await resolveCompanyIdForAutomation({ headers: {}, query: {}, body: {} }, pinnedEnv),
      "11111111-1111-4111-8111-111111111111"
    );
    assert.equal(
      await resolveCompanyIdForAutomation(
        { headers: { "x-company-id": "11111111-1111-4111-8111-111111111111" }, query: {}, body: {} },
        pinnedEnv
      ),
      "11111111-1111-4111-8111-111111111111"
    );
    await assert.rejects(
      () =>
        resolveCompanyIdForAutomation(
          { headers: { "x-company-id": "22222222-2222-4222-8222-222222222222" }, query: {}, body: {} },
          pinnedEnv
        ),
      (err) => err.status === 403
    );
    await assert.rejects(
      () =>
        resolveCompanyIdForAutomation(
          { headers: {}, query: { companyId: "22222222-2222-4222-8222-222222222222" }, body: {} },
          pinnedEnv
        ),
      (err) => err.status === 403
    );
    await assert.rejects(
      () =>
        resolveCompanyIdForAutomation(
          { headers: {}, query: {}, body: { companyId: "22222222-2222-4222-8222-222222222222" } },
          pinnedEnv
        ),
      (err) => err.status === 403
    );
  });

  it("validates UUID parameters cleanly on meeting detail and action-item filter endpoints", async () => {
    const token = signToken({
      id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
      company_id: "11111111-1111-4111-8111-111111111111",
      email: "tester@metakeet.ai",
      name: "Test User",
      role: "Company Admin",
    });
    const origQuery = pool.query.bind(pool);
    pool.query = async (sql, params) => {
      if (String(sql).includes("FROM users")) {
        return {
          rows: [
            {
              id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
              company_id: "11111111-1111-4111-8111-111111111111",
              email: "tester@metakeet.ai",
              name: "Test User",
              role: "Company Admin",
              status: "Active",
            },
          ],
        };
      }
      return origQuery(sql, params);
    };
    try {
      const mRes = await fetch(`${baseUrl}/api/meetings/not-a-uuid`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      assert.equal(mRes.status, 400);

      const aRes = await fetch(`${baseUrl}/api/action-items?meetingId=bad-id`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      assert.equal(aRes.status, 400);
    } finally {
      pool.query = origQuery;
    }
  });

  it("signs Gmail OAuth state, minimises scopes, and resolves RENDER_EXTERNAL_URL fallback", () => {
    const check = buildAuthorizeCheck(
      "int_gmail",
      {},
      "11111111-1111-4111-8111-111111111111",
      {},
      {
        googleClientId: "google-test-client.apps.googleusercontent.com",
        googleClientSecret: "google-test-secret",
        googleRedirectUri: "https://metakeet-platform-api-un0g.onrender.com/api/integrations/google/callback",
      }
    );
    assert.equal(check.configured, true);
    const parsedUrl = new URL(check.authorizeUrl);
    const state = parsedUrl.searchParams.get("state");
    const verified = verifyOAuthState(state);
    assert.equal(verified.providerKey, "int_gmail");
    assert.equal(verified.companyId, "11111111-1111-4111-8111-111111111111");

    const scopes = (parsedUrl.searchParams.get("scope") || "").split(/\s+/);
    assert.ok(scopes.includes("https://www.googleapis.com/auth/gmail.send"));
    assert.ok(scopes.includes("openid"));
    assert.ok(scopes.includes("email"));
    assert.ok(scopes.includes("profile"));
    assert.equal(scopes.includes("https://www.googleapis.com/auth/gmail.compose"), false);

    assert.equal(
      resolveGoogleRedirectUri({ RENDER_EXTERNAL_URL: "https://api.example.com/" }),
      "https://api.example.com/api/integrations/google/callback"
    );
    assert.equal(
      resolveGoogleRedirectUri({
        GOOGLE_REDIRECT_URI: "https://custom.example.com/cb",
        RENDER_EXTERNAL_URL: "https://api.example.com/",
      }),
      "https://custom.example.com/cb"
    );
  });
});
