import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import { createApp } from "../src/app.js";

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
  const loginData = await loginRes.json();
  adminToken = loginData.token;
});

after(async () => {
  await new Promise((resolve) => server.close(resolve));
});

describe("METAKEET AI Independent Modular APIs", () => {
  it("Universal Voice-to-Text reports status and transcribes with transparent fallback flag", async () => {
    const statusRes = await fetch(`${baseUrl}/api/voice-to-text/status`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(statusRes.status, 200);
    const statusData = await statusRes.json();
    assert.equal(statusData.module, "universal-voice-to-text");

    const sttRes = await fetch(`${baseUrl}/api/voice-to-text/transcribe`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify({ language: "en-IN", durationSeconds: 8, demoMode: true }),
    });
    assert.equal(sttRes.status, 200);
    const sttData = await sttRes.json();
    assert.equal(sttData.isSimulatedFallback, true);
    assert.ok(sttData.text.length > 10);
  });

  it("Meeting Intelligence stores uploaded recording metadata (requires consent) and analyzes multimodal context", async () => {
    const form = new FormData();
    form.append("media", new Blob(["fake-webm-bytes"], { type: "audio/webm" }), "demo.webm");
    form.append("consentGiven", "true");
    form.append("recordingType", "audio_only");

    const uploadRes = await fetch(`${baseUrl}/api/intelligence/recordings/upload`, {
      method: "POST",
      headers: { Authorization: `Bearer ${adminToken}` },
      body: form,
    });
    assert.equal(uploadRes.status, 201);
    const uploadData = await uploadRes.json();
    assert.equal(uploadData.recording.recordingType, "audio_only");

    // Verify download endpoint streams stored bytes
    const dlRes = await fetch(
      `${baseUrl}/api/intelligence/recordings/${uploadData.recording.id}/download`,
      { headers: { Authorization: `Bearer ${adminToken}` } }
    );
    assert.equal(dlRes.status, 200);
    const dlText = await dlRes.text();
    assert.equal(dlText, "fake-webm-bytes");

    // Clean up test upload
    const delRes = await fetch(
      `${baseUrl}/api/intelligence/recordings/${uploadData.recording.id}`,
      {
        method: "DELETE",
        headers: { Authorization: `Bearer ${adminToken}` },
      }
    );
    assert.equal(delRes.status, 200);

    // Screen-share OCR requires consent and provides labeled fallback
    const ocrRes = await fetch(`${baseUrl}/api/intelligence/screen-frame`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify({
        timestampLabel: "10:03 AM",
        consentGiven: true,
        demoMode: true,
      }),
    });
    assert.equal(ocrRes.status, 200);
    const ocrData = await ocrRes.json();
    assert.equal(ocrData.isSimulatedFallback, true);
    assert.ok(ocrData.observations.length >= 1);

    const analyzeRes = await fetch(`${baseUrl}/api/intelligence/analyze`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify({
        title: "Weekly Business Operations Review",
        segments: [
          {
            time: "10:03 AM",
            speaker: "Rahul Verma",
            text: "We need to complete the client dashboard by Friday.",
          },
        ],
        visualObservations: ["Shared sprint board displayed 72% completion."],
      }),
    });
    assert.equal(analyzeRes.status, 200);
    const analyzeData = await analyzeRes.json();
    assert.equal(analyzeData.summary.combinedFindings.length, 1);
  });

  it("AI Writing composes independent email and executive brief drafts", async () => {
    const res = await fetch(`${baseUrl}/api/ai-writing/compose`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify({
        mode: "executive_brief",
        meetingTitle: "Weekly Business Operations Review",
        keyPoints: ["Dashboard at 72% completion"],
        actionItems: [{ task: "Finish widgets", owner: "Rahul Verma", deadline: "Friday" }],
      }),
    });
    assert.equal(res.status, 200);
    const data = await res.json();
    assert.ok(data.subject.includes("Executive Brief"));
    assert.ok(data.content.includes("Rahul Verma"));
  });

  it("Meeting Memory compares existing meeting records and supports search", async () => {
    const res = await fetch(
      `${baseUrl}/api/meeting-memory/compare?currentId=mtg_weekly_ops_current&baselineId=mtg_weekly_ops_prev`,
      { headers: { Authorization: `Bearer ${adminToken}` } }
    );
    assert.equal(res.status, 200);
    const data = await res.json();
    assert.equal(
      data.continuity.currentMeeting.title,
      "Weekly Business Operations Review"
    );
    assert.ok(data.continuity.repeatedDiscussions.length >= 1);

    const searchRes = await fetch(
      `${baseUrl}/api/meeting-memory/search?q=Friday`,
      { headers: { Authorization: `Bearer ${adminToken}` } }
    );
    assert.equal(searchRes.status, 200);
    const searchData = await searchRes.json();
    assert.ok(searchData.count >= 1);
  });

  it("Persists updated AI summary on existing meeting records", async () => {
    const putRes = await fetch(
      `${baseUrl}/api/meetings/mtg_weekly_ops_current/summary`,
      {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({
          overview: "Updated overview via Phase 5 summary test.",
          objective: "Verify summary persistence",
        }),
      }
    );
    assert.equal(putRes.status, 200);
    const putData = await putRes.json();
    assert.equal(
      putData.summary.overview,
      "Updated overview via Phase 5 summary test."
    );
  });

  it("Commitment Tracking summarizes existing action items accurately", async () => {
    const res = await fetch(`${baseUrl}/api/commitments/summary`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(res.status, 200);
    const data = await res.json();
    assert.ok(data.totals.total >= 3);
    assert.ok(data.byEmployee.length >= 2);
  });
});
