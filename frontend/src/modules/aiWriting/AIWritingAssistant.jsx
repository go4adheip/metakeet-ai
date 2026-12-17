import { useState } from "react";
import { FileText, Sparkles } from "lucide-react";
import { apiClient } from "../../services/api";
import { StatusBadge } from "../../components/ui/Common";
import "../modules.css";

/**
 * Independent AI Writing Module (Frontend).
 * Calls /api/ai-writing/compose cleanly without coupling to email delivery.
 */
export function AIWritingAssistant({ meeting, onApplyDraft }) {
  const [mode, setMode] = useState("follow_up_email");
  const [busy, setBusy] = useState(false);
  const [sourceLabel, setSourceLabel] = useState("Independent Module");

  const handleCompose = async () => {
    if (!meeting) return;
    setBusy(true);
    const keyPoints = meeting.summary?.keyPoints || ["Discussion points pending review."];
    const actionItems = meeting.summary?.agreedActionItems || [];
    const nextSteps = meeting.summary?.nextSteps || ["Review open items in next sync."];

    try {
      const auth = await apiClient.demoLogin("aarav.sharma@vervecloud.in");
      apiClient.setToken(auth.token);
      const res = await apiClient.composeWriting({
        mode,
        meetingTitle: meeting.title,
        keyPoints,
        actionItems,
        nextSteps,
      });
      setSourceLabel("Backend /api/ai-writing/compose");
      onApplyDraft({ subject: res.subject, body: res.content });
    } catch {
      const label =
        mode === "executive_brief"
          ? `Executive Brief: ${meeting.title}`
          : mode === "meeting_minutes"
          ? `Minutes of Meeting: ${meeting.title}`
          : `Meeting Summary and Agreed Action Items — ${meeting.title}`;

      const body = [
        `${label.toUpperCase()}`,
        "",
        "Key Points:",
        ...keyPoints.map((p) => `- ${p}`),
        "",
        "Action Items:",
        ...(actionItems.length
          ? actionItems.map(
              (a) =>
                `- ${a.task} (${a.owner || "Not specified"}, ${
                  a.deadline || "Needs confirmation"
                })`
            )
          : ["- None specified"]),
        "",
        "Next Steps:",
        ...nextSteps.map((n) => `- ${n}`),
      ].join("\n");

      setSourceLabel("Local AI Writing Fallback");
      onApplyDraft({ subject: label, body });
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="vtt-module-card" aria-label="Independent AI Writing Module">
      <div className="vtt-module-header">
        <div>
          <h3>AI Writing Assistant (Independent Module)</h3>
          <p>
            Compose follow-up emails, executive briefs, or formal minutes for
            human review before sending.
          </p>
        </div>
        <StatusBadge label={sourceLabel} variant="blue" />
      </div>

      <div className="vtt-controls-row">
        <select
          className="header-select"
          value={mode}
          onChange={(e) => setMode(e.target.value)}
          aria-label="AI Writing document format"
        >
          <option value="follow_up_email">Follow-Up Email</option>
          <option value="executive_brief">Executive Brief</option>
          <option value="meeting_minutes">Formal Meeting Minutes</option>
        </select>

        <button
          type="button"
          className="primary-button"
          disabled={busy || !meeting}
          onClick={handleCompose}
        >
          <Sparkles size={14} />
          {busy ? "Composing..." : "Compose into Active Draft"}
        </button>

        {meeting && (
          <span className="muted-line">
            <FileText size={13} /> Source: {meeting.title}
          </span>
        )}
      </div>
    </section>
  );
}
