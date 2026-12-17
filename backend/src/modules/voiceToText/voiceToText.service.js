import fs from "node:fs/promises";
import { env } from "../../config/env.js";

/**
 * Independent Universal Voice-to-Text Module.
 * Interfaces with Faster-Whisper HTTP server when available, and falls back
 * transparently to a clearly labeled demo/unconfigured response when offline.
 */
export async function getVoiceToTextStatus() {
  let workerReachable = false;
  let workerDetail = "Faster-Whisper endpoint not checked or offline";

  if (env.fasterWhisperUrl) {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 1200);
      const res = await fetch(`${env.fasterWhisperUrl}/health`, {
        signal: controller.signal,
      });
      clearTimeout(timer);
      if (res.ok) {
        workerReachable = true;
        workerDetail = "Faster-Whisper worker ready";
      }
    } catch {
      workerReachable = false;
      workerDetail = `Faster-Whisper worker not reachable at ${env.fasterWhisperUrl}`;
    }
  }

  return {
    module: "universal-voice-to-text",
    configuredProvider: env.sttProvider,
    endpoint: env.fasterWhisperUrl,
    workerReachable,
    workerDetail,
    supportedLanguages: ["en-IN", "en-US", "hi-IN", "multi"],
  };
}

export async function transcribeAudio({
  filePath,
  originalName,
  mimeType,
  language = "en-IN",
  durationSeconds = 0,
  demoMode = true,
}) {
  // Attempt real Faster-Whisper transcription if an audio file and reachable endpoint exist
  if (filePath && env.fasterWhisperUrl) {
    try {
      const fileBytes = await fs.readFile(filePath);
      const form = new FormData();
      const blob = new Blob([fileBytes], {
        type: mimeType || "audio/webm",
      });
      form.append("file", blob, originalName || "recording.webm");
      form.append("language", language.split("-")[0]);

      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 4000);
      const res = await fetch(`${env.fasterWhisperUrl}/v1/audio/transcriptions`, {
        method: "POST",
        body: form,
        signal: controller.signal,
      });
      clearTimeout(timer);

      if (res.ok) {
        const data = await res.json();
        return {
          provider: "faster-whisper",
          isSimulatedFallback: false,
          language,
          durationSeconds,
          text: data.text || "",
          segments: Array.isArray(data.segments)
            ? data.segments.map((seg, idx) => ({
                id: `stt_${idx}`,
                time: seg.start != null ? `${Math.floor(seg.start)}s` : "0s",
                speaker: seg.speaker || "Speaker 1",
                text: seg.text || "",
                important: false,
              }))
            : [],
        };
      }
    } catch {
      // Fall through to honest unconfigured / demo response
    }
  }

  if (!demoMode) {
    return {
      provider: "unconfigured",
      isSimulatedFallback: false,
      language,
      durationSeconds,
      text: "",
      segments: [],
      notice:
        "Faster-Whisper STT service is not running. Start Faster-Whisper or enable Demo Mode.",
    };
  }

  // Clearly labeled demonstration transcription fallback
  return {
    provider: "demo-fallback",
    isSimulatedFallback: true,
    language,
    durationSeconds: durationSeconds || 12,
    text: "Demo Voice-to-Text Output: Complete the client dashboard analytics widgets by Friday 5:00 PM and freeze staging API endpoints by Thursday.",
    segments: [
      {
        id: `demo_stt_${Date.now()}_1`,
        time: "00:02",
        speaker: "Local Speaker (Demo Fallback)",
        text: "Complete the client dashboard analytics widgets by Friday 5:00 PM and freeze staging API endpoints by Thursday.",
        important: true,
      },
    ],
    notice:
      "Faster-Whisper worker is offline. Returned labeled DEMO FALLBACK transcript rather than live ASR.",
  };
}
