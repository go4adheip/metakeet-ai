import { useEffect, useRef, useState } from "react";
import {
  Clock,
  Download,
  ExternalLink,
  Laptop,
  Mic,
  Monitor,
  Pause,
  Play,
  RefreshCw,
  Save,
  ShieldCheck,
  Square,
  Users,
  Video,
} from "lucide-react";
import { platformApi } from "../services/api";
import { usePlatform } from "../context/platformStore";
import { createMixedParticipantAudioStream } from "../services/desktopAudioCapture";
import { StatusBadge } from "../components/ui/Common";

export function LiveMeetingsPage() {
  const {
    pendingMeetingTrigger,
    setPendingMeetingTrigger,
    teamsMonitorState,
    autoRecordTeamsCalls,
    setAutoRecordTeamsCalls,
    autoCallEvent,
    setAutoCallEvent,
  } = usePlatform();
  const [title, setTitle] = useState("");
  const [project, setProject] = useState("");
  const [captureMode, setCaptureMode] = useState("audio_only"); // audio_only | audio_video | teams_participants
  const [consentConfirmed, setConsentConfirmed] = useState(false);
  const [teamsStatus, setTeamsStatus] = useState(null);
  const [teamsMeetings, setTeamsMeetings] = useState([]);
  const [syncingTeams, setSyncingTeams] = useState(false);
  const [authorizedTrigger, setAuthorizedTrigger] = useState(null);

  const [status, setStatus] = useState("Idle"); // Idle | Recording | Paused
  const [seconds, setSeconds] = useState(0);
  const [recordedBlob, setRecordedBlob] = useState(null);
  const [audioUrl, setAudioUrl] = useState(null);
  const [downloadName, setDownloadName] = useState("metakeet-capture.webm");
  const [savingPipeline, setSavingPipeline] = useState(false);
  const [liveSegments, setLiveSegments] = useState([]);
  const [liveTranscribing, setLiveTranscribing] = useState(false);
  const [feedback, setFeedback] = useState("");
  const [error, setError] = useState("");

  const recorderRef = useRef(null);
  const streamRef = useRef(null);
  const cleanupStreamRef = useRef(null);
  const liveChunkTimerRef = useRef(null);
  const liveChunkRecorderRef = useRef(null);
  const liveActiveRef = useRef(false);
  const chunksRef = useRef([]);
  const timerRef = useRef(null);
  const autoCallActiveRef = useRef(false);
  const autoStopUploadRef = useRef(false);
  const callEndConsecutiveIdleRef = useRef(0);
  const isElectronDesktop = Boolean(window.metakeetDesktop?.isElectron);

  useEffect(() => {
    platformApi
      .getTeamsStatus()
      .then(setTeamsStatus)
      .catch(() => {});

    platformApi
      .listPendingMeetingTriggers()
      .then((res) => {
        const firstPending = (res.triggers || []).find(
          (t) => t.status === "pending" || t.status === "prompted"
        );
        if (firstPending && !pendingMeetingTrigger) {
          setPendingMeetingTrigger(firstPending);
        }
      })
      .catch(() => {});
  }, [pendingMeetingTrigger, setPendingMeetingTrigger]);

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

  const stopLiveTranscriptionLoop = () => {
    liveActiveRef.current = false;
    if (liveChunkTimerRef.current) {
      clearTimeout(liveChunkTimerRef.current);
      liveChunkTimerRef.current = null;
    }
    if (
      liveChunkRecorderRef.current &&
      liveChunkRecorderRef.current.state !== "inactive"
    ) {
      try {
        liveChunkRecorderRef.current.stop();
      } catch {
        // ignore stop errors
      }
    }
    liveChunkRecorderRef.current = null;
  };

  const runLiveAudioWindow = (sourceStream) => {
    if (!liveActiveRef.current || !sourceStream) return;
    const audioTracks = sourceStream.getAudioTracks();
    if (!audioTracks.length) return;

    const clonedTracks = audioTracks.map((t) => t.clone());
    const windowStream = new MediaStream(clonedTracks);
    const windowChunks = [];

    let snippetRec;
    try {
      snippetRec = new MediaRecorder(windowStream);
    } catch {
      clonedTracks.forEach((t) => t.stop());
      return;
    }

    liveChunkRecorderRef.current = snippetRec;
    snippetRec.ondataavailable = (ev) => {
      if (ev.data && ev.data.size > 0) windowChunks.push(ev.data);
    };

    snippetRec.onstop = async () => {
      clonedTracks.forEach((t) => t.stop());
      const blob = new Blob(windowChunks, {
        type: snippetRec.mimeType || "audio/webm",
      });
      if (blob.size > 1024) {
        setLiveTranscribing(true);
        try {
          const form = new FormData();
          form.append("audio", blob, `live-chunk-${Date.now()}.webm`);
          form.append("language", "en-IN");
          const res = await platformApi.transcribeAudioFile(form);
          const clean = String(res?.text || "").trim();
          if (clean) {
            const stamp = new Date().toLocaleTimeString([], {
              hour: "2-digit",
              minute: "2-digit",
              second: "2-digit",
            });
            setLiveSegments((prev) => [
              ...prev,
              {
                id: `live_${Date.now()}`,
                time: stamp,
                speaker: "Speaker",
                text: clean,
              },
            ]);
          }
        } catch {
          // Non-fatal: full master recording is still preserved for post-call STT
        } finally {
          setLiveTranscribing(false);
        }
      }
      if (liveActiveRef.current) {
        runLiveAudioWindow(sourceStream);
      }
    };

    snippetRec.start();
    liveChunkTimerRef.current = setTimeout(() => {
      if (snippetRec.state === "recording") {
        snippetRec.stop();
      }
    }, 9000);
  };

  const startCapture = async (options = {}) => {
    const { forceConsent = false, modeOverride = null, autoTitle = "" } =
      options && typeof options.preventDefault !== "function" ? options : {};
    const effectiveConsent = forceConsent || consentConfirmed;
    const effectiveMode = modeOverride || captureMode;

    setError("");
    setFeedback("");
    if (!effectiveConsent) {
      setError("Participant recording consent must be confirmed before starting capture.");
      return;
    }

    try {
      chunksRef.current = [];
      setLiveSegments([]);
      setRecordedBlob(null);
      setAudioUrl(null);
      setSeconds(0);
      if (forceConsent) setConsentConfirmed(true);
      if (modeOverride) setCaptureMode(modeOverride);
      if (autoTitle && !title.trim()) setTitle(autoTitle);

      let stream;
      let stopCleanup = null;
      if (effectiveMode === "teams_participants" || effectiveMode === "audio_video") {
        const mixed = await createMixedParticipantAudioStream({
          includeVideo: effectiveMode === "audio_video",
        });
        stream = mixed.stream;
        stopCleanup = mixed.stopAll;
        if (!mixed.hasSystemAudio) {
          setFeedback(
            "Capturing microphone audio (no system audio track detected from Teams/display)."
          );
        } else if (!mixed.hasMicrophoneAudio) {
          setFeedback("Capturing system/Teams audio (no local microphone track detected).");
        }
      } else {
        stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      }

      streamRef.current = stream;
      cleanupStreamRef.current = stopCleanup;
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
          if (autoStopUploadRef.current) {
            autoStopUploadRef.current = false;
            uploadRecordingAndRunMom(blob);
          }
        }
        if (cleanupStreamRef.current) {
          cleanupStreamRef.current();
          cleanupStreamRef.current = null;
        } else {
          stream.getTracks().forEach((t) => t.stop());
        }
        streamRef.current = null;
      };

      recorder.start();
      setStatus("Recording");
      timerRef.current = setInterval(() => setSeconds((s) => s + 1), 1000);
      liveActiveRef.current = true;
      runLiveAudioWindow(stream);
    } catch (err) {
      setError(err.message || "Unable to access microphone or screen capture.");
      setStatus("Idle");
    }
  };

  const pauseCapture = () => {
    if (recorderRef.current?.state === "recording") {
      recorderRef.current.pause();
      clearInterval(timerRef.current);
      stopLiveTranscriptionLoop();
      setStatus("Paused");
    }
  };

  const resumeCapture = () => {
    if (recorderRef.current?.state === "paused") {
      recorderRef.current.resume();
      timerRef.current = setInterval(() => setSeconds((s) => s + 1), 1000);
      liveActiveRef.current = true;
      runLiveAudioWindow(streamRef.current);
      setStatus("Recording");
    }
  };

  const stopCapture = () => {
    clearInterval(timerRef.current);
    stopLiveTranscriptionLoop();
    if (recorderRef.current && recorderRef.current.state !== "inactive") {
      recorderRef.current.stop();
    }
    setStatus("Idle");
  };

  const uploadRecordingAndRunMom = async (blobOverride = null) => {
    const targetBlob = blobOverride || recordedBlob;
    if (!targetBlob) return;
    setError("");
    setFeedback("Saving recording and running Faster-Whisper + Ollama AI pipeline...");
    setSavingPipeline(true);
    try {
      const mtgRes = await platformApi.createMeeting({
        title:
          title.trim() ||
          authorizedTrigger?.title ||
          `Meeting (${new Date().toLocaleString()})`,
        project: project.trim(),
        durationMinutes: Math.max(1, Math.round(seconds / 60)),
        status: "Completed",
        captureMode,
        teamsMeetingId: authorizedTrigger?.graphEventId || "",
        participants: [{ displayName: "Local Host", consentConfirmed: true }],
      });

      const form = new FormData();
      form.append(
        "media",
        targetBlob,
        `meeting-${Date.now()}.webm`
      );
      form.append("meetingId", mtgRes.meeting.id);
      form.append(
        "recordingType",
        captureMode === "audio_video" ? "audio_video" : "audio_only"
      );
      form.append("durationSeconds", String(seconds));
      form.append("consentConfirmed", "true");
      form.append("language", "en-IN");

      const uploadRes = await platformApi.uploadRecording(form);
      if (authorizedTrigger?.id && !String(authorizedTrigger.id).startsWith("local_")) {
        platformApi
          .updateMeetingTriggerStatus(authorizedTrigger.id, {
            status: "completed",
            meetingId: mtgRes.meeting.id,
          })
          .catch(() => {});
      }
      window.metakeetDesktop?.stopTeamsMonitor?.();
      setAuthorizedTrigger(null);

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

  const saveMeetingAndRecording = () => uploadRecordingAndRunMom(null);

  const authorizeAndLaunchTeams = async (triggerPayload) => {
    setError("");
    const activeTrig = triggerPayload || pendingMeetingTrigger;
    if (!activeTrig) return;

    setTitle(activeTrig.title || "Scheduled Microsoft Teams Meeting");
    setConsentConfirmed(true);
    setCaptureMode("teams_participants");
    setAuthorizedTrigger(activeTrig);
    setPendingMeetingTrigger(null);

    if (activeTrig.id && !String(activeTrig.id).startsWith("local_")) {
      platformApi
        .updateMeetingTriggerStatus(activeTrig.id, { status: "accepted" })
        .catch(() => {});
    }

    if (window.metakeetDesktop?.launchTeamsMeeting) {
      const res = await window.metakeetDesktop.launchTeamsMeeting({
        joinUrl: activeTrig.joinUrl,
        title: activeTrig.title,
      });
      if (res?.launched) {
        setFeedback(
          `Opened Microsoft Teams for "${activeTrig.title}". Join the meeting in Teams — METAKEET AI is monitoring call status to capture all participants' audio.`
        );
      } else {
        setError(res?.error || "Could not launch Microsoft Teams desktop app.");
      }
    } else if (activeTrig.joinUrl) {
      window.open(activeTrig.joinUrl, "_blank", "noopener,noreferrer");
      setFeedback(
        `Opened meeting link for "${activeTrig.title}". Start All-Participant Audio Capture once inside the call.`
      );
    }
  };

  const dismissTrigger = async () => {
    if (
      pendingMeetingTrigger?.id &&
      !String(pendingMeetingTrigger.id).startsWith("local_")
    ) {
      platformApi
        .updateMeetingTriggerStatus(pendingMeetingTrigger.id, { status: "dismissed" })
        .catch(() => {});
    }
    setPendingMeetingTrigger(null);
  };

  useEffect(() => {
    const snap = teamsMonitorState;
    if (!snap) return;

    const timer = setTimeout(() => {
      if (snap.inActiveCall) {
        callEndConsecutiveIdleRef.current = 0;
        if (!autoCallActiveRef.current && status === "Idle" && (authorizedTrigger || autoRecordTeamsCalls)) {
          autoCallActiveRef.current = true;
          const detectedTitle =
            authorizedTrigger?.title ||
            (snap.matchedTitle && !snap.matchedTitle.includes("Active Audio")
              ? snap.matchedTitle.replace(/\s*\|\s*Microsoft Teams$/i, "")
              : "") ||
            `Microsoft Teams Meeting (${new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })})`;
          if (
            authorizedTrigger?.id &&
            !String(authorizedTrigger.id).startsWith("local_")
          ) {
            platformApi
              .updateMeetingTriggerStatus(authorizedTrigger.id, { status: "recording" })
              .catch(() => {});
          }
          startCapture({
            forceConsent: true,
            modeOverride: "teams_participants",
            autoTitle: detectedTitle,
          });
          setFeedback(
            `Active Teams call detected (${snap.matchedTitle || snap.detectionReason || "Meeting"}) — recording Teams system audio + microphone.`
          );
        }
      } else if (autoCallActiveRef.current && status === "Recording") {
        callEndConsecutiveIdleRef.current += 1;
        // Require 2 consecutive idle polls (~6s) to avoid stopping on transient Teams window updates
        if (callEndConsecutiveIdleRef.current >= 2) {
          autoCallActiveRef.current = false;
          callEndConsecutiveIdleRef.current = 0;
          autoStopUploadRef.current = true;
          stopCapture();
          setFeedback("Teams call ended — saving audio, transcribing, and generating MOM + email draft...");
        }
      }
    }, 0);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [teamsMonitorState, authorizedTrigger, status, autoRecordTeamsCalls]);

  useEffect(() => {
    if (!autoCallEvent) return;
    const timer = setTimeout(() => {
      if (status === "Idle" && !autoCallActiveRef.current) {
        autoCallActiveRef.current = true;
        callEndConsecutiveIdleRef.current = 0;
        const detectedTitle =
          autoCallEvent.matchedTitle && !autoCallEvent.matchedTitle.includes("Active Audio")
            ? autoCallEvent.matchedTitle.replace(/\s*\|\s*Microsoft Teams$/i, "")
            : `Microsoft Teams Meeting (${new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })})`;
        setAutoCallEvent(null);
        startCapture({
          forceConsent: true,
          modeOverride: "teams_participants",
          autoTitle: detectedTitle,
        });
        setFeedback(
          `Joined Teams call (${autoCallEvent.matchedTitle || "Active Call"}) — automatic audio recording active.`
        );
      }
    }, 0);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoCallEvent, status]);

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

      {pendingMeetingTrigger && (
        <div className="content-card mb-20">
          <div className="card-heading">
            <div>
              <h3>Scheduled Teams Meeting Triggered ({pendingMeetingTrigger.source})</h3>
              <p>
                <strong>{pendingMeetingTrigger.title}</strong>
                {pendingMeetingTrigger.startTime
                  ? ` · ${new Date(pendingMeetingTrigger.startTime).toLocaleString()}`
                  : ""}
              </p>
            </div>
            <StatusBadge label="Authorization Required" variant="warning" />
          </div>
          <p className="mb-16">
            METAKEET AI will open Microsoft Teams on your laptop, monitor when you join,
            and capture all participants&apos; audio (system loopback + mic). It will never
            auto-join without your authorization.
          </p>
          <div className="header-actions">
            <button
              type="button"
              className="primary-button"
              onClick={() => authorizeAndLaunchTeams(pendingMeetingTrigger)}
            >
              <Video size={14} /> Authorize: Open Teams & Monitor Call
            </button>
            <button type="button" className="secondary-button" onClick={dismissTrigger}>
              Dismiss
            </button>
          </div>
        </div>
      )}

      {(isElectronDesktop || teamsMonitorState?.monitoring) && (
        <div className="content-card mb-20">
          <div className="info-banner mb-12">
            <Laptop size={16} />
            <span>
              <strong>Windows Desktop Companion Active:</strong> WASAPI system loopback
              enabled for all-participant Teams audio capture.{" "}
              {teamsMonitorState?.monitoring
                ? teamsMonitorState.inActiveCall
                  ? `In active Teams call (${teamsMonitorState.matchedTitle || teamsMonitorState.detectionReason}).`
                  : teamsMonitorState.teamsRunning
                  ? "Teams desktop detected — waiting for call join."
                  : "Background monitor watching for Microsoft Teams calls..."
                : "Ready to monitor Microsoft Teams calls automatically."}
            </span>
          </div>
          <label className="consent-checkbox-row">
            <input
              type="checkbox"
              checked={autoRecordTeamsCalls}
              onChange={(e) => setAutoRecordTeamsCalls(e.target.checked)}
            />
            <span>
              Auto-detect active Microsoft Teams calls and automatically record system audio + microphone
            </span>
          </label>
        </div>
      )}

      <div className="info-banner mb-20">
        <ShieldCheck size={16} />
        <span>
          <strong>Microsoft Teams Media Boundary:</strong> Local microphone capture
          records only your device audio. Select{" "}
          <strong>All Teams Participants (System Audio + Mic)</strong> in the Windows
          Desktop Companion (or share system/tab audio in browser) to capture remote
          participants.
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
                      <div className="header-actions">
                        <button
                          type="button"
                          className="primary-button"
                          onClick={() =>
                            authorizeAndLaunchTeams({
                              id: `local_${m.graphEventId}`,
                              graphEventId: m.graphEventId,
                              title: m.title,
                              joinUrl: m.joinUrl,
                              startTime: m.startTime,
                              source: "calendar",
                            })
                          }
                        >
                          <Video size={14} /> Open in Teams Desktop
                        </button>
                        <button
                          type="button"
                          className="secondary-button"
                          onClick={() => importMeeting(m)}
                        >
                          Import to PostgreSQL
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
            className={`mode-tab ${captureMode === "teams_participants" ? "active" : ""}`}
            onClick={() => setCaptureMode("teams_participants")}
            disabled={status !== "Idle"}
          >
            <Users size={15} /> All Teams Participants (System Audio + Mic)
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
              {captureMode === "teams_participants"
                ? "Captures Windows system loopback audio (all Teams participants) + microphone."
                : captureMode === "audio_video"
                ? "Captures permitted screen/window video + system audio + microphone."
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

        {(status === "Recording" || liveSegments.length > 0) && (
          <div className="content-card mt-16">
            <div className="card-heading">
              <div>
                <h3>Live Meeting Transcription (Faster-Whisper)</h3>
                <p>
                  Streaming 9-second audio windows without interrupting Microsoft
                  Teams; full recording is processed for MOM on stop.
                </p>
              </div>
              <StatusBadge
                label={liveTranscribing ? "Transcribing..." : "Live STT Active"}
                variant={liveTranscribing ? "blue" : "success"}
              />
            </div>
            {liveSegments.length === 0 ? (
              <p className="muted">Listening for speech...</p>
            ) : (
              <div className="notes-list">
                {liveSegments.map((seg) => (
                  <div className="note-card" key={seg.id}>
                    <div className="note-head">
                      <strong>{seg.speaker}</strong>
                      <span>{seg.time}</span>
                    </div>
                    <p>{seg.text}</p>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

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
