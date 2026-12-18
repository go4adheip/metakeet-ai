import { openAsBlob } from "node:fs";
import { env } from "../config/env.js";
import { pool } from "../db/pool.js";
import { HttpError } from "../middleware/errorHandler.js";

/**
 * Builds an initial_prompt string with company employee and department names
 * to improve Whisper proper-noun spelling without altering transcription rules.
 */
export async function buildCompanyVocabularyPrompt(companyId, userHints = "") {
  let terms = [];
  try {
    const [usersRes, deptRes] = await Promise.all([
      pool.query(`SELECT name FROM users WHERE company_id = $1 LIMIT 40`, [companyId]),
      pool.query(`SELECT name FROM departments WHERE company_id = $1 LIMIT 20`, [companyId]),
    ]);
    terms = [
      ...usersRes.rows.map((r) => r.name),
      ...deptRes.rows.map((r) => r.name),
    ].filter(Boolean);
  } catch {
    terms = [];
  }

  const parts = [
    "Clear, accurately punctuated workplace speech and meeting transcription.",
  ];
  if (terms.length > 0) {
    parts.push(`Names and departments: ${[...new Set(terms)].join(", ")}.`);
  }
  const cleanHints = String(userHints || "").trim();
  if (cleanHints) {
    parts.push(`Vocabulary: ${cleanHints}.`);
  }
  return parts.join(" ");
}

/**
 * Probes the configured Faster-Whisper STT worker's /health endpoint.
 */
export async function checkSttWorkerHealth(timeoutMs = env.sttHealthTimeoutMs) {
  if (!env.sttApiUrl) {
    return {
      reachable: false,
      statusCode: null,
      error: "STT_API_URL is not configured",
      workerHealth: null,
    };
  }
  try {
    const r = await fetch(`${env.sttApiUrl}/health`, {
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!r.ok) {
      return {
        reachable: false,
        statusCode: r.status,
        error: `Worker health returned HTTP ${r.status}`,
        workerHealth: null,
      };
    }
    const workerHealth = await r.json().catch(() => null);
    return {
      reachable: true,
      statusCode: r.status,
      error: null,
      workerHealth,
    };
  } catch (err) {
    return {
      reachable: false,
      statusCode: null,
      error: err?.message || "STT worker unreachable",
      workerHealth: null,
    };
  }
}

/**
 * Sends audio bytes to the configured Faster-Whisper STT worker via STT_API_URL
 * using optional Bearer STT_API_KEY authentication and a bounded timeout.
 */
export async function requestFasterWhisperTranscription({
  companyId,
  filePath = null,
  bytes = null,
  mimeType = "audio/webm",
  fileName = "audio.webm",
  language = "en",
  userHints = "",
}) {
  if (!env.sttApiUrl) {
    throw new HttpError(
      412,
      "STT_API_URL is not configured in backend/.env. Configure Faster-Whisper or use live browser SpeechRecognition."
    );
  }

  const prompt = await buildCompanyVocabularyPrompt(companyId, userHints);
  const form = new FormData();
  const contentType = mimeType || "audio/webm";
  const filePart = filePath
    ? await openAsBlob(filePath, { type: contentType })
    : new Blob([bytes || new Uint8Array()], { type: contentType });
  form.append("file", filePart, fileName || "audio.webm");
  form.append("language", String(language || "en").split("-")[0] || "en");
  form.append("prompt", prompt);

  let upstream;
  try {
    upstream = await fetch(`${env.sttApiUrl}/v1/audio/transcriptions`, {
      method: "POST",
      headers: env.sttApiKey
        ? { Authorization: `Bearer ${env.sttApiKey}` }
        : undefined,
      body: form,
      signal: AbortSignal.timeout(env.sttTimeoutMs),
    });
  } catch (err) {
    if (err?.name === "TimeoutError" || err?.name === "AbortError") {
      throw new HttpError(
        504,
        "STT service timed out while transcribing audio. Please retry or check the Faster-Whisper worker."
      );
    }
    throw new HttpError(
      502,
      `Unable to reach STT service at STT_API_URL: ${err?.message || "connection failed"}`
    );
  }

  if (!upstream.ok) {
    const msg = await upstream.text().catch(() => "");
    if (upstream.status === 401 || upstream.status === 403) {
      throw new HttpError(
        502,
        `STT worker authentication failed (${upstream.status}). Verify STT_API_KEY in Node backend matches metakeet-stt-worker.`
      );
    }
    if (upstream.status === 413) {
      throw new HttpError(
        413,
        msg || "Audio upload exceeds the STT worker's maximum upload size."
      );
    }
    if (upstream.status === 400 || upstream.status === 422) {
      throw new HttpError(422, msg || `STT worker rejected audio (${upstream.status}).`);
    }
    throw new HttpError(502, `STT service error (${upstream.status}): ${msg}`);
  }

  return upstream.json();
}
