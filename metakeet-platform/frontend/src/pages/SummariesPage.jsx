import { useEffect, useState } from "react";
import { Download, FileText, Save, Sparkles } from "lucide-react";
import { platformApi } from "../services/api";
import { EmptyState, StatusBadge } from "../components/ui/Common";

const EMPTY_SUMMARY = {
  overview: "",
  objective: "",
  keyPoints: [],
  decisions: [],
  operationalControls: [],
  businessDevelopment: [],
  issuesAndChallenges: [],
  agreedActionItems: [],
  pendingDiscussions: [],
  nextSteps: [],
  visualObservations: [],
};

export function SummariesPage() {
  const [meetings, setMeetings] = useState([]);
  const [selectedMeetingId, setSelectedMeetingId] = useState("");
  const [summary, setSummary] = useState(null);
  const [editing, setEditing] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [draft, setDraft] = useState({
    overview: "",
    objective: "",
    keyPoints: "",
    decisions: "",
    nextSteps: "",
  });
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
      .then((res) => setSummary(res.meeting?.summary || null))
      .catch(() => setSummary(null));
  }, [selectedMeetingId]);

  const startEditor = () => {
    const s = summary || EMPTY_SUMMARY;
    setDraft({
      overview: s.overview || "",
      objective: s.objective || "",
      keyPoints: (s.keyPoints || []).join("\n"),
      decisions: (s.decisions || []).join("\n"),
      nextSteps: (s.nextSteps || []).join("\n"),
    });
    setEditing(true);
  };

  const handleSave = async () => {
    if (!selectedMeetingId) return;
    setError("");
    const toLines = (v) =>
      v
        .split("\n")
        .map((s) => s.trim())
        .filter(Boolean);

    const payload = {
      ...(summary || EMPTY_SUMMARY),
      overview: draft.overview.trim(),
      objective: draft.objective.trim(),
      keyPoints: toLines(draft.keyPoints),
      decisions: toLines(draft.decisions),
      nextSteps: toLines(draft.nextSteps),
    };

    try {
      const res = await platformApi.saveSummary(selectedMeetingId, payload);
      setSummary(res.summary.summary);
      setEditing(false);
      setFeedback("Meeting summary saved.");
    } catch (err) {
      setError(err.message);
    }
  };

  const handleGenerateAI = async () => {
    if (!selectedMeetingId) return;
    setError("");
    setFeedback("Generating AI Summary with Gemini...");
    setGenerating(true);
    try {
      const res = await platformApi.generateSummary(selectedMeetingId);
      setSummary(res.summary.summary);
      setFeedback(
        `Summary generated via ${res.summary.aiProvider}${
          res.actionItemsCreated ? ` (+${res.actionItemsCreated} action item(s))` : ""
        }.`
      );
    } catch (err) {
      if (err.status === 400) {
        try {
          setFeedback("Transcribing stored recording first and generating AI Summary...");
          const procRes = await platformApi.processMeeting(selectedMeetingId, {
            language: "en-IN",
          });
          const mtgRes = await platformApi.getMeeting(selectedMeetingId);
          if (mtgRes.meeting?.summary) {
            setSummary(mtgRes.meeting.summary);
            setFeedback(
              `Transcribed recording and generated AI Summary${
                procRes.processing?.actionItemsCreated
                  ? ` (+${procRes.processing.actionItemsCreated} action item(s))`
                  : ""
              }.`
            );
          } else {
            setFeedback("");
            setError(
              procRes.processing?.warnings?.join(" ") ||
                "No spoken audio found in stored recording."
            );
          }
        } catch (innerErr) {
          setFeedback("");
          setError(innerErr.message);
        }
      } else {
        setFeedback("");
        setError(err.message);
      }
    } finally {
      setGenerating(false);
    }
  };

  return (
    <div>
      <div className="page-heading no-print">
        <div>
          <p className="eyebrow">MEETING SUMMARIES</p>
          <h1>AI Meeting Summaries</h1>
          <p>
            Structured 10-section executive reports generated from meeting transcripts
            or edited directly by your team.
          </p>
        </div>

        <div className="header-actions">
          <button
            type="button"
            className="secondary-button"
            disabled={!selectedMeetingId || generating}
            onClick={handleGenerateAI}
            title={
              !selectedMeetingId
                ? "Select a meeting first"
                : "Generates an AI summary (transcribes stored recording first if needed)"
            }
          >
            <Sparkles size={14} /> {generating ? "Generating..." : "Generate with LLM"}
          </button>
          <button
            type="button"
            className="secondary-button"
            disabled={!summary}
            onClick={() => window.print()}
            title={summary ? "Print or save summary as PDF" : "Generate or create a summary first"}
          >
            <Download size={14} /> Print / PDF
          </button>
          <button
            type="button"
            className="primary-button"
            disabled={!selectedMeetingId}
            onClick={startEditor}
            title={selectedMeetingId ? "Edit or manually author meeting summary" : "Select a meeting first"}
          >
            Edit / Create Summary
          </button>
        </div>
      </div>

      {error && <div className="error-banner">{error}</div>}
      {feedback && <div className="success-banner">{feedback}</div>}

      {meetings.length === 0 ? (
        <div className="content-card">
          <EmptyState
            icon={FileText}
            title="No meetings available"
            description="Create or record a meeting before generating or authoring a summary."
          />
        </div>
      ) : (
        <div className="content-card">
          <div className="vtt-toolbar no-print">
            <select
              className="select-input"
              value={selectedMeetingId}
              onChange={(e) => {
                setSelectedMeetingId(e.target.value);
                setEditing(false);
              }}
            >
              {meetings.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.title}
                </option>
              ))}
            </select>
            <StatusBadge
              label={summary ? "Summary Saved" : "No Summary Yet"}
              variant={summary ? "success" : "neutral"}
            />
          </div>

          {editing ? (
            <div className="form-stack">
              <label>
                <span>1. Meeting Overview</span>
                <textarea
                  rows={3}
                  value={draft.overview}
                  onChange={(e) => setDraft({ ...draft, overview: e.target.value })}
                />
              </label>
              <label>
                <span>2. Meeting Objective</span>
                <textarea
                  rows={2}
                  value={draft.objective}
                  onChange={(e) => setDraft({ ...draft, objective: e.target.value })}
                />
              </label>
              <label>
                <span>3. Key Discussion Points (one per line)</span>
                <textarea
                  rows={4}
                  value={draft.keyPoints}
                  onChange={(e) => setDraft({ ...draft, keyPoints: e.target.value })}
                />
              </label>
              <label>
                <span>4. Important Decisions (one per line)</span>
                <textarea
                  rows={3}
                  value={draft.decisions}
                  onChange={(e) => setDraft({ ...draft, decisions: e.target.value })}
                />
              </label>
              <label>
                <span>10. Next Steps (one per line)</span>
                <textarea
                  rows={3}
                  value={draft.nextSteps}
                  onChange={(e) => setDraft({ ...draft, nextSteps: e.target.value })}
                />
              </label>
              <div className="header-actions">
                <button
                  type="button"
                  className="secondary-button"
                  onClick={() => setEditing(false)}
                >
                  Cancel
                </button>
                <button type="button" className="primary-button" onClick={handleSave}>
                  <Save size={14} /> Save Summary
                </button>
              </div>
            </div>
          ) : !summary ? (
              <div className="empty-state">
                <EmptyState
                  icon={FileText}
                  title="No summary stored for this meeting"
                  description="Click Generate with LLM to transcribe any stored recording and generate an executive summary, or click Edit / Create Summary to author one manually."
                  action={
                    <div className="header-actions">
                      <button
                        type="button"
                        className="primary-button"
                        disabled={generating}
                        onClick={handleGenerateAI}
                      >
                        <Sparkles size={14} /> {generating ? "Generating..." : "Generate with LLM"}
                      </button>
                      <button
                        type="button"
                        className="secondary-button"
                        onClick={startEditor}
                      >
                        Edit / Create Summary
                      </button>
                    </div>
                  }
                />
              </div>
          ) : (
            <div className="summary-sections-grid">
              <div className="summary-block">
                <h4>1. Meeting Overview</h4>
                <p>{summary.overview || "Not specified"}</p>
              </div>
              <div className="summary-block">
                <h4>2. Meeting Objective</h4>
                <p>{summary.objective || "Not specified"}</p>
              </div>
              <div className="summary-block">
                <h4>3. Key Discussion Points</h4>
                <ul>
                  {(summary.keyPoints?.length ? summary.keyPoints : ["Not specified"]).map(
                    (p, i) => (
                      <li key={i}>{p}</li>
                    )
                  )}
                </ul>
              </div>
              <div className="summary-block">
                <h4>4. Important Decisions</h4>
                <ul>
                  {(summary.decisions?.length ? summary.decisions : ["Not specified"]).map(
                    (d, i) => (
                      <li key={i}>{d}</li>
                    )
                  )}
                </ul>
              </div>
              <div className="summary-block">
                <h4>5. Operational Controls</h4>
                <ul>
                  {(summary.operationalControls?.length
                    ? summary.operationalControls
                    : ["None specified"]
                  ).map((item, i) => (
                    <li key={i}>{typeof item === "string" ? item : item?.description || JSON.stringify(item)}</li>
                  ))}
                </ul>
              </div>
              <div className="summary-block">
                <h4>6. Business Development & Strategy</h4>
                <ul>
                  {(summary.businessDevelopment?.length
                    ? summary.businessDevelopment
                    : ["None specified"]
                  ).map((item, i) => (
                    <li key={i}>{typeof item === "string" ? item : item?.description || JSON.stringify(item)}</li>
                  ))}
                </ul>
              </div>
              <div className="summary-block">
                <h4>7. Issues & Challenges</h4>
                <ul>
                  {(summary.issuesAndChallenges?.length
                    ? summary.issuesAndChallenges
                    : ["None reported"]
                  ).map((item, i) => (
                    <li key={i}>{typeof item === "string" ? item : item?.description || JSON.stringify(item)}</li>
                  ))}
                </ul>
              </div>
              <div className="summary-block">
                <h4>8. Agreed Action Items</h4>
                <ul>
                  {(summary.agreedActionItems?.length
                    ? summary.agreedActionItems
                    : ["None recorded"]
                  ).map((item, i) => (
                    <li key={i}>
                      {typeof item === "string"
                        ? item
                        : [item?.task || item?.title, item?.owner || item?.assignee, item?.deadline]
                            .filter(Boolean)
                            .join(" — ") || JSON.stringify(item)}
                    </li>
                  ))}
                </ul>
              </div>
              <div className="summary-block full-span">
                <h4>9. Pending Discussions</h4>
                <ul>
                  {(summary.pendingDiscussions?.length
                    ? summary.pendingDiscussions
                    : ["None pending"]
                  ).map((item, i) => (
                    <li key={i}>{typeof item === "string" ? item : item?.description || JSON.stringify(item)}</li>
                  ))}
                </ul>
              </div>
              <div className="summary-block full-span">
                <h4>10. Next Steps</h4>
                <ul>
                  {(summary.nextSteps?.length ? summary.nextSteps : ["Needs confirmation"]).map(
                    (n, i) => (
                      <li key={i}>{n}</li>
                    )
                  )}
                </ul>
              </div>
              {summary.visualObservations?.length > 0 && (
                <div className="summary-block full-span">
                  <h4>Visual Observations</h4>
                  <ul>
                    {summary.visualObservations.map((v, i) => (
                      <li key={i}>{typeof v === "string" ? v : v?.description || JSON.stringify(v)}</li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
