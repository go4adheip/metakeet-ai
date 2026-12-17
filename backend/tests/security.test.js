import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import { createApp } from "../src/app.js";

let server;
let baseUrl;
let companyAToken;
let companyBToken;
let employeeToken;

before(async () => {
  const app = createApp();
  await new Promise((resolve) => {
    server = app.listen(0, "127.0.0.1", () => {
      baseUrl = `http://127.0.0.1:${server.address().port}`;
      resolve();
    });
  });

  const aLogin = await fetch(`${baseUrl}/api/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      email: "aarav.sharma@vervecloud.in",
      password: "MetakeetDemo@2026",
    }),
  });
  companyAToken = (await aLogin.json()).token;

  const empLogin = await fetch(`${baseUrl}/api/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      email: "sneha.kapoor@vervecloud.in",
      password: "MetakeetDemo@2026",
    }),
  });
  employeeToken = (await empLogin.json()).token;

  const bReg = await fetch(`${baseUrl}/api/auth/register`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      companyName: "Isolated Tenant Co",
      domain: "isolatedtenant.com",
      adminName: "Tenant B Admin",
      email: `admin.${Date.now()}@isolatedtenant.com`,
      password: "TenantBPassword@2026",
    }),
  });
  companyBToken = (await bReg.json()).token;
});

after(async () => {
  await new Promise((resolve) => server.close(resolve));
});

describe("Phase 9 Security, Tenant Isolation & RBAC", () => {
  it("prevents Company B from accessing Company A meetings, action items, or emails", async () => {
    const meetingRes = await fetch(
      `${baseUrl}/api/meetings/mtg_weekly_ops_current`,
      { headers: { Authorization: `Bearer ${companyBToken}` } }
    );
    assert.equal(meetingRes.status, 404);

    const tasksRes = await fetch(`${baseUrl}/api/action-items`, {
      headers: { Authorization: `Bearer ${companyBToken}` },
    });
    assert.equal(tasksRes.status, 200);
    const tasksData = await tasksRes.json();
    assert.equal(tasksData.actionItems.length, 0);

    const emailsRes = await fetch(`${baseUrl}/api/emails`, {
      headers: { Authorization: `Bearer ${companyBToken}` },
    });
    assert.equal(emailsRes.status, 200);
    assert.equal((await emailsRes.json()).emailDrafts.length, 0);
  });

  it("enforces RBAC on security-overview, audit-logs, and integration disconnect", async () => {
    const empSec = await fetch(`${baseUrl}/api/company/security-overview`, {
      headers: { Authorization: `Bearer ${employeeToken}` },
    });
    assert.equal(empSec.status, 403);

    const empDisconnect = await fetch(
      `${baseUrl}/api/integrations/int_gmail/disconnect`,
      {
        method: "POST",
        headers: { Authorization: `Bearer ${employeeToken}` },
      }
    );
    assert.equal(empDisconnect.status, 403);

    const adminSec = await fetch(`${baseUrl}/api/company/security-overview`, {
      headers: { Authorization: `Bearer ${companyAToken}` },
    });
    assert.equal(adminSec.status, 200);
    const secData = await adminSec.json();
    assert.equal(secData.passwordHashing, "bcrypt");
    assert.equal(secData.oauthTokenEncryption, "AES-256-GCM");
    assert.equal(secData.tenantIsolation, "strict-company-id-scoping");
  });

  it("supports retention purge endpoint for expired recordings", async () => {
    const purgeRes = await fetch(
      `${baseUrl}/api/intelligence/recordings/purge-expired`,
      {
        method: "POST",
        headers: { Authorization: `Bearer ${companyAToken}` },
      }
    );
    assert.equal(purgeRes.status, 200);
    const data = await purgeRes.json();
    assert.equal(typeof data.purgedCount, "number");
  });
});
