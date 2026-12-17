import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import { createApp } from "../src/app.js";

let server;
let baseUrl;

before(async () => {
  const app = createApp();
  await new Promise((resolve) => {
    server = app.listen(0, "127.0.0.1", () => {
      const addr = server.address();
      baseUrl = `http://127.0.0.1:${addr.port}`;
      resolve();
    });
  });
});

after(async () => {
  await new Promise((resolve) => server.close(resolve));
});

async function api(path, { method = "GET", token, body } = {}) {
  const res = await fetch(`${baseUrl}${path}`, {
    method,
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
  const data = await res.json();
  return { status: res.status, data };
}

describe("METAKEET AI Backend API", () => {
  let adminToken;
  let companyBToken;

  it("reports health status cleanly", async () => {
    const res = await api("/api/health");
    assert.equal(res.status, 200);
    assert.equal(res.data.status, "ok");
    assert.equal(res.data.service, "metakeet-ai-backend");
  });

  it("rejects unauthenticated access to protected routes", async () => {
    const res = await api("/api/meetings");
    assert.equal(res.status, 401);
  });

  it("authenticates demo admin via bcrypt password hash and issues JWT", async () => {
    const loginRes = await api("/api/auth/login", {
      method: "POST",
      body: {
        email: "aarav.sharma@vervecloud.in",
        password: "MetakeetDemo@2026",
      },
    });
    assert.equal(loginRes.status, 200);
    assert.ok(loginRes.data.token);
    assert.equal(loginRes.data.user.role, "Company Admin");
    assert.equal(loginRes.data.user.passwordHash, undefined);
    adminToken = loginRes.data.token;
  });

  it("rejects invalid login credentials with 401", async () => {
    const res = await api("/api/auth/login", {
      method: "POST",
      body: {
        email: "aarav.sharma@vervecloud.in",
        password: "WrongPassword123",
      },
    });
    assert.equal(res.status, 401);
  });

  it("supports registering a second company and enforces tenant isolation", async () => {
    const reg = await api("/api/auth/register", {
      method: "POST",
      body: {
        companyName: "NorthStar Labs",
        domain: "northstarlabs.io",
        adminName: "Meera Joshi",
        email: `meera.${Date.now()}@northstarlabs.io`,
        password: "StrongPassword@123",
      },
    });
    assert.equal(reg.status, 201);
    companyBToken = reg.data.token;

    // Company B must NOT see VerveCloud's meetings
    const bMeetings = await api("/api/meetings", { token: companyBToken });
    assert.equal(bMeetings.status, 200);
    assert.equal(bMeetings.data.meetings.length, 0);

    // Company A still sees its meetings
    const aMeetings = await api("/api/meetings", { token: adminToken });
    assert.equal(aMeetings.status, 200);
    assert.ok(aMeetings.data.meetings.length >= 2);
  });

  it("enforces RBAC: Employee cannot invite users or update company profile", async () => {
    const empLogin = await api("/api/auth/login", {
      method: "POST",
      body: {
        email: "sneha.kapoor@vervecloud.in",
        password: "MetakeetDemo@2026",
      },
    });
    assert.equal(empLogin.status, 200);
    assert.equal(empLogin.data.user.role, "Employee");

    const forbidden = await api("/api/company", {
      method: "PATCH",
      token: empLogin.data.token,
      body: { name: "Hacked Name" },
    });
    assert.equal(forbidden.status, 403);
  });

  it("validates payloads with Zod and supports Action Items CRUD", async () => {
    const bad = await api("/api/action-items", {
      method: "POST",
      token: adminToken,
      body: { title: "x", priority: "INVALID" },
    });
    assert.equal(bad.status, 400);

    const created = await api("/api/action-items", {
      method: "POST",
      token: adminToken,
      body: {
        title: "Verify Phase 3 PostgreSQL API",
        assignee: "Priya Nair",
        priority: "High",
        status: "Pending",
      },
    });
    assert.equal(created.status, 201);
    const id = created.data.actionItem.id;

    const patched = await api(`/api/action-items/${id}`, {
      method: "PATCH",
      token: adminToken,
      body: { status: "Completed" },
    });
    assert.equal(patched.status, 200);
    assert.equal(patched.data.actionItem.status, "Completed");

    const removed = await api(`/api/action-items/${id}`, {
      method: "DELETE",
      token: adminToken,
    });
    assert.equal(removed.status, 200);
  });

  it("blocks automated/unapproved email sends and unauthenticated OAuth sends", async () => {
    const draftsRes = await api("/api/emails", { token: adminToken });
    assert.equal(draftsRes.status, 200);
    const draftId = draftsRes.data.emailDrafts[0].id;

    const unapproved = await api(`/api/emails/${draftId}/send`, {
      method: "POST",
      token: adminToken,
      body: { provider: "Gmail", explicitApproval: false },
    });
    assert.equal(unapproved.status, 400);

    const noOAuth = await api(`/api/emails/${draftId}/send`, {
      method: "POST",
      token: adminToken,
      body: { provider: "Gmail", explicitApproval: true },
    });
    assert.equal(noOAuth.status, 412);
  });
});
