import fs from "node:fs";
import { z } from "zod";
import { env } from "../config/env.js";
import { pool } from "../db/pool.js";
import { HttpError } from "../middleware/errorHandler.js";
import { writeAuditLog } from "./audit.js";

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

async function buildCompanyVocabularyPrompt(companyId) {
  try {
    const [usersRes, deptRes] = await Promise.all([
      pool.query(`SELECT name FROM users WHERE company_id = $1 LIMIT 40`, [companyId]),
      pool.query(`SELECT name FROM departments WHERE company_id = $1 LIMIT 20`, [companyId]),
    ]);
    const terms = [
      ...usersRes.rows.map((r) => r.name),
      ...deptRes.rows.map((r) => r.name),
    ].filter(Boolean);
    const parts = [
      "Clear, accurately punctuated workplace speech and meeting transcription.",
    ];
    if (terms.length > 0) {
      parts.push(`Names and departments: ${[...new Set(terms)].join(", ")}.`);
    }
    return parts.join(" ");
  } catch {
    return "Clear, accurately punctuated workplace speech and meeting transcription.";
  }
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

  const prompt = await buildCompanyVocabularyPrompt(companyId);
  const bytes = await fs.promises.readFile(filePath);
  const form = new FormData();
  form.append(
    "file",
    new Blob([bytes], { type: mimeType || "audio/webm" }),
    fileName || "recording.webm"
  );
  form.append("language", String(language || "en").split("-")[0]);
  form.append("prompt", prompt);

  const upstream = await fetch(`${env.sttApiUrl}/v1/audio/transcriptions`, {
    method: "POST",
    headers: env.sttApiKey ? { Authorization: `Bearer ${env.sttApiKey}` } : undefined,
    body: form,
  });

  if (!upstream.ok) {
    const msg = await upstream.text();
    throw new HttpError(502, `STT service error (${upstream.status}): ${msg}`);
  }

  const data = await upstream.json();
  const rawSegments = Array.isArray(data.segments) ? data.segments : [];
  let segments = rawSegments
    .filter((s) => s.text && String(s.text).trim())
    .map((s, idx) => ({
      id: `seg_${Date.now()}_${idx}`,
      time: s.start != null ? formatSecondsStamp(s.start) : "00:00",
      speaker: s.speaker || speakerName || "Speaker",
      text: String(s.text).trim(),
      important: false,
    }));

  if (segments.length === 0 && data.text && String(data.text).trim()) {
    segments = [
      {
        id: `seg_${Date.now()}_0`,
        time: "00:00",
        speaker: speakerName || "Speaker",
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
    `SELECT m.id, m.title, tr.full_text AS "fullText"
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

  const prompt = [
    "Return ONLY valid JSON with these exact keys: overview (string), objective (string), keyPoints (array of strings), decisions (array of strings), operationalControls (array of strings), businessDevelopment (array of strings), issuesAndChallenges (array of strings), agreedActionItems (array of {task, owner, deadline}), pendingDiscussions (array of strings), nextSteps (array of strings), visualObservations (array of strings).",
    "Base your summary strictly on the transcript below. Do not invent facts, names, or dates. Use 'Not specified' or 'Needs confirmation' if missing.",
    `Meeting: ${mtg.title}`,
    `Transcript:\n${mtg.fullText}`,
  ].join("\n\n");

  const llmRes = await fetch(`${env.llmApiUrl}/chat/completions`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(env.llmApiKey ? { Authorization: `Bearer ${env.llmApiKey}` } : {}),
    },
    body: JSON.stringify({
      model: env.llmModel,
      temperature: 0.1,
      messages: [{ role: "user", content: prompt }],
      response_format: { type: "json_object" },
    }),
  });

  if (!llmRes.ok) {
    throw new HttpError(502, `LLM endpoint returned HTTP ${llmRes.status}`);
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
    if (item.deadline && /^\d{4}-\d{2}-\d{2}/.test(item.deadline)) {
      deadlineAt = item.deadline.slice(0, 10);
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

export async function createOrUpdateMeetingEmailDraft({
  companyId,
  userId,
  meetingId,
  meetingTitle,
  summary,
  senderName = "METAKEET AI",
}) {
  const existing = await pool.query(
    `SELECT id FROM email_drafts WHERE company_id = $1 AND meeting_id = $2 LIMIT 1`,
    [companyId, meetingId]
  );
  if (existing.rows[0]) return false;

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
    "Regards,",
    senderName,
  ].join("\n");

  await pool.query(
    `INSERT INTO email_drafts (company_id, meeting_id, created_by_user_id, subject, body, recipients_json)
     VALUES ($1,$2,$3,$4,$5,'[]'::jsonb)`,
    [companyId, meetingId, userId, `MOM & Action Items: ${meetingTitle}`, body]
  );
  return true;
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

  if (forceTranscribe || !transcriptRes.rows[0]?.fullText?.trim()) {
    const recRes = recordingId
      ? await pool.query(
          `SELECT id, file_name AS "fileName", storage_path AS "storagePath", mime_type AS "mimeType"
           FROM recordings WHERE id = $1 AND company_id = $2 LIMIT 1`,
          [recordingId, companyId]
        )
      : await pool.query(
          `SELECT id, file_name AS "fileName", storage_path AS "storagePath", mime_type AS "mimeType"
           FROM recordings WHERE meeting_id = $1 AND company_id = $2
           ORDER BY created_at DESC LIMIT 1`,
          [meetingId, companyId]
        );

    const rec = recRes.rows[0];
    if (rec) {
      try {
        const transcript = await transcribeRecordingFile({
          companyId,
          meetingId,
          recordingId: rec.id,
          filePath: rec.storagePath,
          mimeType: rec.mimeType,
          fileName: rec.fileName,
          language,
          speakerName: user?.name || "Speaker",
        });
        result.transcriptSaved = true;
        result.segmentCount = Array.isArray(transcript.segments) ? transcript.segments.length : 0;
        result.noSpeechDetected = !transcript.fullText?.trim();
        transcriptRes = { rows: [transcript] };
      } catch (err) {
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
      result.emailDraftCreated = await createOrUpdateMeetingEmailDraft({
        companyId,
        userId: user.id,
        meetingId,
        meetingTitle: meeting.title,
        summary: summaryRow.summary,
        senderName: user?.name || "METAKEET AI",
      });
      if (recordingId) {
        await pool.query(
          `UPDATE recordings SET processing_status = 'processed' WHERE id = $1 AND company_id = $2`,
          [recordingId, companyId]
        );
      }
    } catch (err) {
      result.warnings.push(`AI summary failed: ${err.message}`);
    }
  } else if (!hasSpeech) {
    result.warnings.push(
      "No spoken audio was detected in the recording (check microphone input or add transcript lines manually)."
    );
  }

  return result;
}
