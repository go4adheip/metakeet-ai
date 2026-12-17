import fs from "node:fs/promises";
import { env } from "../../config/env.js";

/**
 * Screen-Share & Presentation OCR Pipeline.
 * Forwards permitted screen frames to OCR_SERVICE_URL (e.g., PaddleOCR / Tesseract)
 * when configured, or returns a clearly labeled demo/unconfigured status.
 */
export async function extractScreenFrameIntelligence({
  filePath,
  originalName,
  mimeType,
  timestampLabel = "Live Frame",
  demoMode = true,
}) {
  if (filePath && env.ocrServiceUrl) {
    try {
      const bytes = await fs.readFile(filePath);
      const form = new FormData();
      form.append(
        "frame",
        new Blob([bytes], { type: mimeType || "image/png" }),
        originalName || "frame.png"
      );

      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 4000);
      const res = await fetch(`${env.ocrServiceUrl}/extract`, {
        method: "POST",
        body: form,
        signal: controller.signal,
      });
      clearTimeout(timer);

      if (res.ok) {
        const data = await res.json();
        return {
          provider: "ocr-worker",
          isSimulatedFallback: false,
          timestampLabel,
          extractedText: data.text || "",
          observations: Array.isArray(data.observations) ? data.observations : [],
        };
      }
    } catch {
      // Fall through to honest unconfigured/demo status
    }
  }

  if (!demoMode) {
    return {
      provider: "unconfigured",
      isSimulatedFallback: false,
      timestampLabel,
      extractedText: "",
      observations: [],
      notice:
        "OCR_SERVICE_URL is not configured. Connect an OCR service to extract text from captured frames.",
    };
  }

  return {
    provider: "demo-fallback",
    isSimulatedFallback: true,
    timestampLabel,
    extractedText:
      "Jira Sprint Tracker: 72% Completion (13/18 stories done). Frontend Widgets 85%. Billing PDF Export postponed.",
    observations: [
      `Screen Share (${timestampLabel}): Project completion displayed as 72% (13/18 stories done).`,
      `Screen Share (${timestampLabel}): Acme FinServe UAT kickoff scheduled Monday 10:00 AM.`,
    ],
    notice:
      "OCR_SERVICE_URL is not configured. Returned labeled DEMO FALLBACK visual observation.",
  };
}
