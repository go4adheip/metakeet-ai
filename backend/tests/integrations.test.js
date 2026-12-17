import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import { createApp } from "../src/app.js";
import {
  decryptTokenPayload,
  encryptTokenPayload,
  getOAuthReadiness,
} from "../src/modules/integrations/oauth.service.js";
import { env } from "../src/config/env.js";

let server;
let baseUrl;
let adminToken;

before(async () => {
  const app = createApp();
  await new Promise((resolve) => {
    server = app.listen(0, "127.0.0.1", () => {
      const addr = server.address();
      baseUrl = `http://127.0.0.1:${addr.port}`;
      resolve();
    });
  });

  const loginRes = await fetch(`${baseUrl}/api/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      email: "aarav.sharma@vervecloud.in",
      password: "MetakeetDemo@2026",
    }),
  });
  adminToken = (await loginRes.json()).token;
});

after(async () => {
  await new Promise((resolve) => server.close(resolve));
});

describe("Phase 7 OAuth & Email Integration Security", () => {
  it("encrypts and decrypts OAuth tokens using AES-256-GCM", () => {
    const sample = { access_token: "secret-access", refresh_token: "secret-refresh" };
    const encrypted = encryptTokenPayload(sample);
    assert.ok(!encrypted.includes("secret-access"));
    const decrypted = decryptTokenPayload(encrypted);
    assert.deepEqual(decrypted, sample);
  });

  it("reports unconfigured OAuth honestly when env credentials are missing", async () => {
    const res = await fetch(`${baseUrl}/api/integrations/oauth/int_gmail/authorize-url`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(res.status, 200);
    const data = await res.json();
    assert.equal(data.configured, false);
    assert.ok(data.missingEnvVars.includes("GOOGLE_CLIENT_ID"));
    assert.equal(data.authorizeUrl, null);
  });

  it("builds valid Microsoft and Google OAuth 2.0 authorize URLs when credentials exist", () => {
    const prevAzureSecret = env.azureClientSecret;
    const prevGoogleSecret = env.googleClientSecret;
    env.azureClientSecret = "test-azure-secret";
    env.googleClientSecret = "test-google-secret";

    try {
      const ms = getOAuthReadiness("int_outlook", {
        clientId: "ms-client-123",
        tenantId: "tenant-abc",
        companyId: "comp_vervecloud",
      });
      assert.equal(ms.configured, true);
      assert.ok(ms.authorizeUrl.startsWith("https://login.microsoftonline.com/tenant-abc/"));
      assert.ok(ms.authorizeUrl.includes("Mail.Send"));

      const google = getOAuthReadiness("int_gmail", {
        clientId: "google-client-456",
        companyId: "comp_vervecloud",
      });
      assert.equal(google.configured, true);
      assert.ok(google.authorizeUrl.startsWith("https://accounts.google.com/o/oauth2/v2/auth"));
      assert.ok(google.authorizeUrl.includes("gmail.send"));
    } finally {
      env.azureClientSecret = prevAzureSecret;
      env.googleClientSecret = prevGoogleSecret;
    }
  });

  it("allows Company Admin to disconnect an integration cleanly", async () => {
    const res = await fetch(`${baseUrl}/api/integrations/int_gmail/disconnect`, {
      method: "POST",
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(res.status, 200);
    const data = await res.json();
    assert.equal(data.integration.status, "Not Connected");
  });
});
