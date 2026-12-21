import { useCallback, useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import {
  ArrowLeft,
  Calendar,
  Captions,
  Check,
  CheckSquare,
  Clock,
  Copy,
  Download,
  FileText,
  Mail,
  Plus,
  Save,
  Search,
  Send,
  Sparkles,
  Star,
  Trash2,
  Users,
  Video,
  X,
} from "lucide-react";
import { platformApi } from "../services/api";
import { usePlatform } from "../context/platformStore";
import { EmptyState, StatusBadge } from "../components/ui/Common";

const STATUSES = ["Pending", "In Progress", "Overdue", "Completed", "Cancelled"];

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

function formatDateInput(iso) {
  if (!iso) return "";
  try {
    return new Date(iso).toISOString().slice(0, 10);
  } catch {
    return "";
  }
}

function toDeadlineIso(dateStr) {
  if (!dateStr) return null;
  return `${dateStr}T12:00:00.000Z`;
}

function formatListItem(item) {
  if (typeof item === "string") return item;
  return (
    [item?.task || item?.title, item?.owner || item?.assignee, item?.deadline]
      .filter(Boolean)
      .join(" — ") ||
    item?.description ||
    JSON.stringify(item)
  );
}

export function MeetingDetailPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { user } = usePlatform();

  const [meeting, setMeeting] = useState(null);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState("summary"); // summary | transcript | actions | emails | media
  const [busy, setBusy] = useState("");
  const [feedback, setFeedback] = useState("");
  const [error, setError] = useState("");

  // Summary state
  const [editingSummary, setEditingSummary] = useState(false);
  const [summaryDraft, setSummaryDraft] = useState({
    overview: "",
    objective: "",
    keyPoints: "",
    decisions: "",
    nextSteps: "",
  });

  // Transcript state
  const [segments, setSegments] = useState([]);
  const [transcriptQuery, setTranscriptQuery] = useState("");
  const [newSpeaker, setNewSpeaker] = useState("");
  const [newLineText, setNewLineText] = useState("");

  // Action items state
  const [actionItems, setActionItems] = useState([]);
  const [taskForm, setTaskForm] = useState({
    title: "",
    assigneeName: "",
    priority: "Medium",
    deadlineDate: "",
  });

  // Email drafts state
  const [emailDrafts, setEmailDrafts] = useState([]);
  const [selectedDraftId, setSelectedDraftId] = useState("");
  const [recipientInput, setRecipientInput] = useState("");
  const [confirmProvider, setConfirmProvider] = useState(null);

  const loadMeeting = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const res = await platformApi.getMeeting(id);
      const m = res.meeting;
      setMeeting(m);
      setSegments(Array.isArray(m?.transcript) ? m.transcript : []);
      setActionItems(Array.isArray(m?.actionItems) ? m.actionItems : []);
      const drafts = Array.isArray(m?.emailDrafts) ? m.emailDrafts : [];
      setEmailDrafts(drafts);
      setSelectedDraftId((prev) =>
        drafts.some((d) => d.id === prev) ? prev : drafts[0]?.id || ""
      );
    } catch (err) {
      setError(err.message || "Unable to load meeting details.");
      setMeeting(null);
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    const timer = setTimeout(() => {
      loadMeeting();
    }, 0);
    return () => clearTimeout(timer);
  }, [loadMeeting]);

  const handleRunPipeline = async () => {
    setBusy("pipeline");
    setError("");
    setFeedback("Running transcription and AI summary pipeline...");
    try {
      const res = await platformApi.processMeeting(id, {
        language: "en-IN",
        forceTranscribe: false,
      });
      await loadMeeting();
      const p = res?.processing;
      setFeedback(
        `Processing complete: ${p?.segmentCount || 0} segment(s)${
          p?.summarySaved ? ", summary updated" : ""
        }${p?.actionItemsCreated ? `, +${p.actionItemsCreated} action item(s)` : ""}.`
      );
    } catch (err) {
      setFeedback("");
      setError(err.message);
    } finally {
      setBusy("");
    }
  };

  const handleGenerateSummary = async () => {
    setBusy("summary");
    setError("");
    setFeedback("Generating AI summary...");
    try {
      const res = await platformApi.generateSummary(id);
      setMeeting((prev) => (prev ? { ...prev, summary: res.summary.summary } : prev));
      setFeedback(
        `Summary generated via ${res.summary.aiProvider}${
          res.actionItemsCreated ? ` (+${res.actionItemsCreated} action item(s))` : ""
        }.`
      );
      if (res.actionItemsCreated) await loadMeeting();
    } catch (err) {
      setFeedback("");
      setError(err.message);
    } finally {
      setBusy("");
    }
  };

  const startSummaryEdit = () => {
    const s = meeting?.summary || EMPTY_SUMMARY;
    setSummaryDraft({
      overview: s.overview || "",
      objective: s.objective || "",
      keyPoints: (s.keyPoints || []).join("\n"),
      decisions: (s.decisions || []).join("\n"),
      nextSteps: (s.nextSteps || []).join("\n"),
    });
    setEditingSummary(true);
  };

  const saveSummaryEdit = async () => {
    setError("");
    const toLines = (v) =>
      v
        .split("\n")
        .map((s) => s.trim())
        .filter(Boolean);
    const payload = {
      ...(meeting?.summary || EMPTY_SUMMARY),
      overview: summaryDraft.overview.trim(),
      objective: summaryDraft.objective.trim(),
      keyPoints: toLines(summaryDraft.keyPoints),
      decisions: toLines(summaryDraft.decisions),
      nextSteps: toLines(summaryDraft.nextSteps),
    };
    try {
      const res = await platformApi.saveSummary(id, payload);
      setMeeting((prev) => (prev ? { ...prev, summary: res.summary.summary } : prev));
      setEditingSummary(false);
      setFeedback("Meeting summary saved.");
    } catch (err) {
      setError(err.message);
    }
  };

  const addTranscriptSegment = (e) => {
    e.preventDefault();
    if (!newLineText.trim()) return;
    const now = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
    setSegments((prev) => [
      ...prev,
      {
        id: `seg_${Date.now()}`,
        time: now,
        speaker: newSpeaker.trim() || "Speaker",
        text: newLineText.trim(),
        important: false,
      },
    ]);
    setNewLineText("");
  };

  const saveTranscript = async () => {
    setError("");
    try {
      await platformApi.saveTranscript(id, {
        language: "en-IN",
        provider: "manual-or-stt",
        segments,
      });
      setFeedback("Transcript saved.");
    } catch (err) {
      setError(err.message);
    }
  };

  const exportTranscriptTxt = () => {
    const content = segments
      .map((s) => `${s.time} — ${s.speaker}: "${s.text}"`)
      .join("\n");
    const blob = new Blob([content], { type: "text/plain" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `transcript-${id}.txt`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const addMeetingTask = async (e) => {
    e.preventDefault();
    if (!taskForm.title.trim()) return;
    setError("");
    try {
      const res = await platformApi.createActionItem({
        title: taskForm.title.trim(),
        assigneeName: taskForm.assigneeName.trim() || "Not specified",
        meetingId: id,
        priority: taskForm.priority,
        status: "Pending",
        deadlineAt: toDeadlineIso(taskForm.deadlineDate),
      });
      setActionItems((prev) => [res.actionItem, ...prev]);
      setTaskForm({ title: "", assigneeName: "", priority: "Medium", deadlineDate: "" });
      setFeedback("Action item linked to this meeting.");
    } catch (err) {
      setError(err.message);
    }
  };

  const updateTask = async (taskId, patch) => {
    setError("");
    try {
      const res = await platformApi.updateActionItem(taskId, patch);
      setActionItems((prev) => prev.map((it) => (it.id === taskId ? res.actionItem : it)));
    } catch (err) {
      setError(err.message);
    }
  };

  const deleteTask = async (taskId) => {
    setError("");
    try {
      await platformApi.deleteActionItem(taskId);
      setActionItems((prev) => prev.filter((it) => it.id !== taskId));
    } catch (err) {
      setError(err.message);
    }
  };

  const composeFollowUpDraft = async () => {
    setBusy("draft");
    setError("");
    setFeedback("Composing follow-up email draft...");
    try {
      const composed = await platformApi.composeDocument({
        mode: "follow_up_email",
        meetingId: id,
      });
      const created = await platformApi.createEmailDraft({
        meetingId: id,
        subject: composed.subject || `Follow-up: ${meeting?.title || "Meeting"}`,
        body:
          composed.content ||
          `Dear Team,\n\nPlease find the meeting notes attached.\n\nRegards,\n${user?.name || "Team"}`,
        recipients: [],
      });
      setEmailDrafts((prev) => [created.draft, ...prev]);
      setSelectedDraftId(created.draft.id);
      setActiveTab("emails");
      setFeedback("Follow-up email draft prepared. Review recipients before sending.");
    } catch (err) {
      setFeedback("");
      setError(err.message);
    } finally {
      setBusy("");
    }
  };

  const activeDraft = emailDrafts.find((d) => d.id === selectedDraftId) || null;
  const isDraftSent = Boolean(
    activeDraft?.sentAt ||
      activeDraft?.automationStatus === "sent" ||
      String(activeDraft?.status || "").startsWith("Sent via")
  );

  const patchLocalDraft = (patch) => {
    if (!activeDraft) return;
    setEmailDrafts((prev) =>
      prev.map((d) => (d.id === activeDraft.id ? { ...d, ...patch } : d))
    );
  };

  const saveActiveDraft = async () => {
    if (!activeDraft || isDraftSent) return;
    setError("");
    try {
      const res = await platformApi.updateEmailDraft(activeDraft.id, {
        subject: activeDraft.subject,
        body: activeDraft.body,
        recipients: activeDraft.recipients || [],
      });
      patchLocalDraft(res.draft);
      setFeedback("Email draft saved.");
    } catch (err) {
      setError(err.message);
    }
  };

  const sendActiveDraft = async () => {
    if (!activeDraft || !confirmProvider) return;
    setError("");
    try {
      if (!isDraftSent) {
        await platformApi.updateEmailDraft(activeDraft.id, {
          subject: activeDraft.subject,
          body: activeDraft.body,
          recipients: activeDraft.recipients || [],
        });
      }
      const res = await platformApi.sendEmailDraft(activeDraft.id, {
        provider: confirmProvider,
        explicitApproval: true,
      });
      patchLocalDraft(res.draft);
      setFeedback(`Email delivered via ${confirmProvider}.`);
      setConfirmProvider(null);
    } catch (err) {
      setError(err.message);
      setConfirmProvider(null);
    }
  };

  if (loading) {
    return (
      <div className="content-card">
        <h3>Loading meeting workspace...</h3>
        <p className="muted mt-16">Fetching summary, transcript, tasks, drafts, and recordings.</p>
      </div>
    );
  }

  if (!meeting) {
    return (
      <div className="content-card">
        <EmptyState
          icon={FileText}
          title="Meeting not found"
          description={error || "This meeting may have been deleted or belongs to another workspace."}
          action={
            <button
              type="button"
              className="secondary-button"
              onClick={() => navigate("/meeting-memory")}
            >
              <ArrowLeft size={14} /> Back to Meeting Memory
            </button>
          }
        />
      </div>
    );
  }

  const summary = meeting.summary || null;
  const recordings = Array.isArray(meeting.recordings) ? meeting.recordings : [];
  const participants = Array.isArray(meeting.participants) ? meeting.participants : [];
  const filteredSegments = segments.filter((s) => {
    const q = transcriptQuery.trim().toLowerCase();
    if (!q) return true;
    return (
      String(s.speaker || "").toLowerCase().includes(q) ||
      String(s.text || "").toLowerCase().includes(q)
    );
  });

  return (
    <div>
      <button
        type="button"
        className="text-button mb-12 no-print"
        onClick={() => navigate("/meeting-memory")}
      >
        <ArrowLeft size={14} /> Back to Meeting Memory
      </button>

      <div className="page-heading">
        <div>
          <p className="eyebrow">UNIFIED MEETING WORKSPACE</p>
          <h1>{meeting.title}</h1>
          <div className="meeting-meta-row">
            <StatusBadge
              label={meeting.status}
              variant={meeting.status === "Completed" ? "success" : "blue"}
            />
            <span className="meta-chip">
              <Calendar size={13} />
              {new Date(meeting.date).toLocaleString()}
            </span>
            <span className="meta-chip">
              <Clock size={13} />
              {meeting.durationMinutes} min
            </span>
            <span className="meta-chip">
              <Users size={13} />
              {participants.length} participant{participants.length === 1 ? "" : "s"}
            </span>
            {meeting.project && <StatusBadge label={meeting.project} variant="neutral" />}
            {meeting.department && <StatusBadge label={meeting.department} variant="neutral" />}
          </div>
        </div>

        <div className="header-actions no-print">
          <button
            type="button"
            className="secondary-button"
            disabled={busy === "pipeline"}
            onClick={handleRunPipeline}
          >
            <Sparkles size={14} />
            {busy === "pipeline" ? "Processing..." : "Process AI"}
          </button>
          <button
            type="button"
            className="secondary-button"
            disabled={!summary}
            onClick={() => window.print()}
          >
            <Download size={14} /> Print / PDF
          </button>
          <button
            type="button"
            className="primary-button"
            disabled={busy === "draft"}
            onClick={composeFollowUpDraft}
          >
            <Mail size={14} />
            {busy === "draft" ? "Composing..." : "Draft Follow-Up"}
          </button>
        </div>
      </div>

      {error && <div className="error-banner">{error}</div>}
      {feedback && <div className="success-banner">{feedback}</div>}

      <div className="detail-tabs-bar no-print" role="tablist" aria-label="Meeting sections">
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "summary"}
          className={`detail-tab ${activeTab === "summary" ? "active" : ""}`}
          onClick={() => setActiveTab("summary")}
        >
          <FileText size={14} /> Summary &amp; MOM
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "transcript"}
          className={`detail-tab ${activeTab === "transcript" ? "active" : ""}`}
          onClick={() => setActiveTab("transcript")}
        >
          <Captions size={14} /> Transcript ({segments.length})
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "actions"}
          className={`detail-tab ${activeTab === "actions" ? "active" : ""}`}
          onClick={() => setActiveTab("actions")}
        >
          <CheckSquare size={14} /> Action Items ({actionItems.length})
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "emails"}
          className={`detail-tab ${activeTab === "emails" ? "active" : ""}`}
          onClick={() => setActiveTab("emails")}
        >
          <Mail size={14} /> Email Drafts ({emailDrafts.length})
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "media"}
          className={`detail-tab ${activeTab === "media" ? "active" : ""}`}
          onClick={() => setActiveTab("media")}
        >
          <Video size={14} /> Recordings ({recordings.length})
        </button>
      </div>

      {activeTab === "summary" && (
        <div className="content-card">
          <div className="card-heading no-print">
            <div>
              <h3>Executive Summary (MOM)</h3>
              <p>Structured 10-section report linked directly to this meeting</p>
            </div>
            <div className="header-actions">
              <button
                type="button"
                className="secondary-button"
                disabled={busy === "summary"}
                onClick={handleGenerateSummary}
              >
                <Sparkles size={14} />
                {busy === "summary" ? "Generating..." : "Generate with LLM"}
              </button>
              {!editingSummary && (
                <button type="button" className="primary-button" onClick={startSummaryEdit}>
                  Edit Summary
                </button>
              )}
            </div>
          </div>

          {editingSummary ? (
            <div className="form-stack">
              <label>
                <span>1. Meeting Overview</span>
                <textarea
                  rows={3}
                  value={summaryDraft.overview}
                  onChange={(e) => setSummaryDraft({ ...summaryDraft, overview: e.target.value })}
                />
              </label>
              <label>
                <span>2. Meeting Objective</span>
                <textarea
                  rows={2}
                  value={summaryDraft.objective}
                  onChange={(e) => setSummaryDraft({ ...summaryDraft, objective: e.target.value })}
                />
              </label>
              <label>
                <span>3. Key Discussion Points (one per line)</span>
                <textarea
                  rows={4}
                  value={summaryDraft.keyPoints}
                  onChange={(e) => setSummaryDraft({ ...summaryDraft, keyPoints: e.target.value })}
                />
              </label>
              <label>
                <span>4. Important Decisions (one per line)</span>
                <textarea
                  rows={3}
                  value={summaryDraft.decisions}
                  onChange={(e) => setSummaryDraft({ ...summaryDraft, decisions: e.target.value })}
                />
              </label>
              <label>
                <span>10. Next Steps (one per line)</span>
                <textarea
                  rows={3}
                  value={summaryDraft.nextSteps}
                  onChange={(e) => setSummaryDraft({ ...summaryDraft, nextSteps: e.target.value })}
                />
              </label>
              <div className="header-actions">
                <button
                  type="button"
                  className="secondary-button"
                  onClick={() => setEditingSummary(false)}
                >
                  Cancel
                </button>
                <button type="button" className="primary-button" onClick={saveSummaryEdit}>
                  <Save size={14} /> Save Summary
                </button>
              </div>
            </div>
          ) : !summary ? (
            <EmptyState
              icon={FileText}
              title="No summary generated yet"
              description="Click Generate with LLM to create an executive MOM from this meeting's transcript, or Edit Summary manually."
            />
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
                  {(summary.keyPoints?.length ? summary.keyPoints : ["Not specified"]).map((p, i) => (
                    <li key={i}>{p}</li>
                  ))}
                </ul>
              </div>
              <div className="summary-block">
                <h4>4. Important Decisions</h4>
                <ul>
                  {(summary.decisions?.length ? summary.decisions : ["Not specified"]).map((d, i) => (
                    <li key={i}>{d}</li>
                  ))}
                </ul>
              </div>
              <div className="summary-block">
                <h4>5. Operational Controls</h4>
                <ul>
                  {(summary.operationalControls?.length
                    ? summary.operationalControls
                    : ["None specified"]
                  ).map((item, i) => (
                    <li key={i}>{formatListItem(item)}</li>
                  ))}
                </ul>
              </div>
              <div className="summary-block">
                <h4>6. Business Development &amp; Strategy</h4>
                <ul>
                  {(summary.businessDevelopment?.length
                    ? summary.businessDevelopment
                    : ["None specified"]
                  ).map((item, i) => (
                    <li key={i}>{formatListItem(item)}</li>
                  ))}
                </ul>
              </div>
              <div className="summary-block">
                <h4>7. Issues &amp; Challenges</h4>
                <ul>
                  {(summary.issuesAndChallenges?.length
                    ? summary.issuesAndChallenges
                    : ["None reported"]
                  ).map((item, i) => (
                    <li key={i}>{formatListItem(item)}</li>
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
                    <li key={i}>{formatListItem(item)}</li>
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
                    <li key={i}>{formatListItem(item)}</li>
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
                      <li key={i}>{formatListItem(v)}</li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {activeTab === "transcript" && (
        <div className="content-card">
          <div className="vtt-toolbar">
            <div className="search-box">
              <Search size={14} />
              <input
                type="text"
                placeholder="Search speaker or text..."
                value={transcriptQuery}
                onChange={(e) => setTranscriptQuery(e.target.value)}
              />
            </div>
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
              onClick={exportTranscriptTxt}
            >
              <Download size={14} /> Export .TXT
            </button>
            <button type="button" className="primary-button" onClick={saveTranscript}>
              <Save size={14} /> Save Transcript
            </button>
          </div>

          <form className="invite-bar invite-bar-3 mb-16" onSubmit={addTranscriptSegment}>
            <input
              type="text"
              placeholder="Speaker name"
              value={newSpeaker}
              onChange={(e) => setNewSpeaker(e.target.value)}
            />
            <input
              type="text"
              placeholder="Add transcript statement..."
              value={newLineText}
              onChange={(e) => setNewLineText(e.target.value)}
              required
            />
            <button type="submit" className="secondary-button">
              <Plus size={14} /> Add Line
            </button>
          </form>

          {filteredSegments.length === 0 ? (
            <EmptyState
              icon={Captions}
              title="No transcript segments yet"
              description="Run Process AI above if a recording is attached, or add lines manually."
            />
          ) : (
            <div className="notes-list">
              {filteredSegments.map((seg) => (
                <div
                  key={seg.id}
                  className={`transcript-statement ${seg.important ? "is-important" : ""}`}
                >
                  <div className="transcript-statement-top">
                    <span>
                      <strong>{seg.time}</strong> — <strong>{seg.speaker}</strong>
                    </span>
                    <button
                      type="button"
                      className={`star-btn ${seg.important ? "starred" : ""}`}
                      onClick={() =>
                        setSegments((prev) =>
                          prev.map((s) =>
                            s.id === seg.id ? { ...s, important: !s.important } : s
                          )
                        )
                      }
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

      {activeTab === "actions" && (
        <div className="content-card">
          <form className="invite-bar invite-bar-5 mb-20" onSubmit={addMeetingTask}>
            <input
              type="text"
              required
              placeholder="Add action item for this meeting..."
              value={taskForm.title}
              onChange={(e) => setTaskForm({ ...taskForm, title: e.target.value })}
            />
            <input
              type="text"
              placeholder="Owner..."
              value={taskForm.assigneeName}
              onChange={(e) => setTaskForm({ ...taskForm, assigneeName: e.target.value })}
            />
            <input
              type="date"
              aria-label="Due date"
              value={taskForm.deadlineDate}
              onChange={(e) => setTaskForm({ ...taskForm, deadlineDate: e.target.value })}
            />
            <select
              value={taskForm.priority}
              onChange={(e) => setTaskForm({ ...taskForm, priority: e.target.value })}
            >
              <option value="High">High</option>
              <option value="Medium">Medium</option>
              <option value="Low">Low</option>
            </select>
            <button type="submit" className="primary-button">
              <Plus size={14} /> Add Task
            </button>
          </form>

          {actionItems.length === 0 ? (
            <EmptyState
              icon={CheckSquare}
              title="No action items linked yet"
              description="Add a task above or generate a summary to extract agreed action items."
            />
          ) : (
            <div className="table-responsive">
              <table className="saas-table">
                <thead>
                  <tr>
                    <th>Task</th>
                    <th>Owner</th>
                    <th>Due Date</th>
                    <th>Priority</th>
                    <th>Status</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {actionItems.map((item) => (
                    <tr key={item.id}>
                      <td>
                        <strong>{item.title}</strong>
                      </td>
                      <td>{item.assigneeName}</td>
                      <td>
                        <input
                          type="date"
                          className={`date-inline-input ${item.isOverdue ? "is-overdue" : ""}`}
                          value={formatDateInput(item.deadlineAt)}
                          onChange={(e) =>
                            updateTask(item.id, { deadlineAt: toDeadlineIso(e.target.value) })
                          }
                        />
                      </td>
                      <td>
                        <StatusBadge
                          label={item.priority}
                          variant={item.priority === "High" ? "danger" : "neutral"}
                        />
                      </td>
                      <td>
                        <select
                          className="select-input"
                          value={item.status}
                          onChange={(e) => updateTask(item.id, { status: e.target.value })}
                        >
                          {STATUSES.map((s) => (
                            <option key={s} value={s}>
                              {s}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td>
                        <div className="row-icon-actions">
                          <button
                            type="button"
                            className="icon-btn"
                            onClick={() =>
                              updateTask(item.id, {
                                status: item.status === "Completed" ? "Pending" : "Completed",
                              })
                            }
                            title="Toggle completed"
                          >
                            <Check size={14} />
                          </button>
                          <button
                            type="button"
                            className="icon-btn danger"
                            onClick={() => deleteTask(item.id)}
                            title="Delete task"
                          >
                            <Trash2 size={14} />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {activeTab === "emails" && (
        <div>
          {emailDrafts.length === 0 ? (
            <div className="content-card">
              <EmptyState
                icon={Mail}
                title="No follow-up drafts for this meeting"
                description="Click Draft Follow-Up to generate an editable email draft using this meeting's summary and tasks."
                action={
                  <button
                    type="button"
                    className="primary-button"
                    disabled={busy === "draft"}
                    onClick={composeFollowUpDraft}
                  >
                    <Sparkles size={14} /> Compose Follow-Up Draft
                  </button>
                }
              />
            </div>
          ) : (
            <div className="split-workspace">
              <div className="content-card selector-rail">
                <h3>Drafts ({emailDrafts.length})</h3>
                <div className="selector-list">
                  {emailDrafts.map((d) => (
                    <button
                      key={d.id}
                      type="button"
                      className={`selector-item ${activeDraft?.id === d.id ? "active" : ""}`}
                      onClick={() => setSelectedDraftId(d.id)}
                    >
                      <strong>{d.subject}</strong>
                      <span>{d.status}</span>
                    </button>
                  ))}
                </div>
              </div>

              {activeDraft && (
                <div className="content-card form-stack">
                  <div className="card-heading">
                    <StatusBadge
                      label={activeDraft.status}
                      variant={isDraftSent ? "success" : "warning"}
                    />
                    {!isDraftSent && (
                      <button
                        type="button"
                        className="secondary-button"
                        onClick={saveActiveDraft}
                      >
                        <Save size={14} /> Save Draft
                      </button>
                    )}
                  </div>

                  {!isDraftSent && (
                    <form
                      className="custom-recipient-row"
                      onSubmit={(e) => {
                        e.preventDefault();
                        if (!recipientInput.trim()) return;
                        patchLocalDraft({
                          recipients: [
                            ...new Set([...(activeDraft.recipients || []), recipientInput.trim()]),
                          ],
                        });
                        setRecipientInput("");
                      }}
                    >
                      <input
                        type="email"
                        value={recipientInput}
                        onChange={(e) => setRecipientInput(e.target.value)}
                        placeholder="Add recipient email..."
                      />
                      <button type="submit" className="secondary-button">
                        Add
                      </button>
                    </form>
                  )}

                  <div className="recipient-chips">
                    {(activeDraft.recipients || []).map((r) => (
                      <span className="recipient-chip" key={r}>
                        {r}
                        {!isDraftSent && (
                          <button
                            type="button"
                            className="recipient-chip-remove"
                            onClick={() =>
                              patchLocalDraft({
                                recipients: (activeDraft.recipients || []).filter((x) => x !== r),
                              })
                            }
                            aria-label={`Remove ${r}`}
                          >
                            <X size={12} />
                          </button>
                        )}
                      </span>
                    ))}
                  </div>

                  <label>
                    <span>Subject</span>
                    <input
                      type="text"
                      disabled={isDraftSent}
                      value={activeDraft.subject}
                      onChange={(e) => patchLocalDraft({ subject: e.target.value })}
                    />
                  </label>
                  <label>
                    <span>Body</span>
                    <textarea
                      rows={9}
                      disabled={isDraftSent}
                      value={activeDraft.body}
                      onChange={(e) => patchLocalDraft({ body: e.target.value })}
                    />
                  </label>

                  {!isDraftSent && (
                    <div className="header-actions">
                      <button
                        type="button"
                        className="primary-button"
                        onClick={() => setConfirmProvider("Outlook")}
                      >
                        <Send size={14} /> Send via Outlook
                      </button>
                      <button
                        type="button"
                        className="secondary-button"
                        onClick={() => setConfirmProvider("Gmail")}
                      >
                        <Send size={14} /> Send via Gmail
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {activeTab === "media" && (
        <div className="content-card">
          {recordings.length === 0 ? (
            <EmptyState
              icon={Video}
              title="No recordings attached"
              description="Recordings uploaded during Live Meeting Intelligence appear here with retention tracking."
            />
          ) : (
            <div className="table-responsive">
              <table className="saas-table">
                <thead>
                  <tr>
                    <th>File</th>
                    <th>Type</th>
                    <th>Size</th>
                    <th>Status</th>
                    <th>Retention Expiry</th>
                  </tr>
                </thead>
                <tbody>
                  {recordings.map((r) => (
                    <tr key={r.id}>
                      <td>
                        <strong>{r.fileName}</strong>
                      </td>
                      <td>
                        <StatusBadge label={r.recordingType} variant="blue" />
                      </td>
                      <td>{Math.round(Number(r.sizeBytes || 0) / 1024)} KB</td>
                      <td>
                        <StatusBadge
                          label={r.processingStatus || "stored"}
                          variant={r.processingStatus === "completed" ? "success" : "neutral"}
                        />
                      </td>
                      <td>
                        {r.retentionExpiresAt
                          ? new Date(r.retentionExpiresAt).toLocaleDateString()
                          : "—"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {confirmProvider && activeDraft && (
        <div className="modal-backdrop" onClick={() => setConfirmProvider(null)}>
          <div className="summary-modal small-modal" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h2>Confirm Send via {confirmProvider}</h2>
            </div>
            <div className="modal-body">
              <p>
                Approve sending <strong>{activeDraft.subject}</strong> to{" "}
                {(activeDraft.recipients || []).join(", ") || "0 recipients"}?
              </p>
              {(activeDraft.recipients || []).length === 0 && (
                <div className="error-banner mt-16" style={{ marginBottom: 0 }}>
                  Add at least one recipient before sending this email.
                </div>
              )}
            </div>
            <div className="modal-footer">
              <button
                type="button"
                className="secondary-button"
                onClick={() => setConfirmProvider(null)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="primary-button"
                disabled={(activeDraft.recipients || []).length === 0}
                onClick={sendActiveDraft}
              >
                Approve &amp; Send
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
