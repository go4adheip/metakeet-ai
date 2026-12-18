import { useEffect, useRef, useState } from "react";
import {
  Clock,
  Download,
  ExternalLink,
  Mic,
  Monitor,
  Pause,
  Play,
  RefreshCw,
  Save,
  ShieldCheck,
  Square,
  Video,
} from "lucide-react";
import { platformApi } from "../services/api";
import { StatusBadge } from "../components/ui/Common";

export function LiveMeetingsPage() {
  const [title, setTitle] = useState("");
  const [project, setProject] = useState("");
  const [captureMode, setCaptureMode] = useState("audio_only"); // audio_only | audio_video
  const [consentConfirmed, setConsentConfirmed] = useState(false);
  const [teamsStatus, setTeamsStatus] = useState(null);
  const [teamsMeetings, setTeamsMeetings] = useState([]);
  const [syncingTeams, setSyncingTeams] = useState(false);

  const [status, setStatus] = useState("Idle"); // Idle | Recording | Paused
  const [seconds, setSeconds] = useState(0);
  const [recordedBlob, setRecordedBlob] = useState(null);
  const [audioUrl, setAudioUrl] = useState(null);
  const [downloadName, setDownloadName] = useState("metakeet-capture.webm");
  const [savingPipeline, setSavingPipeline] = useState(false);
  const [feedback, setFeedback] = useState("");
  const [error, setError] = useState("");

  const recorderRef = useRef(null);
  const streamRef = useRef(null);
  const chunksRef = useRef([]);
  const timerRef = useRef(null);

  useEffect(() => {
    platformApi
      .getTeamsStatus()
      .then(setTeamsStatus)
      .catch(() => {});
  }, []);

  const syncTeamsCalendar = async () => {
    setError("");
    setFeedback("");
    setSyncingTeams(true);
    try {
      const res = await platformApi.getTeamsMeetings();
      setTeamsMeetings(res.meetings || []);
      setFeedback(`Fetched ${res.meetings?.length || 0} Microsoft Teams meeting(s) from Graph API.`);
    } catch (err) {
      setError(err.message);
    } finally {
      setSyncingTeams(false);
    }
  };

  const syncAllTeamsToPostgres = async () => {
    setError("");
    setFeedback("");
    setSyncingTeams(true);
    try {
      const res = await platformApi.syncTeamsMeetings({ includeTranscripts: true });
      const statusRes = await platformApi.getTeamsStatus();
      setTeamsStatus(statusRes);
      setFeedback(
        `Teams sync complete: ${res.fetchedCount} fetched, ${res.importedCount} created, ${res.updatedCount} updated, ${res.transcriptsImported} transcript(s) imported to PostgreSQL.`
      );
    } catch (err) {
      setError(err.message);
    } finally {
      setSyncingTeams(false);
    }
  };

  const importMeeting = async (m) => {
    setError("");
    setFeedback("");
    try {
      const res = await platformApi.importTeamsMeeting(m);
      setFeedback(
        `Imported "${m.title}" into PostgreSQL meetings${
          res.transcriptImported ? " with Teams WebVTT transcript" : ""
        }.`
      );
    } catch (err) {
      setError(err.message);
    }
  };

  const formatTimer = (sec) => {
    const h = Math.floor(sec / 3600);
    const m = Math.floor((sec % 3600) / 60);
    const s = sec % 60;
    return [h, m, s].map((v) => String(v).padStart(2, "0")).join(":");
  };

  const startCapture = async () => {
    setError("");
    setFeedback("");
    if (!consentConfirmed) {
      setError("Participant recording consent must be confirmed before starting capture.");
      return;
    }

    try {
      chunksRef.current = [];
      setRecordedBlob(null);
      setAudioUrl(null);
      setSeconds(0);

      let stream;
      if (captureMode === "audio_video") {
        if (!navigator.mediaDevices?.getDisplayMedia) {
          throw new Error("Screen capture is not supported in this browser.");
        }
        const displayStream = await navigator.mediaDevices.getDisplayMedia({
          video: true,
          audio: true,
        });
        const micStream = await navigator.mediaDevices.getUserMedia({ audio: true });
        stream = new MediaStream([
          ...displayStream.getVideoTracks(),
          ...displayStream.getAudioTracks(),
          ...micStream.getAudioTracks(),
        ]);
      } else {
        stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      }

      streamRef.current = stream;
      const recorder = new MediaRecorder(stream);
      recorderRef.current = recorder;

      recorder.ondataavailable = (e) => {
        if (e.data && e.data.size > 0) chunksRef.current.push(e.data);
      };

      recorder.onstop = () => {
        const blob = new Blob(chunksRef.current, {
          type: recorder.mimeType || "audio/webm",
        });
        if (blob.size > 0) {
          setRecordedBlob(blob);
          setAudioUrl(URL.createObjectURL(blob));
          setDownloadName(`metakeet-capture-${Date.now()}.webm`);
        }
        stream.getTracks().forEach((t) => t.stop());
        streamRef.current = null;
      };

      recorder.start();
      setStatus("Recording");
      timerRef.current = setInterval(() => setSeconds((s) => s + 1), 1000);
    } catch (err) {
      setError(err.message || "Unable to access microphone or screen capture.");
      setStatus("Idle");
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

  const saveMeetingAndRecording = async () => {
    if (!recordedBlob) return;
    setError("");
    setFeedback("Saving recording and running Faster-Whisper + Ollama AI pipeline...");
    setSavingPipeline(true);
    try {
      const mtgRes = await platformApi.createMeeting({
        title: title.trim() || `Meeting (${new Date().toLocaleString()})`,
        project: project.trim(),
        durationMinutes: Math.max(1, Math.round(seconds / 60)),
        status: "Completed",
        captureMode,
        participants: [{ displayName: "Local Host", consentConfirmed: true }],
      });

      const form = new FormData();
      form.append(
        "media",
        recordedBlob,
        `meeting-${Date.now()}.webm`
      );
      form.append("meetingId", mtgRes.meeting.id);
      form.append("recordingType", captureMode);
      form.append("durationSeconds", String(seconds));
      form.append("consentConfirmed", "true");
      form.append("language", "en-IN");

      const uploadRes = await platformApi.uploadRecording(form);
      const proc = uploadRes?.processing;
      const summaryParts = [];
      if (proc?.transcriptSaved && !proc?.noSpeechDetected) {
        summaryParts.push(`Transcript (${proc.segmentCount} segments)`);
      }
      if (proc?.summarySaved) summaryParts.push("AI Summary");
      if (proc?.actionItemsCreated > 0) {
        summaryParts.push(`${proc.actionItemsCreated} Action Item(s)`);
      }
      if (proc?.emailDraftCreated) summaryParts.push("Follow-up Email Draft");

      if (proc?.warnings?.length > 0 && summaryParts.length === 0) {
        setFeedback("Recording saved to PostgreSQL, but no AI output was generated.");
        setError(proc.warnings.join(" "));
      } else {
        setFeedback(
          `Saved to PostgreSQL${
            summaryParts.length ? ` — Generated: ${summaryParts.join(", ")}.` : "."
          }`
        );
        if (proc?.warnings?.length > 0) {
          setError(proc.warnings.join(" "));
        }
      }

      setTitle("");
      setProject("");
      setRecordedBlob(null);
      setAudioUrl(null);
    } catch (err) {
      setError(err.message);
      setFeedback("");
    } finally {
      setSavingPipeline(false);
    }
  };

  return (
    <div className="live-page">
      <div className="page-heading">
        <div>
          <p className="eyebrow">REAL CAPTURE & TEAMS BOUNDARY</p>
          <h1>Live Meeting Intelligence</h1>
          <p>
            Capture local microphone or permitted screen share, and persist real
            recordings and meeting metadata to PostgreSQL.
          </p>
        </div>

        <StatusBadge
          label={status === "Idle" ? "Ready" : status}
          variant={
            status === "Recording"
              ? "danger"
              : status === "Paused"
              ? "warning"
              : "neutral"
          }
        />
      </div>

      <div className="info-banner mb-20">
        <ShieldCheck size={16} />
        <span>
          <strong>Microsoft Teams Media Boundary:</strong> Local microphone capture
          records only your device audio. Capturing all remote Microsoft Teams
          participants requires official Microsoft 365 tenant authorization and
          supported Graph / Cloud Media integration configured in{" "}
          <strong>Integrations</strong>.
        </span>
      </div>

      <div className="content-card mb-20">
        <div className="card-heading">
          <div>
            <h3>Microsoft Teams (M365) Meeting Sync & Side Panel</h3>
            <p>
              {teamsStatus?.connected
                ? `Microsoft 365 OAuth connected${
                    teamsStatus.connectedAccountEmail
                      ? ` (${teamsStatus.connectedAccountEmail})`
                      : ""
                  } — ready to fetch online meetings via Microsoft Graph.`
                : teamsStatus?.allowPersonalAccounts
                ? "Microsoft Teams OAuth not connected yet. Personal or workspace Microsoft emails are allowed for testing under Integrations."
                : `Microsoft Teams OAuth not connected yet. Connect with an official workspace team email${
                    teamsStatus?.workspaceDomain
                      ? ` (@${teamsStatus.workspaceDomain})`
                      : ""
                  } under Integrations to sync real Teams meetings.`}
            </p>
          </div>
          <StatusBadge
            label={teamsStatus?.connected ? "Teams Connected" : teamsStatus?.status || "Not Connected"}
            variant={teamsStatus?.connected ? "success" : "warning"}
          />
        </div>

        <div className="header-actions">
          <button
            type="button"
            className="primary-button"
            disabled={syncingTeams}
            onClick={syncAllTeamsToPostgres}
          >
            <RefreshCw size={14} />
            {syncingTeams ? "Syncing Teams..." : "Sync Teams & Transcripts"}
          </button>
          <button
            type="button"
            className="secondary-button"
            disabled={syncingTeams}
            onClick={syncTeamsCalendar}
          >
            <RefreshCw size={14} />
            Preview Teams Calendar
          </button>
          <a
            href="/?teamsSidePanel=1"
            target="_blank"
            rel="noreferrer"
            className="secondary-button"
          >
            <Video size={14} /> Open Teams Side Panel
            <ExternalLink size={12} />
          </a>
        </div>

        {teamsMeetings.length > 0 && (
          <div className="table-responsive mt-16">
            <table className="saas-table">
              <thead>
                <tr>
                  <th>Teams Meeting</th>
                  <th>Start</th>
                  <th>Attendees</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {teamsMeetings.map((m) => (
                  <tr key={m.graphEventId}>
                    <td>
                      <strong>{m.title}</strong>
                    </td>
                    <td>{m.startTime ? new Date(m.startTime).toLocaleString() : "—"}</td>
                    <td>{m.attendees?.length || 0}</td>
                    <td>
                      <button
                        type="button"
                        className="secondary-button"
                        onClick={() => importMeeting(m)}
                      >
                        Import to PostgreSQL
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {error && <div className="error-banner">{error}</div>}
      {feedback && <div className="success-banner">{feedback}</div>}

      <div className="content-card">
        <div className="form-two-col mb-16">
          <label>
            <span>Meeting Title</span>
            <input
              type="text"
              className="text-input full-width"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g., Q1 Product Architecture Review"
            />
          </label>
          <label>
            <span>Project / Initiative (Optional)</span>
            <input
              type="text"
              className="text-input full-width"
              value={project}
              onChange={(e) => setProject(e.target.value)}
              placeholder="e.g., Client Portal"
            />
          </label>
        </div>

        <div className="mode-tabs-bar">
          <button
            type="button"
            className={`mode-tab ${captureMode === "audio_only" ? "active" : ""}`}
            onClick={() => setCaptureMode("audio_only")}
            disabled={status !== "Idle"}
          >
            <Mic size={15} /> Local Microphone (Audio Only)
          </button>
          <button
            type="button"
            className={`mode-tab ${captureMode === "audio_video" ? "active" : ""}`}
            onClick={() => setCaptureMode("audio_video")}
            disabled={status !== "Idle"}
          >
            <Monitor size={15} /> Screen Share + Mic (Audio & Video)
          </button>
        </div>

        <label className="consent-checkbox-row mb-16">
          <input
            type="checkbox"
            checked={consentConfirmed}
            onChange={(e) => setConsentConfirmed(e.target.checked)}
          />
          <span>
            I confirm that all meeting participants have been notified and
            consented to recording.
          </span>
        </label>

        <div className="recording-display">
          <div className="recording-information">
            <h3>{status === "Idle" ? "Ready to capture" : `Capture ${status}`}</h3>
            <p>
              {captureMode === "audio_video"
                ? "Captures permitted screen/window video + microphone."
                : "Captures local microphone input."}
            </p>
          </div>
          <div className="recording-timer">
            <Clock size={16} />
            <span>{formatTimer(seconds)}</span>
          </div>
        </div>

        <div className="meeting-controls mt-16">
          {status === "Idle" && (
            <button type="button" className="primary-button" onClick={startCapture}>
              <Mic size={16} /> Start Capture
            </button>
          )}
          {status === "Recording" && (
            <>
              <button type="button" className="secondary-button" onClick={pauseCapture}>
                <Pause size={16} /> Pause
              </button>
              <button type="button" className="danger-button" onClick={stopCapture}>
                <Square size={16} /> Stop Capture
              </button>
            </>
          )}
          {status === "Paused" && (
            <>
              <button type="button" className="primary-button" onClick={resumeCapture}>
                <Play size={16} /> Resume
              </button>
              <button type="button" className="danger-button" onClick={stopCapture}>
                <Square size={16} /> Stop Capture
              </button>
            </>
          )}
        </div>

        {audioUrl && status === "Idle" && (
          <div className="audio-playback-row mt-16">
            <audio controls src={audioUrl} />
            <a
              href={audioUrl}
              download={downloadName}
              className="secondary-button"
            >
              <Download size={15} /> Download Local File
            </a>
            <button
              type="button"
              className="primary-button"
              disabled={savingPipeline}
              onClick={saveMeetingAndRecording}
            >
              <Save size={15} />{" "}
              {savingPipeline
                ? "Processing AI Transcript & Summary..."
                : "Save, Transcribe & Summarize"}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
