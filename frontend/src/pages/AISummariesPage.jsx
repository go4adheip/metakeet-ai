import { useMemo, useState } from "react";
import {
  Check,
  CheckSquare,
  Copy,
  Download,
  Edit3,
  Eye,
  FileText,
  GitCompareArrows,
  Mail,
  RefreshCw,
  Save,
  Sparkles,
  Users,
  X,
} from "lucide-react";
import { useApp } from "../context/appContextStore";
import { EmptyState, StatusBadge } from "../components/ui/Common";
import { formatMeetingDate } from "../utils/metrics";

export function AISummariesPage() {
  const {
    meetings,
    selectedMeeting,
    setSelectedMeetingId,
    updateMeetingSummary,
    analyzeAndSyncMeetingSummary,
    syncExtractedActionsToTracker,
    generateEmailForMeeting,
    navigateTo,
  } = useApp();

  const completedMeetings = useMemo(
    () => meetings.filter((m) => m.status !== "Scheduled"),
    [meetings]
  );

  const activeMeeting =
    completedMeetings.find((m) => m.id === selectedMeeting?.id) ||
    completedMeetings[0] ||
    null;

  const [isEditing, setIsEditing] = useState(false);
  const [copied, setCopied] = useState(false);
  const [editDraft, setEditDraft] = useState(null);
  const [analyzing, setAnalyzing] = useState(false);
  const [statusToast, setStatusToast] = useState("");

  const handleAnalyze = async () => {
    if (!activeMeeting) return;
    setAnalyzing(true);
    const result = await analyzeAndSyncMeetingSummary(activeMeeting.id);
    setAnalyzing(false);
    if (result) {
      setStatusToast(
        result.syncedToBackend
          ? `AI Analysis synced via backend (${result.provider}).`
          : `Synthesized locally (${result.provider}).`
      );
      setTimeout(() => setStatusToast(""), 3200);
    }
  };

  const handleSyncActions = () => {
    if (!activeMeeting) return;
    const count = syncExtractedActionsToTracker(activeMeeting.id);
    setStatusToast(
      count > 0
        ? `Added ${count} new action item(s) to Action Items tracker.`
        : "All extracted action items are already synced to Action Items."
    );
    setTimeout(() => setStatusToast(""), 3200);
  };

  const startEditing = () => {
    if (!activeMeeting?.summary) return;
    setEditDraft({
      overview: activeMeeting.summary.overview || "",
      objective: activeMeeting.summary.objective || "",
      keyPointsText: (activeMeeting.summary.keyPoints || []).join("\n"),
      decisionsText: (activeMeeting.summary.decisions || []).join("\n"),
      nextStepsText: (activeMeeting.summary.nextSteps || []).join("\n"),
    });
    setIsEditing(true);
  };

  const saveEdits = () => {
    if (!activeMeeting || !editDraft) return;
    const toLines = (txt) =>
      txt
        .split("\n")
        .map((l) => l.trim())
        .filter(Boolean);

    updateMeetingSummary(activeMeeting.id, {
      ...activeMeeting.summary,
      overview: editDraft.overview.trim(),
      objective: editDraft.objective.trim(),
      keyPoints: toLines(editDraft.keyPointsText),
      decisions: toLines(editDraft.decisionsText),
      nextSteps: toLines(editDraft.nextStepsText),
    });
    setIsEditing(false);
  };

  const copySummaryText = async () => {
    if (!activeMeeting?.summary) return;
    const s = activeMeeting.summary;
    const formatted = [
      `METAKEET AI MEETING REPORT: ${activeMeeting.title}`,
      `Date: ${formatMeetingDate(activeMeeting.date)} | Duration: ${activeMeeting.durationMinutes} min`,
      `Participants: ${activeMeeting.participants.join(", ")}`,
      "",
      `1. MEETING OVERVIEW\n${s.overview}`,
      `2. MEETING OBJECTIVE\n${s.objective}`,
      `3. KEY DISCUSSION POINTS\n${(s.keyPoints || []).map((p) => `- ${p}`).join("\n")}`,
      `4. IMPORTANT DECISIONS\n${(s.decisions || []).map((d) => `- ${d}`).join("\n")}`,
      `5. OPERATIONAL CONTROLS\n${(s.operationalControls || []).map((o) => `- ${o}`).join("\n")}`,
      `6. BUSINESS DEVELOPMENT\n${(s.businessDevelopment || []).map((b) => `- ${b}`).join("\n")}`,
      `7. ISSUES AND CHALLENGES\n${(s.issuesAndChallenges || []).map((i) => `- ${i}`).join("\n")}`,
      `8. AGREED ACTION ITEMS\n${(s.agreedActionItems || [])
        .map((a) => `- ${a.task} (Owner: ${a.owner || "Not specified"}, Deadline: ${a.deadline || "Needs confirmation"})`)
        .join("\n")}`,
      `9. PENDING DISCUSSIONS\n${(s.pendingDiscussions || ["Not specified"]).map((p) => `- ${p}`).join("\n")}`,
      `10. NEXT STEPS\n${(s.nextSteps || []).map((n) => `- ${n}`).join("\n")}`,
    ].join("\n\n");

    try {
      await navigator.clipboard.writeText(formatted);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  };

  const summary = activeMeeting?.summary;

  return (
    <div className="summaries-page">
      <div className="page-heading no-print">
        <div>
          <p className="eyebrow">STRUCTURED INTELLIGENCE REPORTS</p>
          <h1>AI Meeting Summaries</h1>
          <p>
            Ten-section business reports preserving exact figures, dates,
            owners, visual screen observations, and previous-meeting continuity.
          </p>
        </div>

        {activeMeeting && (
          <div className="header-actions">
            <button
              type="button"
              className="secondary-button"
              disabled={analyzing}
              onClick={handleAnalyze}
            >
              <RefreshCw size={15} />
              {analyzing ? "Analyzing..." : "Run AI Analysis"}
            </button>
            <button
              type="button"
              className="secondary-button"
              onClick={handleSyncActions}
              disabled={!summary?.agreedActionItems?.length}
            >
              <CheckSquare size={15} />
              Sync Tasks to Tracker
            </button>
            <button
              type="button"
              className="secondary-button"
              onClick={copySummaryText}
              disabled={!summary}
            >
              {copied ? <Check size={15} /> : <Copy size={15} />}
              {copied ? "Copied" : "Copy Summary"}
            </button>
            <button
              type="button"
              className="secondary-button"
              onClick={() => window.print()}
              disabled={!summary}
            >
              <Download size={15} />
              Download PDF
            </button>
            <button
              type="button"
              className="primary-button"
              onClick={() => generateEmailForMeeting(activeMeeting.id, true)}
            >
              <Mail size={15} />
              Generate Email
            </button>
          </div>
        )}
      </div>

      {completedMeetings.length === 0 ? (
        <div className="content-card">
          <EmptyState
            icon={FileText}
            title="No meeting reports available"
            description="Record a live meeting or enable Demo Mode to view structured AI summaries."
            action={
              <button
                type="button"
                className="primary-button"
                onClick={() => navigateTo("Live Meetings")}
              >
                Go to Live Meetings
              </button>
            }
          />
        </div>
      ) : (
        <div className="split-workspace">
          {/* Meeting Selector Sidebar */}
          <div className="content-card selector-rail no-print">
            <h3>Meetings ({completedMeetings.length})</h3>
            <div className="selector-list">
              {completedMeetings.map((mtg) => (
                <button
                  key={mtg.id}
                  type="button"
                  className={`selector-item ${
                    activeMeeting?.id === mtg.id ? "active" : ""
                  }`}
                  onClick={() => {
                    setSelectedMeetingId(mtg.id);
                    setIsEditing(false);
                  }}
                >
                  <strong>{mtg.title}</strong>
                  <span>
                    {mtg.department} · {formatMeetingDate(mtg.date)}
                  </span>
                </button>
              ))}
            </div>
          </div>

          {/* Main Report Surface */}
          <div className="content-card report-canvas">
            {statusToast && (
              <div className="saved-toast mb-20">
                <Check size={14} /> {statusToast}
              </div>
            )}
            {!summary ? (
              <EmptyState
                icon={Sparkles}
                title="Summary not generated yet"
                description="This meeting only contains raw audio capture. Click Run AI Analysis to generate a structured summary."
                action={
                  <button
                    type="button"
                    className="primary-button"
                    onClick={handleAnalyze}
                  >
                    <Sparkles size={15} />
                    Generate Summary Now
                  </button>
                }
              />
            ) : (
              <>
                <div className="report-header">
                  <div>
                    <div className="report-badges">
                      <StatusBadge label={activeMeeting.department} variant="blue" />
                      <StatusBadge label={activeMeeting.source} variant="neutral" />
                    </div>
                    <h2>{activeMeeting.title}</h2>
                    <p className="report-meta-line">
                      <Users size={13} /> {activeMeeting.participants.join(", ")} ·{" "}
                      {formatMeetingDate(activeMeeting.date)} ·{" "}
                      {activeMeeting.durationMinutes} min
                    </p>
                  </div>

                  {!isEditing ? (
                    <button
                      type="button"
                      className="secondary-button no-print"
                      onClick={startEditing}
                    >
                      <Edit3 size={15} />
                      Edit Summary
                    </button>
                  ) : (
                    <div className="header-actions no-print">
                      <button
                        type="button"
                        className="secondary-button"
                        onClick={() => setIsEditing(false)}
                      >
                        <X size={15} />
                        Cancel
                      </button>
                      <button
                        type="button"
                        className="primary-button"
                        onClick={saveEdits}
                      >
                        <Save size={15} />
                        Save Changes
                      </button>
                    </div>
                  )}
                </div>

                {isEditing && editDraft ? (
                  <div className="summary-editor-form">
                    <label>
                      <span>1. Meeting Overview</span>
                      <textarea
                        rows={3}
                        value={editDraft.overview}
                        onChange={(e) =>
                          setEditDraft({ ...editDraft, overview: e.target.value })
                        }
                      />
                    </label>
                    <label>
                      <span>2. Meeting Objective</span>
                      <textarea
                        rows={2}
                        value={editDraft.objective}
                        onChange={(e) =>
                          setEditDraft({ ...editDraft, objective: e.target.value })
                        }
                      />
                    </label>
                    <label>
                      <span>3. Key Discussion Points (one per line)</span>
                      <textarea
                        rows={4}
                        value={editDraft.keyPointsText}
                        onChange={(e) =>
                          setEditDraft({
                            ...editDraft,
                            keyPointsText: e.target.value,
                          })
                        }
                      />
                    </label>
                    <label>
                      <span>4. Important Decisions (one per line)</span>
                      <textarea
                        rows={3}
                        value={editDraft.decisionsText}
                        onChange={(e) =>
                          setEditDraft({
                            ...editDraft,
                            decisionsText: e.target.value,
                          })
                        }
                      />
                    </label>
                    <label>
                      <span>10. Next Steps (one per line)</span>
                      <textarea
                        rows={3}
                        value={editDraft.nextStepsText}
                        onChange={(e) =>
                          setEditDraft({
                            ...editDraft,
                            nextStepsText: e.target.value,
                          })
                        }
                      />
                    </label>
                  </div>
                ) : (
                  <div className="summary-sections-grid">
                    {/* Combined Multimodal Finding Highlight */}
                    {summary.combinedFindings?.length > 0 && (
                      <div className="summary-block highlight-multimodal full-span">
                        <h4>
                          <Eye size={15} /> Audio + Video Combined Intelligence
                        </h4>
                        {summary.combinedFindings.map((item, idx) => (
                          <div className="multimodal-grid" key={idx}>
                            <div>
                              <span>Audio Finding</span>
                              <p>{item.audioFinding}</p>
                            </div>
                            <div>
                              <span>Visual / Screen Finding</span>
                              <p>{item.visualFinding}</p>
                            </div>
                            <div>
                              <span>Decision</span>
                              <p>{item.decision}</p>
                            </div>
                            <div>
                              <span>Owner & Deadline</span>
                              <p>
                                {item.owner || "Not specified"} ·{" "}
                                {item.deadline || "Needs confirmation"}
                              </p>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}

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
                        {(summary.keyPoints || ["Not specified"]).map((pt, i) => (
                          <li key={i}>{pt}</li>
                        ))}
                      </ul>
                    </div>

                    <div className="summary-block">
                      <h4>4. Important Decisions</h4>
                      <ul>
                        {(summary.decisions || ["Not specified"]).map((d, i) => (
                          <li key={i}>{d}</li>
                        ))}
                      </ul>
                    </div>

                    <div className="summary-block">
                      <h4>5. Operational Controls</h4>
                      <ul>
                        {(summary.operationalControls || ["Not specified"]).map(
                          (o, i) => (
                            <li key={i}>{o}</li>
                          )
                        )}
                      </ul>
                    </div>

                    <div className="summary-block">
                      <h4>6. Business Development</h4>
                      <ul>
                        {(summary.businessDevelopment || ["Not specified"]).map(
                          (b, i) => (
                            <li key={i}>{b}</li>
                          )
                        )}
                      </ul>
                    </div>

                    <div className="summary-block">
                      <h4>7. Issues and Challenges</h4>
                      <ul>
                        {(summary.issuesAndChallenges || ["None identified"]).map(
                          (iss, i) => (
                            <li key={i}>{iss}</li>
                          )
                        )}
                      </ul>
                    </div>

                    <div className="summary-block">
                      <h4>9. Pending Discussions</h4>
                      <ul>
                        {(summary.pendingDiscussions?.length
                          ? summary.pendingDiscussions
                          : ["None pending"]
                        ).map((pd, i) => (
                          <li key={i}>{pd}</li>
                        ))}
                      </ul>
                    </div>

                    <div className="summary-block full-span">
                      <h4>8. Agreed Action Items</h4>
                      <div className="table-responsive">
                        <table className="saas-table">
                          <thead>
                            <tr>
                              <th>Action Item</th>
                              <th>Responsible Owner</th>
                              <th>Deadline</th>
                            </tr>
                          </thead>
                          <tbody>
                            {(summary.agreedActionItems || []).map((act, i) => (
                              <tr key={i}>
                                <td>
                                  <strong>{act.task}</strong>
                                </td>
                                <td>{act.owner || "Not specified"}</td>
                                <td>{act.deadline || "Needs confirmation"}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>

                    <div className="summary-block full-span">
                      <h4>10. Next Steps</h4>
                      <ul>
                        {(summary.nextSteps || ["Needs confirmation"]).map(
                          (ns, i) => (
                            <li key={i}>{ns}</li>
                          )
                        )}
                      </ul>
                    </div>

                    {summary.continuity && (
                      <div className="summary-block highlight-amber full-span">
                        <h4>
                          <GitCompareArrows size={15} /> Continuity from Previous
                          Meetings
                        </h4>
                        <p className="continuity-ref">
                          Baseline:{" "}
                          <strong>{summary.continuity.previousMeetingTitle}</strong>
                        </p>
                        <ul>
                          {summary.continuity.completedSinceLast?.map((c, i) => (
                            <li key={`c-${i}`}>
                              <strong>Completed:</strong> {c}
                            </li>
                          ))}
                          {summary.continuity.delayedFromLast?.map((d, i) => (
                            <li key={`d-${i}`}>
                              <strong>Delayed:</strong> {d}
                            </li>
                          ))}
                          {summary.continuity.repeatedTopics?.map((r, i) => (
                            <li key={`r-${i}`}>
                              <strong>Repeated Discussion:</strong> {r}
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
