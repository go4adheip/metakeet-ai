import { useMemo, useState } from "react";
import {
  Captions,
  Check,
  Copy,
  Download,
  Search,
  Star,
} from "lucide-react";
import { useApp } from "../context/appContextStore";
import { EmptyState, StatusBadge } from "../components/ui/Common";
import { VoiceToTextPanel } from "../modules/voiceToText/VoiceToTextPanel";
import { formatMeetingDate } from "../utils/metrics";

export function TranscriptsPage() {
  const {
    meetings,
    selectedMeeting,
    setSelectedMeetingId,
    toggleTranscriptHighlight,
    navigateTo,
  } = useApp();

  const meetingsWithTranscripts = useMemo(
    () => meetings.filter((m) => m.status !== "Scheduled"),
    [meetings]
  );

  const activeMeeting =
    meetingsWithTranscripts.find((m) => m.id === selectedMeeting?.id) ||
    meetingsWithTranscripts[0] ||
    null;

  const [transcriptQuery, setTranscriptQuery] = useState("");
  const [importantOnly, setImportantOnly] = useState(false);
  const [copied, setCopied] = useState(false);

  const lines = useMemo(() => {
    const raw = activeMeeting?.transcriptPreview || [];
    const q = transcriptQuery.trim().toLowerCase();
    return raw.filter((line) => {
      if (importantOnly && !line.important) return false;
      if (!q) return true;
      return (
        line.speaker.toLowerCase().includes(q) ||
        line.text.toLowerCase().includes(q) ||
        line.time.toLowerCase().includes(q)
      );
    });
  }, [activeMeeting, transcriptQuery, importantOnly]);

  const formatPlainTranscript = () => {
    if (!activeMeeting) return "";
    return (activeMeeting.transcriptPreview || [])
      .map((l) => `${l.time} — ${l.speaker}:\n"${l.text}"`)
      .join("\n\n");
  };

  const handleCopy = async () => {
    const text = formatPlainTranscript();
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  };

  const handleExport = () => {
    const text = formatPlainTranscript();
    if (!text || !activeMeeting) return;
    const blob = new Blob([text], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `${activeMeeting.title.replace(/\s+/g, "-")}-Transcript.txt`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  return (
    <div className="transcripts-page">
      <div className="page-heading">
        <div>
          <p className="eyebrow">SPEAKER-LABELED CONVERSATION ARCHIVE</p>
          <h1>Transcripts</h1>
          <p>
            Searchable, timestamped transcripts with speaker identification and
            important statement highlighting.
          </p>
        </div>

        <div className="header-actions">
          <button
            type="button"
            className="secondary-button"
            onClick={handleCopy}
            disabled={!activeMeeting?.transcriptPreview?.length}
          >
            {copied ? <Check size={15} /> : <Copy size={15} />}
            {copied ? "Copied" : "Copy Transcript"}
          </button>
          <button
            type="button"
            className="primary-button"
            onClick={handleExport}
            disabled={!activeMeeting?.transcriptPreview?.length}
          >
            <Download size={15} />
            Export .TXT
          </button>
        </div>
      </div>

      <VoiceToTextPanel />

      {meetingsWithTranscripts.length === 0 ? (
        <div className="content-card">
          <EmptyState
            icon={Captions}
            title="No transcripts available"
            description="Run a Demo Simulation or connect Faster-Whisper in upcoming backend phases."
            action={
              <button
                type="button"
                className="primary-button"
                onClick={() => navigateTo("Live Meetings")}
              >
                Open Live Meetings
              </button>
            }
          />
        </div>
      ) : (
        <div className="split-workspace">
          <div className="content-card selector-rail">
            <h3>Meetings ({meetingsWithTranscripts.length})</h3>
            <div className="selector-list">
              {meetingsWithTranscripts.map((mtg) => (
                <button
                  key={mtg.id}
                  type="button"
                  className={`selector-item ${
                    activeMeeting?.id === mtg.id ? "active" : ""
                  }`}
                  onClick={() => setSelectedMeetingId(mtg.id)}
                >
                  <strong>{mtg.title}</strong>
                  <span>
                    {mtg.transcriptPreview?.length || 0} statements ·{" "}
                    {formatMeetingDate(mtg.date)}
                  </span>
                </button>
              ))}
            </div>
          </div>

          <div className="content-card report-canvas">
            <div className="transcript-toolbar">
              <div className="search-box wide">
                <Search size={15} />
                <input
                  type="text"
                  placeholder="Search speaker or spoken text..."
                  value={transcriptQuery}
                  onChange={(e) => setTranscriptQuery(e.target.value)}
                />
              </div>

              <button
                type="button"
                className={`secondary-button ${
                  importantOnly ? "active-filter-btn" : ""
                }`}
                onClick={() => setImportantOnly((prev) => !prev)}
              >
                <Star size={14} />
                {importantOnly ? "Showing Highlighted Only" : "Important Only"}
              </button>
            </div>

            {!activeMeeting?.transcriptPreview?.length ? (
              <EmptyState
                icon={Captions}
                title="Transcript not yet processed"
                description="Local microphone recordings require the Phase 4 Faster-Whisper transcription service."
              />
            ) : lines.length === 0 ? (
              <EmptyState
                icon={Search}
                title="No matching statements"
                description="Try clearing your search or disabling the Important Only filter."
              />
            ) : (
              <div className="transcript-reader">
                <div className="transcript-reader-header">
                  <strong>{activeMeeting.title}</strong>
                  <StatusBadge label={activeMeeting.source} variant="neutral" />
                </div>

                {lines.map((line) => (
                  <div
                    key={line.id}
                    className={`transcript-statement ${
                      line.important ? "is-important" : ""
                    }`}
                  >
                    <div className="transcript-statement-top">
                      <div>
                        <span className="transcript-time">{line.time}</span>
                        <span className="transcript-dash"> — </span>
                        <strong>{line.speaker}</strong>
                      </div>
                      <button
                        type="button"
                        className={`star-btn ${line.important ? "starred" : ""}`}
                        onClick={() =>
                          toggleTranscriptHighlight(activeMeeting.id, line.id)
                        }
                        title="Toggle important statement highlight"
                      >
                        <Star size={14} />
                        {line.important ? "Highlighted" : "Highlight"}
                      </button>
                    </div>
                    <p>&ldquo;{line.text}&rdquo;</p>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
