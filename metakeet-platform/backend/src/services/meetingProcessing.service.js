import fs from "node:fs";
import { z } from "zod";
import { env } from "../config/env.js";
import { pool } from "../db/pool.js";
import { HttpError } from "../middleware/errorHandler.js";
import { writeAuditLog } from "./audit.js";
import { requestFasterWhisperTranscription } from "./sttClient.service.js";
import { dispatchMeetingCompletedEvent } from "./automationWebhook.service.js";
import { scheduleFifoCleanup } from "./recordingCleanup.service.js";
import { decryptToken } from "./tokenCrypto.js";

export const summarySchema = z.object({
  overview: z.string().default(""),
  objective: z.string().default(""),
  keyPoints: z.array(z.string()).default([]),
  decisions: z.array(z.string()).default([]),
  operationalControls: z.array(z.string()).default([]),
  businessDevelopment: z.array(z.string()).default([]),
  issuesAndChallenges: z.array(z.string()).default([]),
  agreedActionItems: z
    .array(
      z.object({
        task: z.string(),
        owner: z.string().default("Not specified"),
        deadline: z.string().default("Needs confirmation"),
      })
    )
    .default([]),
  pendingDiscussions: z.array(z.string()).default([]),
  nextSteps: z.array(z.string()).default([]),
  visualObservations: z.array(z.string()).default([]),
});

function toStringArray(value) {
  if (!Array.isArray(value)) {
    if (typeof value === "string" && value.trim()) return [value.trim()];
    return [];
  }
  return value
    .map((item) => {
      if (typeof item === "string") return item.trim();
      if (item && typeof item === "object") {
        return String(item.text || item.point || item.title || item.description || "").trim();
      }
      return String(item || "").trim();
    })
    .filter(Boolean);
}

export function parseLlmSummaryJson(rawText = "") {
  let clean = String(rawText || "").trim();
  clean = clean.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/i, "").trim();
  const firstBrace = clean.indexOf("{");
  const lastBrace = clean.lastIndexOf("}");
  if (firstBrace !== -1 && lastBrace > firstBrace) {
    clean = clean.slice(firstBrace, lastBrace + 1);
  }
  const obj = JSON.parse(clean);

  const normalized = {
    overview: String(obj.overview || "").trim(),
    objective: String(obj.objective || "").trim(),
    keyPoints: toStringArray(obj.keyPoints),
    decisions: toStringArray(obj.decisions),
    operationalControls: toStringArray(obj.operationalControls),
    businessDevelopment: toStringArray(obj.businessDevelopment),
    issuesAndChallenges: toStringArray(obj.issuesAndChallenges),
    agreedActionItems: Array.isArray(obj.agreedActionItems)
      ? obj.agreedActionItems
          .map((item) => {
            if (typeof item === "string") {
              return { task: item.trim(), owner: "Not specified", deadline: "Needs confirmation" };
            }
            if (item && typeof item === "object") {
              return {
                task: String(item.task || item.title || item.description || "").trim(),
                owner: String(item.owner || item.assignee || "Not specified").trim() || "Not specified",
                deadline: String(item.deadline || item.dueDate || "Needs confirmation").trim() || "Needs confirmation",
              };
            }
            return null;
          })
          .filter((a) => a && a.task)
      : [],
    pendingDiscussions: toStringArray(obj.pendingDiscussions),
    nextSteps: toStringArray(obj.nextSteps),
    visualObservations: toStringArray(obj.visualObservations),
  };

  return summarySchema.parse(normalized);
}

function formatSecondsStamp(sec) {
  const sNum = Math.max(0, Math.floor(Number(sec) || 0));
  const m = String(Math.floor(sNum / 60)).padStart(2, "0");
  const s = String(sNum % 60).padStart(2, "0");
  return `${m}:${s}`;
}

export async function transcribeRecordingFile({
  companyId,
  meetingId,
  recordingId = null,
  filePath,
  mimeType = "audio/webm",
  fileName = "recording.webm",
  language = "en",
  speakerName = "Speaker",
}) {
  if (!env.sttApiUrl) {
    throw new HttpError(412, "STT_API_URL is not configured in backend/.env.");
  }
  if (!filePath || !fs.existsSync(filePath)) {
    throw new HttpError(404, "Recording media file not found on storage disk.");
  }

  // Stream file directly from disk via openAsBlob instead of buffering the whole file in RAM
  const data = await requestFasterWhisperTranscription({
    companyId,
    filePath,
    mimeType,
    fileName,
    language,
  });
  const rawSegments = Array.isArray(data.segments) ? data.segments : [];
  const diarized = Boolean(data.speaker_diarization);
  let segments = rawSegments
    .filter((s) => s.text && String(s.text).trim())
    .map((s, idx) => ({
      id: `seg_${Date.now()}_${idx}`,
      time: s.start != null ? formatSecondsStamp(s.start) : "00:00",
      speaker: diarized && s.speaker ? s.speaker : "Speaker",
      text: String(s.text).trim(),
      important: false,
    }));

  if (segments.length === 0 && data.text && String(data.text).trim()) {
    segments = [
      {
        id: `seg_${Date.now()}_0`,
        time: "00:00",
        speaker: "Speaker",
        text: String(data.text).trim(),
        important: false,
      },
    ];
  }

  const fullText = segments
    .map((s) => `[${s.time}] ${s.speaker}: ${s.text}`)
    .join("\n");

  const savedRes = await pool.query(
    `INSERT INTO transcripts (company_id, meeting_id, language, provider, segments_json, full_text)
     VALUES ($1,$2,$3,$4,$5,$6)
     ON CONFLICT (meeting_id) DO UPDATE
     SET language = $3, provider = $4, segments_json = $5, full_text = $6, updated_at = NOW()
     RETURNING id, meeting_id AS "meetingId", language, provider, segments_json AS segments, full_text AS "fullText", updated_at AS "updatedAt"`,
    [
      companyId,
      meetingId,
      language,
      env.sttProvider || "faster-whisper",
      JSON.stringify(segments),
      fullText,
    ]
  );

  if (recordingId) {
    await pool.query(
      `UPDATE recordings SET processing_status = 'transcribed' WHERE id = $1 AND company_id = $2`,
      [recordingId, companyId]
    );
  }

  return savedRes.rows[0];
}

export async function generateMeetingSummaryFromDb({
  companyId,
  user,
  meetingId,
  ipAddress = "",
}) {
  if (!env.llmApiUrl) {
    throw new HttpError(
      412,
      "LLM_API_URL is not configured in backend/.env. Configure an LLM endpoint or create/edit the structured summary manually."
    );
  }

  const mtgRes = await pool.query(
    `SELECT m.id, m.title, m.meeting_date AS "meetingDate", tr.full_text AS "fullText"
     FROM meetings m
     LEFT JOIN transcripts tr ON tr.meeting_id = m.id
     WHERE m.id = $1 AND m.company_id = $2 LIMIT 1`,
    [meetingId, companyId]
  );
  const mtg = mtgRes.rows[0];
  if (!mtg) throw new HttpError(404, "Meeting not found.");
  if (!mtg.fullText || !mtg.fullText.trim()) {
    throw new HttpError(
      400,
      "Cannot generate AI summary because no spoken words were detected in the transcript."
    );
  }

  const todayIso = new Date().toISOString().slice(0, 10);
  const meetingDateIso = mtg.meetingDate
    ? new Date(mtg.meetingDate).toISOString().slice(0, 10)
    : todayIso;

  const prompt = [
    "Return ONLY valid JSON with these exact keys: overview (string), objective (string), keyPoints (array of strings), decisions (array of strings), operationalControls (array of strings), businessDevelopment (array of strings), issuesAndChallenges (array of strings), agreedActionItems (array of {task, owner, deadline}), pendingDiscussions (array of strings), nextSteps (array of strings), visualObservations (array of strings).",
    "STRICT FACTUAL GROUNDING RULES:",
    "1. Base every sentence strictly on what was explicitly spoken in the transcript below. Never invent facts, historical context, background stories, or relative time phrases like 'one year ago'.",
    "2. Preserve exact spoken monetary amounts, numbers, currency names/symbols (e.g., fifty thousand rupees / ₹50,000), person names, deliverable names, and calendar dates verbatim.",
    "3. For agreedActionItems: set owner to the exact spoken person name, and set deadline to YYYY-MM-DD ISO format when a specific calendar date is spoken (keeping the exact spoken year, e.g., 2026-12-28 for December 28, 2026). If any owner, deliverable, amount, or deadline is missing or unclear, write 'Needs confirmation'.",
    `Meeting Title: ${mtg.title}`,
    `Meeting Date: ${meetingDateIso} (Current Date: ${todayIso})`,
    `Transcript:\n${mtg.fullText}`,
  ].join("\n\n");

  const llmEndpoint =
    env.llmProvider === "ollama" && !/\/v1$/i.test(env.llmApiUrl)
      ? `${env.llmApiUrl}/v1/chat/completions`
      : `${env.llmApiUrl}/chat/completions`;

  let safeLlmHost = "configured LLM endpoint";
  try {
    safeLlmHost = new URL(llmEndpoint).host;
  } catch {
    safeLlmHost = "invalid-url";
  }

  const requestBody = JSON.stringify({
    model: env.llmModel,
    temperature: 0.0,
    messages: [{ role: "user", content: prompt }],
    response_format: { type: "json_object" },
  });

  const executeLlmFetch = () =>
    fetch(llmEndpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(env.llmApiKey ? { Authorization: `Bearer ${env.llmApiKey}` } : {}),
      },
      body: requestBody,
      signal: AbortSignal.timeout(env.llmTimeoutMs),
    });

  const llmStartedAt = Date.now();
  let llmRes;
  try {
    llmRes = await executeLlmFetch();
  } catch (err) {
    const causeCode = err?.cause?.code || "";
    const isTransientReset =
      causeCode === "ECONNRESET" ||
      causeCode === "ETIMEDOUT" ||
      causeCode === "EPIPE";
    if (isTransientReset) {
      await new Promise((r) => setTimeout(r, 400));
      try {
        llmRes = await executeLlmFetch();
      } catch (retryErr) {
        err = retryErr;
      }
    }
    if (!llmRes) {
      const elapsedMs = Date.now() - llmStartedAt;
      const finalCode = err?.cause?.code || "";
      console.error(
        `[LLM] Request failed (${env.llmProvider}/${env.llmModel} -> ${safeLlmHost}) after ${elapsedMs}ms: ${err?.name || "Error"} ${finalCode} ${err?.message || ""}`.trim()
      );
      if (err?.name === "TimeoutError" || err?.name === "AbortError") {
        throw new HttpError(
          504,
          `LLM provider (${env.llmProvider} @ ${safeLlmHost}) timed out after ${Math.round(env.llmTimeoutMs / 1000)}s.`
        );
      }
      throw new HttpError(
        502,
        `Unable to reach LLM provider (${env.llmProvider} @ ${safeLlmHost})${
          finalCode ? ` [${finalCode}]` : ""
        }. Verify LLM_PROVIDER, LLM_API_URL, and network connectivity.`
      );
    }
  }

  if (!llmRes.ok) {
    const errText = await llmRes.text().catch(() => "");
    let detail = "";
    try {
      const parsedErr = JSON.parse(errText);
      detail =
        parsedErr?.error?.message ||
        (Array.isArray(parsedErr) ? parsedErr[0]?.error?.message : "") ||
        parsedErr?.message ||
        "";
    } catch {
      detail = errText.slice(0, 240);
    }
    throw new HttpError(
      502,
      `LLM endpoint returned HTTP ${llmRes.status}${detail ? `: ${detail}` : ""}`
    );
  }

  const payload = await llmRes.json();
  const raw = payload?.choices?.[0]?.message?.content;
  const parsed = parseLlmSummaryJson(raw);

  const saved = await pool.query(
    `INSERT INTO meeting_summaries (company_id, meeting_id, summary_json, ai_provider)
     VALUES ($1,$2,$3,$4)
     ON CONFLICT (meeting_id) DO UPDATE
     SET summary_json = $3, ai_provider = $4, updated_at = NOW()
     RETURNING id, meeting_id AS "meetingId", summary_json AS summary, ai_provider AS "aiProvider", updated_at AS "updatedAt"`,
    [companyId, mtg.id, JSON.stringify(parsed), `${env.llmProvider}/${env.llmModel}`]
  );

  if (user) {
    await writeAuditLog({
      companyId,
      userId: user.id,
      actorName: user.name,
      actorRole: user.role,
      action: "AI_SUMMARY_GENERATED",
      target: mtg.title,
      detail: `Provider: ${env.llmProvider}/${env.llmModel}`,
      ipAddress,
    });
  }

  return saved.rows[0];
}

export async function syncActionItemsFromSummary({ companyId, meetingId, summary }) {
  const items = summary?.agreedActionItems || [];
  let createdCount = 0;

  for (const item of items) {
    const taskTitle = String(item.task || "").trim().slice(0, 240);
    if (!taskTitle) continue;

    const existing = await pool.query(
      `SELECT id FROM action_items
       WHERE company_id = $1 AND meeting_id = $2 AND LOWER(title) = LOWER($3) LIMIT 1`,
      [companyId, meetingId, taskTitle]
    );
    if (existing.rows[0]) continue;

    let deadlineAt = null;
    const rawDeadline = String(item.deadline || "").trim();
    if (/^\d{4}-\d{2}-\d{2}/.test(rawDeadline)) {
      deadlineAt = `${rawDeadline.slice(0, 10)}T12:00:00.000Z`;
    } else if (rawDeadline && /\d{4}/.test(rawDeadline)) {
      const parsedMs = Date.parse(rawDeadline);
      if (Number.isFinite(parsedMs)) {
        deadlineAt = `${new Date(parsedMs).toISOString().slice(0, 10)}T12:00:00.000Z`;
      }
    }

    await pool.query(
      `INSERT INTO action_items (company_id, meeting_id, assignee_name, title, description, deadline_at, priority, status)
       VALUES ($1,$2,$3,$4,$5,$6,'Medium','Pending')`,
      [
        companyId,
        meetingId,
        item.owner || "Not specified",
        taskTitle,
        item.deadline && !deadlineAt ? `Deadline note: ${item.deadline}` : "",
        deadlineAt,
      ]
    );
    createdCount += 1;
  }

  return createdCount;
}

export async function resolveMeetingSenderIdentity({
  companyId,
  userId = null,
  meetingId = null,
  senderName = "",
}) {
  const cleanCandidate = String(senderName || "").trim();
  const isGenericAutomation =
    !cleanCandidate ||
    cleanCandidate.toLowerCase() === "n8n automation" ||
    cleanCandidate.toLowerCase() === "metakeet ai";

  let companyName = "";
  try {
    const compRes = await pool.query(
      `SELECT name FROM companies WHERE id = $1 LIMIT 1`,
      [companyId]
    );
    companyName = String(compRes.rows[0]?.name || "").trim();
  } catch {
    companyName = "";
  }

  if (!isGenericAutomation) {
    let title = "";
    let email = "";
    if (userId) {
      try {
        const uRes = await pool.query(
          `SELECT title, email FROM users WHERE id = $1 AND company_id = $2 LIMIT 1`,
          [userId, companyId]
        );
        title = String(uRes.rows[0]?.title || "").trim();
        email = String(uRes.rows[0]?.email || "").trim();
      } catch {
        // Keep clean fallback when DB lookup is unavailable
      }
    }
    return { userId, name: cleanCandidate, title, email, companyName };
  }

  if (userId) {
    const uRes = await pool.query(
      `SELECT id, name, title, email FROM users WHERE id = $1 AND company_id = $2 LIMIT 1`,
      [userId, companyId]
    );
    if (uRes.rows[0]?.name) {
      return {
        userId: uRes.rows[0].id,
        name: uRes.rows[0].name,
        title: String(uRes.rows[0].title || "").trim(),
        email: String(uRes.rows[0].email || "").trim(),
        companyName,
      };
    }
  }

  if (meetingId) {
    const mUser = await pool.query(
      `SELECT u.id, u.name, u.title, u.email
       FROM meetings m
       JOIN users u ON u.id = m.created_by_user_id
       WHERE m.id = $1 AND m.company_id = $2 LIMIT 1`,
      [meetingId, companyId]
    );
    if (mUser.rows[0]?.name) {
      return {
        userId: mUser.rows[0].id,
        name: mUser.rows[0].name,
        title: String(mUser.rows[0].title || "").trim(),
        email: String(mUser.rows[0].email || "").trim(),
        companyName,
      };
    }
  }

  const intRes = await pool.query(
    `SELECT token_encrypted AS "tokenEncrypted"
     FROM integrations
     WHERE company_id = $1
       AND provider_key IN ('int_outlook', 'int_teams', 'int_m365')
       AND status = 'Connected'
       AND token_encrypted IS NOT NULL
     ORDER BY CASE WHEN provider_key = 'int_outlook' THEN 0 WHEN provider_key = 'int_teams' THEN 1 ELSE 2 END,
              updated_at DESC
     LIMIT 3`,
    [companyId]
  );
  for (const row of intRes.rows) {
    const tok = decryptToken(row.tokenEncrypted);
    if (tok?.connected_name && String(tok.connected_name).trim()) {
      return {
        userId,
        name: String(tok.connected_name).trim(),
        title: "",
        email: String(tok.connected_email || "").trim(),
        companyName,
      };
    }
  }

  const adminRes = await pool.query(
    `SELECT id, name, title, email
     FROM users
     WHERE company_id = $1 AND status = 'Active'
     ORDER BY CASE WHEN role = 'Super Admin' THEN 0 WHEN role = 'Company Admin' THEN 1 ELSE 2 END,
              created_at ASC
     LIMIT 1`,
    [companyId]
  );
  if (adminRes.rows[0]?.name) {
    return {
      userId: userId || adminRes.rows[0].id,
      name: adminRes.rows[0].name,
      title: String(adminRes.rows[0].title || "").trim(),
      email: String(adminRes.rows[0].email || "").trim(),
      companyName,
    };
  }

  return { userId, name: "METAKEET AI", title: "", email: "", companyName };
}

export async function createOrUpdateMeetingEmailDraft({
  companyId,
  userId = null,
  meetingId,
  meetingTitle,
  summary,
  senderName = "",
  forceUpdate = false,
  automationStatus = "awaiting_approval",
}) {
  const existing = await pool.query(
    `SELECT id, recipients_json AS recipients
     FROM email_drafts WHERE company_id = $1 AND meeting_id = $2 LIMIT 1`,
    [companyId, meetingId]
  );
  if (existing.rows[0] && !forceUpdate) return false;

  const sender = await resolveMeetingSenderIdentity({
    companyId,
    userId,
    meetingId,
    senderName,
  });

  const partRes = await pool.query(
    `SELECT DISTINCT LOWER(TRIM(email)) AS email
     FROM meeting_participants
     WHERE company_id = $1 AND meeting_id = $2 AND email LIKE '%@%'`,
    [companyId, meetingId]
  );
  const participantEmails = partRes.rows.map((r) => r.email).filter(Boolean);

  const keyPts = (summary?.keyPoints || []).length
    ? summary.keyPoints.map((k) => `- ${k}`)
    : ["- See attached meeting summary"];
  const decisions = (summary?.decisions || []).length
    ? summary.decisions.map((d) => `- ${d}`)
    : ["- None recorded"];
  const actions = (summary?.agreedActionItems || []).length
    ? summary.agreedActionItems.map(
        (a, i) => `${i + 1}. ${a.task} — Owner: ${a.owner} | Deadline: ${a.deadline}`
      )
    : ["- No action items assigned"];

  const signatureLines = [
    "Regards,",
    sender.name,
    sender.title || null,
    sender.companyName || null,
    sender.email || null,
  ].filter(Boolean);

  const body = [
    "Dear Team,",
    "",
    `Please find the Minutes of Meeting for "${meetingTitle}":`,
    "",
    "1. Overview",
    summary?.overview || `Summary for ${meetingTitle}.`,
    "",
    "2. Key Discussion Points",
    ...keyPts,
    "",
    "3. Decisions",
    ...decisions,
    "",
    "4. Agreed Action Items",
    ...actions,
    "",
    "Please review and confirm your action item deadlines.",
    "",
    ...signatureLines,
  ].join("\n");

  if (existing.rows[0]) {
    const mergedRecipients = [
      ...new Set([...(existing.rows[0].recipients || []), ...participantEmails]),
    ];
    await pool.query(
      `UPDATE email_drafts
       SET subject = $3,
           body = $4,
           recipients_json = $5,
           automation_status = $6,
           updated_at = NOW()
       WHERE id = $1 AND company_id = $2`,
      [
        existing.rows[0].id,
        companyId,
        `MOM & Action Items: ${meetingTitle}`,
        body,
        JSON.stringify(mergedRecipients),
        automationStatus,
      ]
    );
    return existing.rows[0].id;
  }

  const ins = await pool.query(
    `INSERT INTO email_drafts (company_id, meeting_id, created_by_user_id, subject, body, recipients_json, automation_status)
     VALUES ($1,$2,$3,$4,$5,$6,$7)
     RETURNING id`,
    [
      companyId,
      meetingId,
      userId,
      `MOM & Action Items: ${meetingTitle}`,
      body,
      JSON.stringify(participantEmails),
      automationStatus,
    ]
  );
  return ins.rows[0]?.id || true;
}

export async function processMeetingPipeline({
  companyId,
  user,
  meetingId,
  recordingId = null,
  language = "en",
  forceTranscribe = false,
  ipAddress = "",
}) {
  const mtgRes = await pool.query(
    `SELECT id, title FROM meetings WHERE id = $1 AND company_id = $2 LIMIT 1`,
    [meetingId, companyId]
  );
  const meeting = mtgRes.rows[0];
  if (!meeting) throw new HttpError(404, "Meeting not found.");

  const result = {
    meetingId,
    transcriptSaved: false,
    segmentCount: 0,
    noSpeechDetected: false,
    summarySaved: false,
    actionItemsCreated: 0,
    emailDraftCreated: false,
    warnings: [],
  };

  let transcriptRes = await pool.query(
    `SELECT id, full_text AS "fullText", segments_json AS segments
     FROM transcripts WHERE meeting_id = $1 AND company_id = $2 LIMIT 1`,
    [meetingId, companyId]
  );

  let resolvedRecordingId = recordingId || null;
  let transcriptionFailed = false;
  let summaryFailed = false;

  if (forceTranscribe || !transcriptRes.rows[0]?.fullText?.trim()) {
    const recRes = resolvedRecordingId
      ? await pool.query(
          `SELECT id, file_name AS "fileName", storage_path AS "storagePath", mime_type AS "mimeType", storage_deleted AS "storageDeleted"
           FROM recordings WHERE id = $1 AND company_id = $2 LIMIT 1`,
          [resolvedRecordingId, companyId]
        )
      : await pool.query(
          `SELECT id, file_name AS "fileName", storage_path AS "storagePath", mime_type AS "mimeType", storage_deleted AS "storageDeleted"
           FROM recordings WHERE meeting_id = $1 AND company_id = $2 AND storage_deleted = FALSE
           ORDER BY created_at DESC LIMIT 1`,
          [meetingId, companyId]
        );

    const rec = recRes.rows[0];
    if (rec && !rec.storageDeleted) {
      resolvedRecordingId = rec.id;
      await pool.query(
        `UPDATE recordings SET processing_status = 'processing' WHERE id = $1 AND company_id = $2`,
        [rec.id, companyId]
      );
      try {
        const transcript = await transcribeRecordingFile({
          companyId,
          meetingId,
          recordingId: rec.id,
          filePath: rec.storagePath,
          mimeType: rec.mimeType,
          fileName: rec.fileName,
          language,
          speakerName: "Speaker",
        });
        result.transcriptSaved = true;
        result.segmentCount = Array.isArray(transcript.segments) ? transcript.segments.length : 0;
        result.noSpeechDetected = !transcript.fullText?.trim();
        transcriptRes = { rows: [transcript] };
      } catch (err) {
        transcriptionFailed = true;
        await pool
          .query(
            `UPDATE recordings SET processing_status = 'failed' WHERE id = $1 AND company_id = $2`,
            [rec.id, companyId]
          )
          .catch(() => {});
        result.warnings.push(`Transcription failed: ${err.message}`);
      }
    } else {
      result.warnings.push("No stored audio/video recording found for this meeting.");
    }
  } else {
    result.transcriptSaved = true;
    result.segmentCount = Array.isArray(transcriptRes.rows[0].segments)
      ? transcriptRes.rows[0].segments.length
      : 0;
  }

  const hasSpeech = Boolean(transcriptRes.rows[0]?.fullText?.trim());
  if (hasSpeech && env.llmApiUrl) {
    try {
      const summaryRow = await generateMeetingSummaryFromDb({
        companyId,
        user,
        meetingId,
        ipAddress,
      });
      result.summarySaved = true;
      result.actionItemsCreated = await syncActionItemsFromSummary({
        companyId,
        meetingId,
        summary: summaryRow.summary,
      });
      result.emailDraftCreated = Boolean(
        await createOrUpdateMeetingEmailDraft({
          companyId,
          userId: user?.id || null,
          meetingId,
          meetingTitle: meeting.title,
          summary: summaryRow.summary,
          senderName: user?.name || "",
        })
      );
      if (resolvedRecordingId) {
        await pool.query(
          `UPDATE recordings SET processing_status = 'processed' WHERE id = $1 AND company_id = $2`,
          [resolvedRecordingId, companyId]
        );
      }
    } catch (err) {
      summaryFailed = true;
      if (resolvedRecordingId) {
        await pool
          .query(
            `UPDATE recordings SET processing_status = 'retry_pending' WHERE id = $1 AND company_id = $2`,
            [resolvedRecordingId, companyId]
          )
          .catch(() => {});
      }
      result.warnings.push(`AI summary failed: ${err.message}`);
    }
  } else if (hasSpeech && !env.llmApiUrl) {
    result.warnings.push(
      "Transcript saved, but LLM_API_URL is not configured on the backend so AI Summary, Action Items, and Email Draft generation were skipped."
    );
  } else if (!hasSpeech) {
    result.warnings.push(
      "No spoken audio was detected in the recording (check microphone input or add transcript lines manually)."
    );
  }

  // Trigger background FIFO audio cleanup only after processing completed without retryable errors
  if (result.transcriptSaved && !transcriptionFailed && !summaryFailed) {
    scheduleFifoCleanup(companyId);
  }

  // Trigger n8n ONLY when both transcript AND MOM summary are ready
  if (hasSpeech && result.summarySaved) {
    result.n8nEvent = await dispatchMeetingCompletedEvent({
      companyId,
      meetingId,
      userId: user?.id || null,
    });
  }

  return result;
}
