import { useState } from "react";
import { Check, Copy, Mic, Sparkles } from "lucide-react";
import { apiClient } from "../../services/api";
import { StatusBadge } from "../../components/ui/Common";
import "../modules.css";

/**
 * Independent Universal Voice-to-Text Module.
 * Communicates with /api/voice-to-text when backend is authenticated, or uses
 * browser SpeechRecognition / labeled Demo Fallback without altering core pages.
 */
export function VoiceToTextPanel() {
  const [language, setLanguage] = useState("en-IN");
  const [listening, setListening] = useState(false);
  const [transcriptText, setTranscriptText] = useState("");
  const [providerLabel, setProviderLabel] = useState("Ready");
  const [copied, setCopied] = useState(false);

  const runBrowserDictation = () => {
    const SpeechRec =
      window.SpeechRecognition || window.webkitSpeechRecognition;

    if (!SpeechRec) {
      runFallbackOrBackend();
      return;
    }

    const recognition = new SpeechRec();
    recognition.lang = language;
    recognition.interimResults = false;
    recognition.maxAlternatives = 1;

    setListening(true);
    setProviderLabel("Browser Web Speech API");

    recognition.onresult = (event) => {
      const spoken = event.results?.[0]?.[0]?.transcript || "";
      setTranscriptText((prev) => (prev ? `${prev} ${spoken}` : spoken));
      setListening(false);
    };

    recognition.onerror = () => {
      setListening(false);
      runFallbackOrBackend();
    };

    recognition.onend = () => {
      setListening(false);
    };

    recognition.start();
  };

  const runFallbackOrBackend = async () => {
    setListening(true);
    try {
      const auth = await apiClient.demoLogin("aarav.sharma@vervecloud.in");
      apiClient.setToken(auth.token);
      const res = await apiClient.transcribeVoicePayload({
        language,
        durationSeconds: 10,
        demoMode: true,
      });
      setTranscriptText(res.text);
      setProviderLabel(
        res.isSimulatedFallback
          ? "Backend Demo Fallback (Faster-Whisper Offline)"
          : `Backend (${res.provider})`
      );
    } catch {
      setTranscriptText(
        "Demo Voice-to-Text Output: Complete the client dashboard analytics widgets by Friday 5:00 PM."
      );
      setProviderLabel("Local Demo Fallback (STT Offline)");
    } finally {
      setListening(false);
    }
  };

  const copyResult = async () => {
    if (!transcriptText) return;
    try {
      await navigator.clipboard.writeText(transcriptText);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
    }
  };

  return (
    <section className="vtt-module-card" aria-label="Universal Voice-to-Text Module">
      <div className="vtt-module-header">
        <div>
          <h3>Universal Voice-to-Text (Independent Module)</h3>
          <p>
            Standalone dictation & transcription interface powered by
            Faster-Whisper API or browser SpeechRecognition.
          </p>
        </div>
        <StatusBadge label={providerLabel} variant="blue" />
      </div>

      <div className="vtt-controls-row">
        <select
          className="header-select"
          value={language}
          onChange={(e) => setLanguage(e.target.value)}
          aria-label="Voice-to-Text language"
        >
          <option value="en-IN">English (India)</option>
          <option value="en-US">English (US)</option>
          <option value="hi-IN">Hindi (India)</option>
        </select>

        <button
          type="button"
          className="primary-button"
          disabled={listening}
          onClick={runBrowserDictation}
        >
          <Mic size={15} />
          {listening ? "Listening..." : "Start Voice-to-Text"}
        </button>

        <button
          type="button"
          className="secondary-button"
          disabled={listening}
          onClick={runFallbackOrBackend}
        >
          <Sparkles size={15} />
          Test STT API Pipeline
        </button>

        {transcriptText && (
          <button
            type="button"
            className="secondary-button"
            onClick={copyResult}
          >
            {copied ? <Check size={14} /> : <Copy size={14} />}
            {copied ? "Copied" : "Copy Text"}
          </button>
        )}
      </div>

      {transcriptText && (
        <div className="vtt-output-box">
          <div className="vtt-output-meta">
            <span>Output ({language})</span>
            <span>{providerLabel}</span>
          </div>
          <p>{transcriptText}</p>
        </div>
      )}
    </section>
  );
}
