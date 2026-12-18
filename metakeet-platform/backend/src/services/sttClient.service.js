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
export async function checkSttWorkerHealth(timeoutMs = 3500) {
  if (!env.sttApiUrl) {
    return { reachable: false, workerHealth: null };
  }
  try {
    const r = await fetch(`${env.sttApiUrl}/health`, {
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!r.ok) return { reachable: false, workerHealth: null };
    const workerHealth = await r.json().catch(() => null);
    return { reachable: true, workerHealth };
  } catch {
    return { reachable: false, workerHealth: null };
  }
}

/**
 * Sends audio bytes to the configured Faster-Whisper STT worker via STT_API_URL
 * using optional Bearer STT_API_KEY authentication and a bounded timeout.
 */
export async function requestFasterWhisperTranscription({
  companyId,
  bytes,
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
  form.append(
    "file",
    new Blob([bytes], { type: mimeType || "audio/webm" }),
    fileName || "audio.webm"
  );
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
    throw new HttpError(
      upstream.status === 401 ? 502 : 502,
      `STT service error (${upstream.status}): ${msg}`
    );
  }

  return upstream.json();
}
