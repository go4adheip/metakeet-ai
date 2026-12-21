import { useEffect, useState } from "react";
import { Captions, Copy, Download, Plus, Save, Search, Sparkles, Star } from "lucide-react";
import { platformApi } from "../services/api";
import { EmptyState } from "../components/ui/Common";

export function TranscriptionPage() {
  const [meetings, setMeetings] = useState([]);
  const [selectedMeetingId, setSelectedMeetingId] = useState("");
  const [segments, setSegments] = useState([]);
  const [query, setQuery] = useState("");
  const [speaker, setSpeaker] = useState("");
  const [text, setText] = useState("");
  const [processing, setProcessing] = useState(false);
  const [feedback, setFeedback] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    platformApi
      .listMeetings()
      .then((res) => {
        const list = res.meetings || [];
        setMeetings(list);
        if (list[0]) setSelectedMeetingId(list[0].id);
      })
      .catch((err) => setError(err.message));
  }, []);

  useEffect(() => {
    if (!selectedMeetingId) return;
    platformApi
      .getMeeting(selectedMeetingId)
      .then((res) => setSegments(res.meeting?.transcript || []))
      .catch(() => setSegments([]));
  }, [selectedMeetingId]);

  const addSegment = (e) => {
    e.preventDefault();
    if (!text.trim()) return;
    const now = new Date().toLocaleTimeString([], {
      hour: "2-digit",
      minute: "2-digit",
    });
    setSegments((prev) => [
      ...prev,
      {
        id: `seg_${Date.now()}`,
        time: now,
        speaker: speaker.trim() || "Speaker",
        text: text.trim(),
        important: false,
      },
    ]);
    setText("");
  };

  const toggleHighlight = (id) => {
    setSegments((prev) =>
      prev.map((s) => (s.id === id ? { ...s, important: !s.important } : s))
    );
  };

  const saveTranscript = async () => {
    if (!selectedMeetingId) return;
    setError("");
    try {
      await platformApi.saveTranscript(selectedMeetingId, {
        language: "en-US",
        provider: "manual-or-stt",
        segments,
      });
      setFeedback("Transcript saved to PostgreSQL.");
    } catch (err) {
      setError(err.message);
    }
  };

  const transcribeFromRecording = async () => {
    if (!selectedMeetingId) return;
    setError("");
    setFeedback("Running Faster-Whisper transcription & AI summary on stored recording...");
    setProcessing(true);
    try {
      const res = await platformApi.processMeeting(selectedMeetingId, {
        language: "en-IN",
        forceTranscribe: true,
      });
      const mtgRes = await platformApi.getMeeting(selectedMeetingId);
      setSegments(mtgRes.meeting?.transcript || []);
      const p = res?.processing;
      if (p?.warnings?.length > 0 && p?.noSpeechDetected) {
        setFeedback("");
        setError(p.warnings.join(" "));
      } else {
        setFeedback(
          `Transcribed ${p?.segmentCount || 0} segment(s)${
            p?.summarySaved ? " and generated AI Summary" : ""
          }.`
        );
        if (p?.warnings?.length > 0) {
          setError(p.warnings.join(" "));
        }
      }
    } catch (err) {
      setError(err.message);
      setFeedback("");
    } finally {
      setProcessing(false);
    }
  };

  const filtered = segments.filter((s) => {
    const q = query.trim().toLowerCase();
    if (!q) return true;
    return (
      s.speaker.toLowerCase().includes(q) || s.text.toLowerCase().includes(q)
    );
  });

  const exportTxt = () => {
    const content = segments
      .map((s) => `${s.time} — ${s.speaker}: "${s.text}"`)
      .join("\n");
    const blob = new Blob([content], { type: "text/plain" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `transcript-${selectedMeetingId}.txt`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div>
      <div className="page-heading">
        <div>
          <p className="eyebrow">POSTGRESQL TRANSCRIPTS</p>
          <h1>AI Transcription</h1>
          <p>Speaker-labeled transcripts linked directly to meeting records.</p>
        </div>

        <div className="header-actions">
          <button
            type="button"
            className="secondary-button"
            disabled={!segments.length}
            onClick={() =>
              navigator.clipboard.writeText(
                segments.map((s) => `${s.time} — ${s.speaker}: ${s.text}`).join("\n")
              )
            }
          >
            <Copy size={14} /> Copy
          </button>
          <button
            type="button"
            className="secondary-button"
            disabled={!segments.length}
            onClick={exportTxt}
          >
            <Download size={14} /> Export .TXT
          </button>
          <button
            type="button"
            className="secondary-button"
            disabled={!selectedMeetingId || processing}
            onClick={transcribeFromRecording}
          >
            <Sparkles size={14} />{" "}
            {processing ? "Transcribing..." : "Transcribe Recording (AI)"}
          </button>
          <button
            type="button"
            className="primary-button"
            disabled={!selectedMeetingId}
            onClick={saveTranscript}
          >
            <Save size={14} /> Save Transcript
          </button>
        </div>
      </div>

      {error && <div className="error-banner">{error}</div>}
      {feedback && <div className="success-banner">{feedback}</div>}

      {meetings.length === 0 ? (
        <div className="content-card">
          <EmptyState
            icon={Captions}
            title="No meetings in database"
            description="Create or record a meeting first to attach or transcribe dialogue."
          />
        </div>
      ) : (
        <div className="content-card">
          <div className="vtt-toolbar">
            <select
              className="select-input"
              value={selectedMeetingId}
              onChange={(e) => setSelectedMeetingId(e.target.value)}
            >
              {meetings.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.title}
                </option>
              ))}
            </select>

            <div className="search-box">
              <Search size={14} />
              <input
                type="text"
                placeholder="Search speaker or text..."
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
            </div>
          </div>

          <form className="invite-bar invite-bar-3 mb-16" onSubmit={addSegment}>
            <input
              type="text"
              placeholder="Speaker name"
              value={speaker}
              onChange={(e) => setSpeaker(e.target.value)}
            />
            <input
              type="text"
              placeholder="Statement text..."
              value={text}
              onChange={(e) => setText(e.target.value)}
              required
            />
            <button type="submit" className="secondary-button">
              <Plus size={14} /> Add Line
            </button>
          </form>

          {filtered.length === 0 ? (
            <EmptyState
              icon={Captions}
              title="No transcript statements yet"
              description="Add transcript segments above or transcribe an uploaded recording."
            />
          ) : (
            <div className="notes-list">
              {filtered.map((seg) => (
                <div
                  key={seg.id}
                  className={`transcript-statement ${
                    seg.important ? "is-important" : ""
                  }`}
                >
                  <div className="transcript-statement-top">
                    <span>
                      <strong>{seg.time}</strong> — <strong>{seg.speaker}</strong>
                    </span>
                    <button
                      type="button"
                      className={`star-btn ${seg.important ? "starred" : ""}`}
                      onClick={() => toggleHighlight(seg.id)}
                    >
                      <Star size={13} />
                      {seg.important ? "Highlighted" : "Highlight"}
                    </button>
                  </div>
                  <p>{seg.text}</p>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
