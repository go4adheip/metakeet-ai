import { useEffect, useState } from "react";
import { PenTool, Send, Sparkles } from "lucide-react";
import { platformApi } from "../services/api";
import { EmptyState, StatusBadge } from "../components/ui/Common";

export function AIWriterPage() {
  const [meetings, setMeetings] = useState([]);
  const [meetingId, setMeetingId] = useState("");
  const [mode, setMode] = useState("follow_up_email");
  const [draft, setDraft] = useState({ subject: "", content: "", provider: "" });
  const [feedback, setFeedback] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    platformApi
      .listMeetings()
      .then((res) => {
        const list = res.meetings || [];
        setMeetings(list);
        if (list[0]) setMeetingId(list[0].id);
      })
      .catch((err) => setError(err.message));
  }, []);

  const handleCompose = async () => {
    if (!meetingId) return;
    setError("");
    setFeedback("");
    try {
      const res = await platformApi.composeDocument({ mode, meetingId });
      setDraft(res);
    } catch (err) {
      setError(err.message);
    }
  };

  const sendToEmailCenter = async () => {
    if (!draft.subject || !draft.content) return;
    setError("");
    try {
      await platformApi.createEmailDraft({
        meetingId: meetingId || null,
        subject: draft.subject,
        body: draft.content,
        recipients: [],
      });
      setFeedback("Saved draft to Email Center (PostgreSQL email_drafts).");
    } catch (err) {
      setError(err.message);
    }
  };

  return (
    <div>
      <div className="page-heading">
        <div>
          <p className="eyebrow">INDEPENDENT COMPOSITION ENGINE</p>
          <h1>AI Writer</h1>
          <p>
            Compose follow-up emails, executive briefs, and minutes strictly from
            stored PostgreSQL meeting records.
          </p>
        </div>
      </div>

      {error && <div className="error-banner">{error}</div>}
      {feedback && <div className="success-banner">{feedback}</div>}

      {meetings.length === 0 ? (
        <div className="content-card">
          <EmptyState
            icon={PenTool}
            title="No meetings available to compose from"
            description="Create or record a meeting first."
          />
        </div>
      ) : (
        <div className="content-card form-stack">
          <div className="vtt-toolbar">
            <select
              className="select-input"
              value={meetingId}
              onChange={(e) => setMeetingId(e.target.value)}
            >
              {meetings.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.title}
                </option>
              ))}
            </select>

            <select
              className="select-input"
              value={mode}
              onChange={(e) => setMode(e.target.value)}
            >
              <option value="follow_up_email">Follow-Up Email</option>
              <option value="executive_brief">Executive Brief</option>
              <option value="meeting_minutes">Meeting Minutes</option>
            </select>

            <button type="button" className="primary-button" onClick={handleCompose}>
              <Sparkles size={14} /> Compose Draft
            </button>

            {draft.provider && <StatusBadge label={draft.provider} variant="blue" />}
          </div>

          <label>
            <span>Subject</span>
            <input
              type="text"
              value={draft.subject}
              onChange={(e) => setDraft({ ...draft, subject: e.target.value })}
            />
          </label>
          <label>
            <span>Body</span>
            <textarea
              rows={12}
              value={draft.content}
              onChange={(e) => setDraft({ ...draft, content: e.target.value })}
            />
          </label>

          <div>
            <button
              type="button"
              className="secondary-button"
              disabled={!draft.content}
              onClick={sendToEmailCenter}
            >
              <Send size={14} /> Save Draft to Email Center
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
