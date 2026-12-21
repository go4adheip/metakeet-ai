import { useEffect, useRef, useState } from "react";
import {
  Check,
  Copy,
  Laptop,
  Mic,
  RefreshCw,
  Save,
  Square,
  Trash2,
  Upload,
} from "lucide-react";
import { platformApi } from "../services/api";
import { EmptyState, StatusBadge } from "../components/ui/Common";

const AUDIO_CONSTRAINTS = {
  echoCancellation: true,
  noiseSuppression: true,
  autoGainControl: false,
  channelCount: 1,
  sampleRate: 16000,
};

function cleanTranscriptSpacing(text = "") {
  return String(text)
    .replace(/\s+/g, " ")
    .replace(/([?.!,])([A-Za-z0-9])/g, "$1 $2")
    .trim();
}

export function VoiceToTextPage() {
  const [language, setLanguage] = useState("en-IN");
  const [title, setTitle] = useState("");
  const [vocabularyHint, setVocabularyHint] = useState(() =>
    typeof window !== "undefined"
      ? window.localStorage.getItem("metakeet_vtt_vocab") || ""
      : ""
  );
  const [transcriptText, setTranscriptText] = useState("");
  const [interimText, setInterimText] = useState("");
  const [listening, setListening] = useState(false);
  const [micRecording, setMicRecording] = useState(false);
  const [transcribing, setTranscribing] = useState(false);
  const [recordedAudioUrl, setRecordedAudioUrl] = useState(null);
  const [seconds, setSeconds] = useState(0);
  const [notes, setNotes] = useState([]);
  const [sttStatus, setSttStatus] = useState(null);
  const [feedback, setFeedback] = useState("");
  const [error, setError] = useState("");
  const [copied, setCopied] = useState(false);

  const recognitionRef = useRef(null);
  const mediaRecorderRef = useRef(null);
  const mediaChunksRef = useRef([]);
  const timerRef = useRef(null);

  const refreshSttStatus = async () => {
    try {
      const statusRes = await platformApi.getVoiceStatus();
      setSttStatus(statusRes);
    } catch (err) {
      setError(err.message);
    }
  };

  useEffect(() => {
    let active = true;
    Promise.all([platformApi.listVoiceNotes(), platformApi.getVoiceStatus()])
      .then(([notesRes, statusRes]) => {
        if (!active) return;
        setNotes(notesRes.notes || []);
        setSttStatus(statusRes);
      })
      .catch((err) => {
        if (active) setError(err.message);
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (listening || micRecording) {
      timerRef.current = setInterval(() => setSeconds((s) => s + 1), 1000);
    } else {
      clearInterval(timerRef.current);
    }
    return () => clearInterval(timerRef.current);
  }, [listening, micRecording]);

  const startLiveDictation = () => {
    setError("");
    setFeedback("");
    const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRec) {
      setError(
        "Live browser SpeechRecognition is not available in this browser runtime. Upload an audio file to your configured Faster-Whisper STT worker instead."
      );
      return;
    }

    const recognition = new SpeechRec();
    recognition.lang = language;
    recognition.continuous = true;
    recognition.interimResults = true;

    recognition.onresult = (event) => {
      let interim = "";
      let finalChunk = "";
      for (let i = event.resultIndex; i < event.results.length; i += 1) {
        const chunk = cleanTranscriptSpacing(event.results[i][0].transcript);
        if (!chunk) continue;
        if (event.results[i].isFinal) finalChunk += `${chunk} `;
        else interim += `${chunk} `;
      }
      if (finalChunk) {
        const cleanedFinal = cleanTranscriptSpacing(finalChunk);
        setTranscriptText((prev) => {
          const base = cleanTranscriptSpacing(prev);
          if (!base) return cleanedFinal;
          if (base.toLowerCase().endsWith(cleanedFinal.toLowerCase())) return base;
          return `${base} ${cleanedFinal}`;
        });
      }
      setInterimText(interim.trim());
    };

    recognition.onerror = (ev) => {
      if (ev.error === "network") {
        setError(
          `Web Speech API 'network' error: Chromium's built-in SpeechRecognition requires Google's cloud speech servers (which Electron, Brave, and restricted networks block). Open ${window.location.origin} in Google Chrome/Edge with internet, OR use 'Record Mic → Whisper STT' when Faster-Whisper is running.`
        );
      } else if (ev.error === "not-allowed" || ev.error === "service-not-allowed") {
        setError("Microphone permission was denied. Allow microphone access in browser/system settings.");
      } else {
        setError(`Speech recognition error: ${ev.error}`);
      }
      setListening(false);
    };

    recognition.onend = () => {
      setListening(false);
      setInterimText("");
    };

    recognitionRef.current = recognition;
    setSeconds(0);
    setListening(true);
    recognition.start();
  };

  const stopLiveDictation = () => {
    recognitionRef.current?.stop();
    setListening(false);
    setInterimText("");
  };

  const startMicToWhisper = async () => {
    setError("");
    setFeedback("");
    setRecordedAudioUrl(null);
    mediaChunksRef.current = [];
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: AUDIO_CONSTRAINTS });
      const recorder = new MediaRecorder(stream, { audioBitsPerSecond: 128000 });
      mediaRecorderRef.current = recorder;

      recorder.ondataavailable = (e) => {
        if (e.data?.size > 0) mediaChunksRef.current.push(e.data);
      };

      recorder.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(mediaChunksRef.current, {
          type: recorder.mimeType || "audio/webm",
        });
        if (blob.size === 0) return;

        setRecordedAudioUrl(URL.createObjectURL(blob));
        const form = new FormData();
        form.append("audio", blob, `dictation-${Date.now()}.webm`);
        form.append("language", language);
        if (vocabularyHint.trim()) {
          form.append("prompt", vocabularyHint.trim());
        }

        setTranscribing(true);
        setFeedback("Transcribing recorded mic audio via Faster-Whisper...");
        try {
          const res = await platformApi.transcribeAudioFile(form);
          const rawText =
            res.text ||
            (Array.isArray(res.segments)
              ? res.segments.map((s) => s.text).filter(Boolean).join(" ")
              : "");
          const nextText = cleanTranscriptSpacing(rawText);
          if (nextText) {
            setTranscriptText((prev) => (prev ? `${prev}\n${nextText}` : nextText));
            setFeedback(
              `Transcribed recorded mic audio via ${res.provider}${
                res.model ? ` (${res.model})` : ""
              }.`
            );
          } else {
            setFeedback("No clear speech detected in recording (filtered by VAD).");
          }
          refreshSttStatus();
        } catch (err) {
          setFeedback("");
          setError(
            `Recorded audio ready for playback, but server STT failed: ${err.message}`
          );
        } finally {
          setTranscribing(false);
        }
      };

      setSeconds(0);
      setMicRecording(true);
      recorder.start();
    } catch (err) {
      setError(err.message || "Unable to access microphone.");
      setMicRecording(false);
    }
  };

  const stopMicToWhisper = () => {
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== "inactive") {
      mediaRecorderRef.current.stop();
    }
    setMicRecording(false);
  };

  const handleAudioUpload = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError("");
    setTranscribing(true);
    setFeedback(`Uploading "${file.name}" to Faster-Whisper STT worker...`);
    try {
      const form = new FormData();
      form.append("audio", file);
      form.append("language", language);
      if (vocabularyHint.trim()) {
        form.append("prompt", vocabularyHint.trim());
      }
      const res = await platformApi.transcribeAudioFile(form);
      const rawText =
        res.text ||
        (Array.isArray(res.segments)
          ? res.segments.map((s) => s.text).filter(Boolean).join(" ")
          : "");
      const nextText = cleanTranscriptSpacing(rawText);
      if (nextText) {
        setTranscriptText((prev) => (prev ? `${prev}\n${nextText}` : nextText));
        setFeedback(
          `Transcribed via ${res.provider}${res.model ? ` (${res.model})` : ""}.`
        );
      } else {
        setFeedback("No clear speech detected in uploaded audio.");
      }
      refreshSttStatus();
    } catch (err) {
      setFeedback("");
      setError(err.message);
    } finally {
      setTranscribing(false);
      e.target.value = "";
    }
  };

  const handleSaveNote = async () => {
    if (!transcriptText.trim()) return;
    setError("");
    try {
      const res = await platformApi.saveVoiceNote({
        title: title.trim() || `Voice Note (${new Date().toLocaleTimeString()})`,
        language,
        source: "universal-voice-to-text",
        transcriptText: transcriptText.trim(),
        durationSeconds: seconds,
      });
      setNotes((prev) => [res.note, ...prev]);
      setTitle("");
      setFeedback("Saved voice dictation to PostgreSQL.");
    } catch (err) {
      setError(err.message);
    }
  };

  const handleCopy = async () => {
    const text = transcriptText.trim();
    if (!text) return;
    if (window.metakeetDesktop?.copyToClipboard) {
      await window.metakeetDesktop.copyToClipboard(text);
    } else {
      await navigator.clipboard.writeText(text);
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  const handleDelete = async (id) => {
    try {
      await platformApi.deleteVoiceNote(id);
      setNotes((prev) => prev.filter((n) => n.id !== id));
    } catch (err) {
      setError(err.message);
    }
  };

  return (
    <div className="vtt-page">
      <div className="page-heading">
        <div>
          <p className="eyebrow">MANDATORY CORE MODULE</p>
          <h1>Universal Voice-to-Text</h1>
          <p>
            System-wide dictation via Electron global shortcut (
            <code>Ctrl+Shift+Space</code>), live Chromium SpeechRecognition, and
            Faster-Whisper server transcription saved to PostgreSQL.
          </p>
        </div>

        <div className="header-actions">
          <StatusBadge
            label={
              sttStatus?.endpointReachable
                ? `STT Online (${sttStatus.provider}${
                    sttStatus.model ? ` · ${sttStatus.model}` : ""
                  }${sttStatus.vadEnabled ? " · VAD" : ""})`
                : sttStatus?.endpointConfigured
                ? "STT Worker Unreachable (or waking up)"
                : "STT_API_URL Not Configured"
            }
            variant={sttStatus?.endpointReachable ? "success" : "warning"}
          />
          <button
            type="button"
            className="secondary-button"
            onClick={refreshSttStatus}
            disabled={transcribing}
            title="Recheck Faster-Whisper worker status"
          >
            <RefreshCw size={14} /> Check STT
          </button>
        </div>
      </div>

      {window.metakeetDesktop?.isElectron && (
        <div className="info-banner mb-16">
          <Laptop size={15} />
          <span>
            Desktop Mode Active: Press <strong>Ctrl+Shift+Space</strong> from any
            application to focus METAKEET AI dictation, then click{" "}
            <strong>Copy to Clipboard</strong> to paste anywhere.
          </span>
        </div>
      )}

      {error && <div className="error-banner">{error}</div>}
      {feedback && <div className="success-banner">{feedback}</div>}

      <div className="content-card mb-20">
        <div className="vtt-toolbar">
          <input
            type="text"
            className="text-input"
            placeholder="Dictation title (optional)..."
            value={title}
            onChange={(e) => setTitle(e.target.value)}
          />

          <select
            className="select-input"
            value={language}
            onChange={(e) => setLanguage(e.target.value)}
            aria-label="Dictation language"
          >
            <option value="en-US">English (US)</option>
            <option value="en-IN">English (India)</option>
            <option value="en-GB">English (UK)</option>
            <option value="hi-IN">Hindi (India)</option>
          </select>

          {!listening ? (
            <button
              type="button"
              className="primary-button"
              disabled={micRecording}
              onClick={startLiveDictation}
            >
              <Mic size={15} />
              Start Live Dictation
            </button>
          ) : (
            <button
              type="button"
              className="danger-button"
              onClick={stopLiveDictation}
            >
              <Square size={15} />
              Stop Dictation ({seconds}s)
            </button>
          )}

          {!micRecording ? (
            <button
              type="button"
              className="secondary-button"
              disabled={listening || transcribing}
              onClick={startMicToWhisper}
            >
              <Mic size={15} />
              {transcribing ? "Transcribing..." : "Record Mic → Whisper STT"}
            </button>
          ) : (
            <button
              type="button"
              className="danger-button"
              onClick={stopMicToWhisper}
            >
              <Square size={15} />
              Stop & Transcribe ({seconds}s)
            </button>
          )}

          <label className="secondary-button">
            <Upload size={15} />
            {transcribing ? "Transcribing Audio..." : "Transcribe Audio File"}
            <input
              type="file"
              accept="audio/*"
              hidden
              disabled={transcribing}
              onChange={handleAudioUpload}
            />
          </label>
        </div>

        {recordedAudioUrl && (
          <div className="audio-playback-row mb-16">
            <audio controls src={recordedAudioUrl} />
          </div>
        )}

        <div className="mb-16">
          <input
            type="text"
            className="text-input full-width"
            placeholder="Custom Names / Vocabulary Hint for Whisper (e.g., Gaurav, Madhav, METAKEET AI)..."
            value={vocabularyHint}
            onChange={(e) => {
              setVocabularyHint(e.target.value);
              window.localStorage.setItem("metakeet_vtt_vocab", e.target.value);
            }}
          />
        </div>

        <textarea
          rows={7}
          className="dictation-textarea"
          value={interimText ? `${transcriptText} ${interimText}`.trim() : transcriptText}
          onChange={(e) => setTranscriptText(e.target.value)}
          placeholder="Your real-time dictated or transcribed text appears here..."
        />

        <div className="dictation-actions">
          <button
            type="button"
            className="secondary-button"
            onClick={handleCopy}
            disabled={!transcriptText.trim()}
          >
            {copied ? <Check size={14} /> : <Copy size={14} />}
            {copied ? "Copied to Clipboard" : "Copy to Clipboard"}
          </button>

          <button
            type="button"
            className="primary-button"
            onClick={handleSaveNote}
            disabled={!transcriptText.trim()}
          >
            <Save size={14} />
            Save to PostgreSQL
          </button>
        </div>
      </div>

      <div className="content-card">
        <div className="card-heading">
          <div>
            <h3>Saved Voice Dictations ({notes.length})</h3>
            <p>Stored permanently in PostgreSQL voice_notes table</p>
          </div>
        </div>

        {notes.length === 0 ? (
          <EmptyState
            icon={Mic}
            title="No saved dictations yet"
            description="Start live dictation or transcribe an audio file and click Save to PostgreSQL."
          />
        ) : (
          <div className="notes-list">
            {notes.map((n) => (
              <div className="note-card" key={n.id}>
                <div className="note-head">
                  <div>
                    <strong>{n.title}</strong>
                    <span>
                      {n.language} · {new Date(n.createdAt).toLocaleString()}
                    </span>
                  </div>
                  <button
                    type="button"
                    className="icon-btn danger"
                    onClick={() => handleDelete(n.id)}
                    title="Delete voice note"
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
                <p>{n.transcriptText}</p>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
