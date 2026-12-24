import { useEffect, useRef, useState } from "react";
import { app as teamsApp } from "@microsoft/teams-js";
import {
  AudioLines,
  CheckCircle2,
  CheckSquare,
  Clock,
  FileText,
  Mail,
  Mic,
  Monitor,
  Pause,
  Play,
  Plus,
  Save,
  ShieldAlert,
  Sparkles,
  Square,
  Star,
  Trash2,
} from "lucide-react";
import { platformApi } from "../services/api";
import { StatusBadge } from "../components/ui/Common";

const AUDIO_CONSTRAINTS = {
  echoCancellation: true,
  noiseSuppression: true,
  autoGainControl: true,
  channelCount: 1,
  sampleRate: 16000,
};

function fmtDuration(seconds) {
  const m = String(Math.floor(seconds / 60)).padStart(2, "0");
  const s = String(seconds % 60).padStart(2, "0");
  return `${m}:${s}`;
}

function nowStamp() {
  return new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

export function TeamsSidePanelPage() {
  const [ctxState, setCtxState] = useState({
    inTeamsHost: false,
    meetingId: "Not inside Teams host",
    topic: "Microsoft Teams Meeting",
    userName: "Not detected",
    frameContext: "standalone-browser",
  });

  const [authUser, setAuthUser] = useState(null);
  const [workspaceUsers, setWorkspaceUsers] = useState([]);
  const [loginForm, setLoginForm] = useState({ email: "", password: "" });

  const [activeTab, setActiveTab] = useState("capture"); // capture | points | tasks | summary
  const [meetingTitle, setMeetingTitle] = useState("");
  const [meetingDbId, setMeetingDbId] = useState("");
  const [captureMode, setCaptureMode] = useState("audio_only");
  const [consentConfirmed, setConsentConfirmed] = useState(false);

  const [status, setStatus] = useState("Idle"); // Idle | Recording | Paused
  const [seconds, setSeconds] = useState(0);
  const [transcribing, setTranscribing] = useState(false);
  const [recordedBlob, setRecordedBlob] = useState(null);

  const [speakerName, setSpeakerName] = useState("Speaker");
  const [segments, setSegments] = useState([]);
  const [noteInput, setNoteInput] = useState("");
  const [importantPointInput, setImportantPointInput] = useState("");

  const [taskForm, setTaskForm] = useState({
    title: "",
    assigneeName: "",
    deadlineAt: "",
    priority: "Medium",
  });
  const [tasks, setTasks] = useState([]);

  const [summaryRecord, setSummaryRecord] = useState(null);
  const [emailDraft, setEmailDraft] = useState(null);
  const [busy, setBusy] = useState(false);
  const [authChecking, setAuthChecking] = useState(false);
  const [wakingMessage, setWakingMessage] = useState("");
  const [feedback, setFeedback] = useState("");
  const [error, setError] = useState("");

  const recorderRef = useRef(null);
  const streamRef = useRef(null);
  const chunksRef = useRef([]);
  const timerRef = useRef(null);
  const sessionCheckRef = useRef(false);
  const loginInFlightRef = useRef(false);
  const busyInFlightRef = useRef(false);

  useEffect(() => {
    let mounted = true;
    teamsApp
      .initialize()
      .then(() => teamsApp.getContext())
      .then((ctx) => {
        if (!mounted) return;
        const topic = ctx?.chat?.topic || "Microsoft Teams Meeting";
        const uName =
          ctx?.user?.displayName || ctx?.user?.userPrincipalName || "Teams User";
        setCtxState({
          inTeamsHost: true,
          meetingId: ctx?.meeting?.id || "Unavailable in context",
          topic,
          userName: uName,
          frameContext: ctx?.page?.frameContext || "meetingSidePanel",
        });
        setMeetingTitle((prev) => prev || topic);
        setSpeakerName(uName);
      })
      .catch(() => {
        if (!mounted) return;
        setCtxState((prev) => ({ ...prev, inTeamsHost: false }));
      });
    return () => {
      mounted = false;
    };
  }, []);

  const restoreSession = async () => {
    if (!platformApi.token || sessionCheckRef.current) return;
    sessionCheckRef.current = true;
    setAuthChecking(true);
    setWakingMessage("");
    setError("");
    try {
      const res = await platformApi.me(25000, {
        retryOnTimeout: true,
        retryTimeoutMs: 35000,
        onSlow: (info) => {
          setWakingMessage(
            info?.retrying
              ? "Backend is still waking up (Render free tier can take 30–60s). Retrying connection..."
              : "Waiting for backend server to respond (Render free tier may be waking up)..."
          );
        },
      });
      setAuthUser(res.user);
      setSpeakerName((prev) =>
        prev === "Speaker" && res.user?.name ? res.user.name : prev
      );
      const ws = await platformApi
        .getCompanyWorkspace()
        .catch(() => ({ users: [] }));
      setWorkspaceUsers(ws.users || []);
    } catch (err) {
      // Clear token ONLY on genuine auth errors (401/403), never on cold-start timeouts.
      if (err?.status === 401 || err?.status === 403) {
        platformApi.setToken(null);
        setAuthUser(null);
        setError("Your session expired. Please sign in again.");
      } else {
        setError(
          err?.message ||
            "Unable to reach backend right now. Your session is preserved — please retry."
        );
      }
    } finally {
      sessionCheckRef.current = false;
      setAuthChecking(false);
      setWakingMessage("");
    }
  };

  useEffect(() => {
    if (!platformApi.token) return undefined;
    const timer = setTimeout(() => {
      void restoreSession();
    }, 0);
    return () => clearTimeout(timer);
  }, []);

  const handlePanelLogin = async (e) => {
    e.preventDefault();
    if (loginInFlightRef.current) return;
    loginInFlightRef.current = true;
    setError("");
    setWakingMessage("");
    setBusy(true);
    try {
      const res = await platformApi.login(loginForm, {
        timeoutMs: 35000,
        onSlow: () =>
          setWakingMessage(
            "Signing in — waiting for backend server (Render free tier may be waking up)..."
          ),
      });
      platformApi.setToken(res.token);
      setAuthUser(res.user);
      setSpeakerName(res.user?.name || "Speaker");
      const ws = await platformApi
        .getCompanyWorkspace()
        .catch(() => ({ users: [] }));
      setWorkspaceUsers(ws.users || []);
      setFeedback(`Signed in as ${res.user.name}.`);
    } catch (err) {
      setError(err.message);
    } finally {
      loginInFlightRef.current = false;
      setBusy(false);
      setWakingMessage("");
    }
  };

  const ensureMeetingInPostgres = async () => {
    if (!platformApi.token) {
      throw new Error("Sign in to your METAKEET AI workspace account first.");
    }
    if (meetingDbId) return meetingDbId;

    const finalTitle =
      meetingTitle.trim() ||
      (ctxState.inTeamsHost
        ? ctxState.topic
        : `Teams Meeting (${new Date().toLocaleString()})`);

    const mtgRes = await platformApi.createMeeting({
      title: finalTitle,
      durationMinutes: Math.max(1, Math.round(seconds / 60)),
      status: "Completed",
      captureMode: ctxState.inTeamsHost ? "teams_side_panel" : captureMode,
      teamsMeetingId: ctxState.inTeamsHost ? ctxState.meetingId : "",
      participants: [
        {
          displayName: authUser?.name || ctxState.userName || "Host",
          email: authUser?.email || "",
          consentConfirmed: true,
        },
      ],
    });
    setMeetingDbId(mtgRes.meeting.id);
    return mtgRes.meeting.id;
  };

  const persistTranscript = async (id, nextSegments) => {
    if (!nextSegments || nextSegments.length === 0) return;
    await platformApi.saveTranscript(id, {
      language: "en-IN",
      provider: ctxState.inTeamsHost ? "teams-side-panel" : "faster-whisper",
      segments: nextSegments,
    });
  };

  const startCapture = async () => {
    setError("");
    setFeedback("");
    if (!consentConfirmed) {
      setError("Confirm participant recording consent before starting capture.");
      return;
    }

    try {
      chunksRef.current = [];
      setRecordedBlob(null);

      let stream;
      if (captureMode === "audio_video") {
        if (!navigator.mediaDevices?.getDisplayMedia) {
          throw new Error("Screen/tab capture is unavailable in this host.");
        }
        const displayStream = await navigator.mediaDevices.getDisplayMedia({
          video: true,
          audio: true,
        });
        const micStream = await navigator.mediaDevices.getUserMedia({
          audio: AUDIO_CONSTRAINTS,
        });
        stream = new MediaStream([
          ...displayStream.getVideoTracks(),
          ...displayStream.getAudioTracks(),
          ...micStream.getAudioTracks(),
        ]);
      } else {
        stream = await navigator.mediaDevices.getUserMedia({
          audio: AUDIO_CONSTRAINTS,
        });
      }

      streamRef.current = stream;
      const rec = new MediaRecorder(stream, { audioBitsPerSecond: 128000 });
      recorderRef.current = rec;

      rec.ondataavailable = (e) => {
        if (e.data?.size > 0) chunksRef.current.push(e.data);
      };

      rec.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        streamRef.current = null;
        const blob = new Blob(chunksRef.current, {
          type: rec.mimeType || "audio/webm",
        });
        if (blob.size === 0) return;
        setRecordedBlob(blob);

        if (!platformApi.token) return;
        setTranscribing(true);
        try {
          const form = new FormData();
          form.append("audio", blob, `teams-panel-${Date.now()}.webm`);
          form.append("language", "en-IN");
          const sttRes = await platformApi.transcribeAudioFile(form);
          const incoming = (sttRes.segments || [])
            .filter((s) => s.text && s.text.trim())
            .map((s, idx) => ({
              id: `seg_${Date.now()}_${idx}`,
              time: s.time || nowStamp(),
              speaker: s.speaker || "Speaker",
              text: s.text.trim(),
              important: false,
            }));

          if (incoming.length > 0) {
            setSegments((prev) => [...prev, ...incoming]);
            setFeedback(
              `Transcribed ${incoming.length} segment(s) via ${sttRes.provider}.`
            );
          } else if (sttRes.text?.trim()) {
            setSegments((prev) => [
              ...prev,
              {
                id: `seg_${Date.now()}`,
                time: nowStamp(),
                speaker: "Speaker",
                text: sttRes.text.trim(),
                important: false,
              },
            ]);
          } else {
            setFeedback("Recording stopped. No clear speech detected by STT.");
          }
        } catch (err) {
          setError(`Recording saved locally, STT error: ${err.message}`);
        } finally {
          setTranscribing(false);
        }
      };

      rec.start();
      setSeconds(0);
      setStatus("Recording");
      timerRef.current = setInterval(() => setSeconds((s) => s + 1), 1000);
    } catch (err) {
      setError(err.message || "Unable to access microphone or Teams audio.");
    }
  };

  const pauseCapture = () => {
    if (recorderRef.current?.state === "recording") {
      recorderRef.current.pause();
      clearInterval(timerRef.current);
      setStatus("Paused");
    }
  };

  const resumeCapture = () => {
    if (recorderRef.current?.state === "paused") {
      recorderRef.current.resume();
      timerRef.current = setInterval(() => setSeconds((s) => s + 1), 1000);
      setStatus("Recording");
    }
  };

  const stopCapture = () => {
    clearInterval(timerRef.current);
    if (recorderRef.current && recorderRef.current.state !== "inactive") {
      recorderRef.current.stop();
    }
    setStatus("Idle");
  };

  const addSegment = (important = false) => {
    const raw = important ? importantPointInput : noteInput;
    if (!raw.trim()) return;
    const newSeg = {
      id: `seg_${Date.now()}`,
      time: nowStamp(),
      speaker: speakerName || authUser?.name || "Participant",
      text: raw.trim(),
      important,
    };
    setSegments((prev) => [...prev, newSeg]);
    if (important) setImportantPointInput("");
    else setNoteInput("");
  };

  const toggleImportant = (id) => {
    setSegments((prev) =>
      prev.map((s) => (s.id === id ? { ...s, important: !s.important } : s))
    );
  };

  const removeSegment = (id) => {
    setSegments((prev) => prev.filter((s) => s.id !== id));
  };

  const saveMeetingAndRecording = async () => {
    if (busyInFlightRef.current) return;
    busyInFlightRef.current = true;
    setError("");
    setFeedback("");
    setBusy(true);
    try {
      const mId = await ensureMeetingInPostgres();
      if (segments.length > 0) {
        await persistTranscript(mId, segments);
      }
      if (recordedBlob) {
        const form = new FormData();
        form.append("media", recordedBlob, `teams-meeting-${Date.now()}.webm`);
        form.append("meetingId", mId);
        form.append("recordingType", captureMode);
        form.append("durationSeconds", String(seconds));
        form.append("consentConfirmed", "true");
        await platformApi.uploadRecording(form);
        setRecordedBlob(null);
      }
      setFeedback("Conversation transcript & recording saved to PostgreSQL.");
    } catch (err) {
      setError(err.message);
    } finally {
      busyInFlightRef.current = false;
      setBusy(false);
    }
  };

  const addTask = async (e) => {
    e.preventDefault();
    if (!taskForm.title.trim()) return;
    setError("");
    setFeedback("");
    setBusy(true);
    try {
      const mId = await ensureMeetingInPostgres();
      const res = await platformApi.createActionItem({
        meetingId: mId,
        title: taskForm.title.trim(),
        assigneeName: taskForm.assigneeName.trim() || "Not specified",
        deadlineAt: taskForm.deadlineAt || null,
        priority: taskForm.priority,
        status: "Pending",
      });
      setTasks((prev) => [res.actionItem, ...prev]);
      setTaskForm({ title: "", assigneeName: "", deadlineAt: "", priority: "Medium" });
      setFeedback("Task assigned with deadline and saved to PostgreSQL.");
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const cycleTaskStatus = async (task) => {
    const order = ["Pending", "In Progress", "Completed"];
    const nextStatus = order[(order.indexOf(task.status) + 1) % order.length];
    try {
      const res = await platformApi.updateActionItem(task.id, { status: nextStatus });
      setTasks((prev) => prev.map((t) => (t.id === task.id ? res.actionItem : t)));
    } catch (err) {
      setError(err.message);
    }
  };

  const importantPoints = segments.filter((s) => s.important);

  const generateAiSummary = async () => {
    if (busyInFlightRef.current) return;
    busyInFlightRef.current = true;
    setError("");
    setFeedback("");
    setBusy(true);
    try {
      const mId = await ensureMeetingInPostgres();
      if (segments.length === 0) {
        throw new Error("Record or add conversation notes before generating a summary.");
      }
      await persistTranscript(mId, segments);
      const res = await platformApi.generateSummary(mId);
      setSummaryRecord(res.summary);
      setFeedback(`AI Summary generated via ${res.summary.aiProvider}.`);
    } catch (err) {
      setError(err.message);
    } finally {
      busyInFlightRef.current = false;
      setBusy(false);
    }
  };

  const compileStructuredSummary = async () => {
    setError("");
    setFeedback("");
    setBusy(true);
    try {
      const mId = await ensureMeetingInPostgres();
      if (segments.length > 0) {
        await persistTranscript(mId, segments);
      }
      const keyPoints = importantPoints.map((p) => `[${p.time}] ${p.speaker}: ${p.text}`);
      const agreedActionItems = tasks.map((t) => ({
        task: t.title,
        owner: t.assigneeName || "Not specified",
        deadline: t.deadlineAt ? String(t.deadlineAt).slice(0, 10) : "Needs confirmation",
      }));
      const overview =
        segments.length > 0
          ? `${meetingTitle || ctxState.topic}: Captured ${segments.length} transcript segment(s), ${keyPoints.length} important point(s), and ${tasks.length} assigned task(s).`
          : `${meetingTitle || ctxState.topic}: ${tasks.length} assigned task(s) recorded.`;

      const res = await platformApi.saveSummary(mId, {
        overview,
        objective: meetingTitle || ctxState.topic,
        keyPoints,
        decisions: [],
        operationalControls: [],
        businessDevelopment: [],
        issuesAndChallenges: [],
        agreedActionItems,
        pendingDiscussions: [],
        nextSteps: agreedActionItems.map(
          (a) => `${a.task} — ${a.owner} (Due: ${a.deadline})`
        ),
        visualObservations: [],
      });
      setSummaryRecord(res.summary);
      setFeedback("Structured summary compiled from your meeting records and saved.");
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const generateEmailDraft = async () => {
    if (busyInFlightRef.current) return;
    busyInFlightRef.current = true;
    setError("");
    setFeedback("");
    setBusy(true);
    try {
      const mId = await ensureMeetingInPostgres();
      const titleLabel = meetingTitle.trim() || ctxState.topic;
      const summary = summaryRecord?.summary || {};
      const keyPts = summary.keyPoints?.length
        ? summary.keyPoints
        : importantPoints.map((p) => `${p.speaker}: ${p.text}`);
      const actionLines =
        summary.agreedActionItems?.length > 0
          ? summary.agreedActionItems.map(
              (a, i) => `${i + 1}. ${a.task} — Owner: ${a.owner} | Deadline: ${a.deadline}`
            )
          : tasks.map(
              (t, i) =>
                `${i + 1}. ${t.title} — Owner: ${t.assigneeName || "Not specified"} | Deadline: ${
                  t.deadlineAt ? String(t.deadlineAt).slice(0, 10) : "Needs confirmation"
                }`
            );

      const body = [
        `Dear Team,`,
        ``,
        `Please find the Minutes of Meeting and assigned action items for "${titleLabel}":`,
        ``,
        `1. Meeting Overview`,
        summary.overview ||
          `Discussed ${titleLabel} (${segments.length} recorded statement(s)).`,
        ``,
        `2. Important Points`,
        ...(keyPts.length > 0 ? keyPts.map((k) => `- ${k}`) : [`- None flagged`]),
        ``,
        `3. Assigned Action Items & Deadlines`,
        ...(actionLines.length > 0 ? actionLines : [`- No tasks assigned yet`]),
        ``,
        `Please review and confirm your task deadlines.`,
        ``,
        `Regards,`,
        `${authUser?.name || "METAKEET AI"}`,
      ].join("\n");

      const res = await platformApi.createEmailDraft({
        meetingId: mId,
        subject: `MOM & Action Items: ${titleLabel}`,
        body,
        recipients: [],
      });
      setEmailDraft(res.draft);
      setFeedback("Email draft saved to PostgreSQL Email Center (review before sending).");
    } catch (err) {
      setError(err.message);
    } finally {
      busyInFlightRef.current = false;
      setBusy(false);
    }
  };

  const saveEmailDraftEdits = async () => {
    if (!emailDraft) return;
    setError("");
    try {
      const res = await platformApi.updateEmailDraft(emailDraft.id, {
        subject: emailDraft.subject,
        body: emailDraft.body,
      });
      setEmailDraft(res.draft);
      setFeedback("Email draft updated in PostgreSQL.");
    } catch (err) {
      setError(err.message);
    }
  };

  return (
    <div style={{ maxWidth: 440, margin: "0 auto", padding: 12 }}>
      <div className="content-card mb-16">
        <div className="card-heading">
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <div className="brand-icon" style={{ width: 32, height: 32 }}>
              <AudioLines size={16} />
            </div>
            <div>
              <h3>METAKEET AI</h3>
              <p>Teams Meeting Sidebar</p>
            </div>
          </div>
          <StatusBadge
            label={ctxState.inTeamsHost ? "Teams Host Active" : "Sidebar Preview"}
            variant={ctxState.inTeamsHost ? "success" : "warning"}
          />
        </div>

        {!ctxState.inTeamsHost && (
          <div className="info-banner mb-16">
            <ShieldAlert size={15} />
            <span>
              Opened outside Teams. Sideload <code>teams-app/manifest.json</code> in
              Microsoft Teams to attach this sidebar directly inside live calls.
            </span>
          </div>
        )}

        <label className="form-stack">
          <span style={{ fontSize: 12, fontWeight: 600 }}>Meeting Title</span>
          <input
            type="text"
            className="text-input full-width"
            value={meetingTitle}
            onChange={(e) => setMeetingTitle(e.target.value)}
            placeholder={ctxState.topic}
          />
        </label>
      </div>

      {!authUser && platformApi.token && authChecking && (
        <div className="info-banner mb-16">
          <Clock size={15} />
          <span>{wakingMessage || "Connecting to your METAKEET AI workspace..."}</span>
        </div>
      )}

      {!authUser && platformApi.token && !authChecking && (
        <div className="content-card form-stack mb-16">
          <h3>Backend Connection Pending</h3>
          <p style={{ fontSize: 12.5, opacity: 0.85 }}>
            Your workspace session is still saved, but the backend did not respond in time.
          </p>
          <button
            type="button"
            className="primary-button full-width"
            disabled={authChecking}
            onClick={restoreSession}
          >
            Retry Connection
          </button>
        </div>
      )}

      {!authUser && !platformApi.token && (
        <form className="content-card form-stack mb-16" onSubmit={handlePanelLogin}>
          <h3>Sign In to Save to Workspace</h3>
          <input
            type="email"
            required
            className="text-input full-width"
            placeholder="Work email"
            value={loginForm.email}
            onChange={(e) => setLoginForm({ ...loginForm, email: e.target.value })}
          />
          <input
            type="password"
            required
            className="text-input full-width"
            placeholder="Password"
            value={loginForm.password}
            onChange={(e) => setLoginForm({ ...loginForm, password: e.target.value })}
          />
          <button type="submit" className="primary-button full-width" disabled={busy}>
            {busy ? "Signing In..." : "Sign In"}
          </button>
        </form>
      )}

      {wakingMessage && !authChecking && (
        <div className="info-banner mb-16">
          <Clock size={15} />
          <span>{wakingMessage}</span>
        </div>
      )}
      {error && <div className="error-banner">{error}</div>}
      {feedback && <div className="success-banner">{feedback}</div>}

      <div className="mode-tabs-bar mb-16" style={{ flexWrap: "wrap" }}>
        <button
          type="button"
          className={`mode-tab ${activeTab === "capture" ? "active" : ""}`}
          onClick={() => setActiveTab("capture")}
        >
          <Mic size={13} /> Record ({segments.length})
        </button>
        <button
          type="button"
          className={`mode-tab ${activeTab === "points" ? "active" : ""}`}
          onClick={() => setActiveTab("points")}
        >
          <Star size={13} /> Key Points ({importantPoints.length})
        </button>
        <button
          type="button"
          className={`mode-tab ${activeTab === "tasks" ? "active" : ""}`}
          onClick={() => setActiveTab("tasks")}
        >
          <CheckSquare size={13} /> Tasks ({tasks.length})
        </button>
        <button
          type="button"
          className={`mode-tab ${activeTab === "summary" ? "active" : ""}`}
          onClick={() => setActiveTab("summary")}
        >
          <Sparkles size={13} /> Summary & Email
        </button>
      </div>

      {activeTab === "capture" && (
        <div className="content-card form-stack">
          <div className="mode-tabs-bar">
            <button
              type="button"
              className={`mode-tab ${captureMode === "audio_only" ? "active" : ""}`}
              onClick={() => setCaptureMode("audio_only")}
              disabled={status !== "Idle"}
            >
              <Mic size={13} /> Mic
            </button>
            <button
              type="button"
              className={`mode-tab ${captureMode === "audio_video" ? "active" : ""}`}
              onClick={() => setCaptureMode("audio_video")}
              disabled={status !== "Idle"}
            >
              <Monitor size={13} /> Tab Audio + Mic
            </button>
          </div>

          <label className="consent-checkbox-row">
            <input
              type="checkbox"
              checked={consentConfirmed}
              onChange={(e) => setConsentConfirmed(e.target.checked)}
            />
            <span style={{ fontSize: 12 }}>
              Participants notified & consented to recording
            </span>
          </label>

          <div className="recording-display">
            <span>
              {transcribing
                ? "Transcribing via Whisper..."
                : status === "Idle"
                ? "Ready to record"
                : `Recording (${status})`}
            </span>
            <span className="recording-timer">
              <Clock size={14} /> {fmtDuration(seconds)}
            </span>
          </div>

          <div className="meeting-controls">
            {status === "Idle" && (
              <button
                type="button"
                className="primary-button full-width"
                onClick={startCapture}
              >
                <Mic size={14} /> Start Conversation Capture
              </button>
            )}
            {status === "Recording" && (
              <>
                <button type="button" className="secondary-button" onClick={pauseCapture}>
                  <Pause size={14} /> Pause
                </button>
                <button type="button" className="danger-button" onClick={stopCapture}>
                  <Square size={14} /> Stop & Transcribe
                </button>
              </>
            )}
            {status === "Paused" && (
              <>
                <button type="button" className="primary-button" onClick={resumeCapture}>
                  <Play size={14} /> Resume
                </button>
                <button type="button" className="danger-button" onClick={stopCapture}>
                  <Square size={14} /> Stop & Transcribe
                </button>
              </>
            )}
          </div>

          <div className="form-two-col">
            <input
              type="text"
              className="text-input"
              value={speakerName}
              onChange={(e) => setSpeakerName(e.target.value)}
              placeholder="Speaker name"
            />
            <button
              type="button"
              className="secondary-button"
              disabled={busy}
              onClick={saveMeetingAndRecording}
            >
              <Save size={13} /> Save to DB
            </button>
          </div>

          <div className="custom-recipient-row">
            <input
              type="text"
              placeholder="Add conversation note..."
              value={noteInput}
              onChange={(e) => setNoteInput(e.target.value)}
            />
            <button
              type="button"
              className="secondary-button"
              onClick={() => addSegment(false)}
            >
              <Plus size={14} />
            </button>
          </div>

          {segments.length > 0 && (
            <div className="notes-list">
              {segments.map((seg) => (
                <div className="note-card" key={seg.id}>
                  <div className="note-head">
                    <strong>
                      [{seg.time}] {seg.speaker}
                    </strong>
                    <div style={{ display: "flex", gap: 6 }}>
                      <button
                        type="button"
                        className="icon-btn"
                        title="Toggle Important Point"
                        onClick={() => toggleImportant(seg.id)}
                      >
                        <Star
                          size={14}
                          color={seg.important ? "#eab308" : "currentColor"}
                          fill={seg.important ? "#eab308" : "none"}
                        />
                      </button>
                      <button
                        type="button"
                        className="icon-btn danger"
                        title="Remove"
                        onClick={() => removeSegment(seg.id)}
                      >
                        <Trash2 size={13} />
                      </button>
                    </div>
                  </div>
                  <p>{seg.text}</p>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {activeTab === "points" && (
        <div className="content-card form-stack">
          <h3>Important Points ({importantPoints.length})</h3>
          <div className="custom-recipient-row">
            <input
              type="text"
              placeholder="Note an important decision or point..."
              value={importantPointInput}
              onChange={(e) => setImportantPointInput(e.target.value)}
            />
            <button
              type="button"
              className="primary-button"
              onClick={() => addSegment(true)}
            >
              <Plus size={14} /> Add
            </button>
          </div>

          {importantPoints.length === 0 ? (
            <p style={{ fontSize: 12.5, opacity: 0.75 }}>
              Star any transcript line in Record or add a key point above.
            </p>
          ) : (
            <div className="notes-list">
              {importantPoints.map((pt) => (
                <div className="note-card" key={pt.id}>
                  <div className="note-head">
                    <strong>
                      [{pt.time}] {pt.speaker}
                    </strong>
                    <button
                      type="button"
                      className="icon-btn"
                      onClick={() => toggleImportant(pt.id)}
                      title="Unmark important"
                    >
                      <Star size={14} color="#eab308" fill="#eab308" />
                    </button>
                  </div>
                  <p>{pt.text}</p>
                </div>
              ))}
            </div>
          )}

          <button
            type="button"
            className="primary-button full-width"
            disabled={busy}
            onClick={saveMeetingAndRecording}
          >
            <Save size={14} /> Save Important Points to PostgreSQL
          </button>
        </div>
      )}

      {activeTab === "tasks" && (
        <div className="content-card form-stack">
          <h3>Assign Task with Deadline</h3>
          <form className="form-stack" onSubmit={addTask}>
            <input
              type="text"
              required
              className="text-input full-width"
              placeholder="Task description..."
              value={taskForm.title}
              onChange={(e) => setTaskForm({ ...taskForm, title: e.target.value })}
            />
            <input
              type="text"
              list="teams-workspace-users"
              className="text-input full-width"
              placeholder="Assign to employee..."
              value={taskForm.assigneeName}
              onChange={(e) =>
                setTaskForm({ ...taskForm, assigneeName: e.target.value })
              }
            />
            <datalist id="teams-workspace-users">
              {workspaceUsers.map((u) => (
                <option key={u.id} value={u.name} />
              ))}
            </datalist>
            <div className="form-two-col">
              <input
                type="date"
                className="text-input"
                value={taskForm.deadlineAt}
                onChange={(e) =>
                  setTaskForm({ ...taskForm, deadlineAt: e.target.value })
                }
              />
              <select
                className="select-input"
                value={taskForm.priority}
                onChange={(e) =>
                  setTaskForm({ ...taskForm, priority: e.target.value })
                }
              >
                <option value="High">High Priority</option>
                <option value="Medium">Medium Priority</option>
                <option value="Low">Low Priority</option>
              </select>
            </div>
            <button type="submit" className="primary-button full-width" disabled={busy}>
              <Plus size={14} /> Assign Task & Save
            </button>
          </form>

          {tasks.length > 0 && (
            <div className="notes-list">
              {tasks.map((t) => (
                <div className="note-card" key={t.id}>
                  <div className="note-head">
                    <strong>{t.title}</strong>
                    <button
                      type="button"
                      className="secondary-button"
                      onClick={() => cycleTaskStatus(t)}
                    >
                      <CheckCircle2 size={12} /> {t.status}
                    </button>
                  </div>
                  <p>
                    Owner: <strong>{t.assigneeName || "Not specified"}</strong> · Due:{" "}
                    {t.deadlineAt ? String(t.deadlineAt).slice(0, 10) : "Not set"} ·{" "}
                    {t.priority}
                  </p>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {activeTab === "summary" && (
        <div className="content-card form-stack">
          <h3>AI Summary & Email Draft</h3>
          <div className="form-two-col">
            <button
              type="button"
              className="primary-button"
              disabled={busy}
              onClick={generateAiSummary}
            >
              <Sparkles size={14} /> AI Summary (LLM)
            </button>
            <button
              type="button"
              className="secondary-button"
              disabled={busy}
              onClick={compileStructuredSummary}
            >
              <FileText size={14} /> Compile Summary
            </button>
          </div>

          {summaryRecord && (
            <div className="note-card">
              <div className="note-head">
                <strong>Structured Summary</strong>
                <StatusBadge label={summaryRecord.aiProvider || "saved"} variant="blue" />
              </div>
              <p>{summaryRecord.summary?.overview}</p>
              {summaryRecord.summary?.keyPoints?.length > 0 && (
                <p style={{ marginTop: 6 }}>
                  <strong>Important Points:</strong>{" "}
                  {summaryRecord.summary.keyPoints.join(" • ")}
                </p>
              )}
              {summaryRecord.summary?.agreedActionItems?.length > 0 && (
                <p style={{ marginTop: 6 }}>
                  <strong>Tasks:</strong>{" "}
                  {summaryRecord.summary.agreedActionItems
                    .map((a) => `${a.task} (${a.owner}, due ${a.deadline})`)
                    .join(" • ")}
                </p>
              )}
            </div>
          )}

          <button
            type="button"
            className="primary-button full-width"
            disabled={busy}
            onClick={generateEmailDraft}
          >
            <Mail size={14} /> Generate Follow-up Email Draft
          </button>

          {emailDraft && (
            <div className="form-stack">
              <input
                type="text"
                className="text-input full-width"
                value={emailDraft.subject}
                onChange={(e) =>
                  setEmailDraft({ ...emailDraft, subject: e.target.value })
                }
              />
              <textarea
                rows={7}
                value={emailDraft.body}
                onChange={(e) => setEmailDraft({ ...emailDraft, body: e.target.value })}
              />
              <button
                type="button"
                className="secondary-button full-width"
                onClick={saveEmailDraftEdits}
              >
                <Save size={14} /> Save Draft Changes (Human Review Required to Send)
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
