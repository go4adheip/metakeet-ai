import { useState } from "react";
import {
  AudioLines,
  Calendar,
  CheckCircle2,
  CheckSquare,
  Clock,
  Download,
  FileText,
  FlaskConical,
  GitCompareArrows,
  Headphones,
  Mail,
  Mic,
  MicOff,
  Monitor,
  Pause,
  Play,
  Radio,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  Square,
  Users,
  Video,
} from "lucide-react";
import { useApp } from "../context/appContextStore";
import { StatusBadge } from "../components/ui/Common";
import { MeetingMediaManager } from "../modules/meetingIntelligence/MeetingMediaManager";
import { formatMeetingDate } from "../utils/metrics";

export function LiveMeetingsPage() {
  const {
    meetings,
    navigateTo,
    openMeetingSummary,
    generateEmailForMeeting,
    meetingStatus,
    recordingTime,
    recordingError,
    audioUrl,
    startMeeting,
    pauseMeeting,
    resumeMeeting,
    stopMeeting,
    downloadRecording,
    simStatus,
    simSeconds,
    simTranscript,
    simVisualSlide,
    simDiscussionPoints,
    simDecisions,
    simExtractedActions,
    startSimulation,
    pauseSimulation,
    resumeSimulation,
    stopSimulation,
    resetSimulation,
  } = useApp();

  const [captureTab, setCaptureTab] = useState("simulation"); // simulation | microphone
  const [consentConfirmed, setConsentConfirmed] = useState(true);
  const [selectedDemoId, setSelectedDemoId] = useState("mtg_weekly_ops_current");

  const demoMeeting =
    meetings.find((m) => m.id === selectedDemoId) || meetings[0];
  const upcomingMeetings = meetings.filter(
    (m) => m.status === "Scheduled" || m.id === "mtg_weekly_ops_current"
  );

  const formatTime = (seconds) => {
    const hours = Math.floor(seconds / 3600);
    const minutes = Math.floor((seconds % 3600) / 60);
    const remainingSeconds = seconds % 60;
    return [hours, minutes, remainingSeconds]
      .map((value) => String(value).padStart(2, "0"))
      .join(":");
  };

  const activeSpeaker =
    simTranscript.length > 0
      ? simTranscript[simTranscript.length - 1].speaker
      : "Waiting to start";

  return (
    <div className="live-page">
      <div className="page-heading">
        <div>
          <p className="eyebrow">MEETING CONTROL CENTER</p>
          <h1>Live Meetings</h1>
          <p>
            Capture permitted audio and shared screens, or run the interactive
            Demonstration Workflow without Microsoft Teams credentials.
          </p>
        </div>

        <div className="header-actions">
          <a
            href="/?teamsSidePanel=1"
            target="_blank"
            rel="noreferrer"
            className="secondary-button"
          >
            <Video size={16} />
            Preview Teams Side Panel
          </a>
          <button
            type="button"
            className="secondary-button"
            onClick={() => navigateTo("Integrations")}
          >
            <Headphones size={16} />
            Teams Integration Setup
          </button>
        </div>
      </div>

      {/* Top Row: Teams Connection & Upcoming/Demo Meeting Selector */}
      <div className="live-top-grid">
        <div className="content-card">
          <div className="teams-connection">
            <div className="connection-icon">
              <Video size={20} />
            </div>
            <div className="connection-details">
              <h4>Microsoft Teams Meeting & Media Status</h4>
              <p>
                Entra ID credentials and Teams Cloud Media Bot are not configured
                yet. Use Demonstration Mode below or local microphone capture.
              </p>
            </div>
            <StatusBadge label="Configuration Required" variant="warning" />
          </div>

          <div className="recording-notice">
            <ShieldCheck size={16} />
            <span>
              <strong>Consent & Architecture Boundary:</strong> Browser/Electron
              microphone capture records your local microphone only—not remote
              Teams participants. Full participant audio and screen-share
              streams require Teams Graph / Real-Time Media permissions and
              participant consent.
            </span>
          </div>

          <label className="consent-checkbox-row">
            <input
              type="checkbox"
              checked={consentConfirmed}
              onChange={(e) => setConsentConfirmed(e.target.checked)}
            />
            <span>
              I confirm recording notice & participant consent requirements are
              acknowledged for this session.
            </span>
          </label>
        </div>

        <div className="content-card">
          <div className="card-heading">
            <div>
              <h3>Active & Upcoming Meetings</h3>
              <p>Select a meeting to inspect or launch in Live Control Center</p>
            </div>
          </div>

          <div className="upcoming-list">
            {upcomingMeetings.map((mtg) => (
              <button
                key={mtg.id}
                type="button"
                className={`upcoming-item ${
                  selectedDemoId === mtg.id ? "selected" : ""
                }`}
                onClick={() => setSelectedDemoId(mtg.id)}
              >
                <div>
                  <strong>{mtg.title}</strong>
                  <span>
                    <Calendar size={12} /> {formatMeetingDate(mtg.date)} ·{" "}
                    <Users size={12} /> {mtg.participants.length} participants
                  </span>
                </div>
                <StatusBadge
                  label={
                    mtg.id === "mtg_weekly_ops_current" ? "Demo Ready" : mtg.status
                  }
                  variant={
                    mtg.id === "mtg_weekly_ops_current" ? "blue" : "neutral"
                  }
                />
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Mode Switcher */}
      <div className="mode-tabs-bar">
        <button
          type="button"
          className={`mode-tab ${captureTab === "simulation" ? "active" : ""}`}
          onClick={() => setCaptureTab("simulation")}
        >
          <FlaskConical size={16} />
          Demo Mode: Simulated Audio + Screen-Share Meeting
        </button>
        <button
          type="button"
          className={`mode-tab ${captureTab === "microphone" ? "active" : ""}`}
          onClick={() => setCaptureTab("microphone")}
        >
          <Mic size={16} />
          Local Microphone Recording (Device Audio Only)
        </button>
      </div>

      {captureTab === "simulation" ? (
        <div className="simulation-workspace">
          {/* Simulation Control Bar */}
          <div className="meeting-status-card">
            <div className="meeting-status-top">
              <div>
                <div className="demo-banner-inline">
                  <FlaskConical size={13} />
                  <span>DEMO DATA — SIMULATED TEAMS AUDIO & SCREEN CAPTURE</span>
                </div>
                <h2>{demoMeeting?.title || "Weekly Business Operations Review"}</h2>
                <p>
                  Participants:{" "}
                  {demoMeeting?.participants.join(", ") ||
                    "Aarav Sharma, Rahul Verma, Priya Nair, Vikram Mehta"}
                </p>
              </div>

              <div className="sim-status-right">
                <div
                  className={`status-badge ${
                    simStatus === "Running"
                      ? "status-recording"
                      : simStatus === "Paused"
                      ? "status-paused"
                      : simStatus === "Completed"
                      ? "badge-success"
                      : ""
                  }`}
                >
                  <span className="status-dot"></span>
                  {simStatus === "Running"
                    ? "Simulating Live"
                    : simStatus === "Completed"
                    ? "Simulation Complete"
                    : simStatus}
                </div>
                <div className="recording-timer">
                  <Clock size={16} />
                  <span>{formatTime(simSeconds)}</span>
                </div>
              </div>
            </div>

            <div className="sim-telemetry-strip">
              <div className="telemetry-pill">
                <Radio size={14} />
                <span>
                  Active Speaker: <strong>{activeSpeaker}</strong>
                </span>
              </div>
              <div className="telemetry-pill">
                <Monitor size={14} />
                <span>
                  Screen Share:{" "}
                  <strong>
                    {simVisualSlide ? simVisualSlide.type : "Waiting for share"}
                  </strong>
                </span>
              </div>
              <div className="telemetry-pill">
                <Sparkles size={14} />
                <span>
                  Extracted Actions: <strong>{simExtractedActions.length}</strong>
                </span>
              </div>
            </div>

            <div className="meeting-controls">
              {(simStatus === "Idle" || simStatus === "Completed") && (
                <button
                  type="button"
                  className="primary-button live-recording-button"
                  disabled={!consentConfirmed}
                  onClick={startSimulation}
                >
                  <Play size={17} />
                  {simStatus === "Completed"
                    ? "Replay Simulated Meeting"
                    : "Start Simulated Meeting"}
                </button>
              )}

              {simStatus === "Running" && (
                <>
                  <button
                    type="button"
                    className="secondary-button"
                    onClick={pauseSimulation}
                  >
                    <Pause size={16} />
                    Pause
                  </button>
                  <button
                    type="button"
                    className="danger-button"
                    onClick={stopSimulation}
                  >
                    <Square size={16} />
                    Stop Recording
                  </button>
                </>
              )}

              {simStatus === "Paused" && (
                <>
                  <button
                    type="button"
                    className="primary-button"
                    onClick={resumeSimulation}
                  >
                    <Play size={16} />
                    Resume
                  </button>
                  <button
                    type="button"
                    className="danger-button"
                    onClick={stopSimulation}
                  >
                    <Square size={16} />
                    Stop Recording
                  </button>
                </>
              )}

              {simStatus !== "Idle" && (
                <button
                  type="button"
                  className="secondary-button"
                  onClick={resetSimulation}
                >
                  <RotateCcw size={15} />
                  Reset
                </button>
              )}
            </div>

            {simStatus === "Completed" && (
              <div className="post-meeting-workflow">
                <div className="post-workflow-label">
                  <CheckCircle2 size={16} />
                  <span>
                    Simulated meeting stopped. Choose the next intelligence step:
                  </span>
                </div>
                <div className="post-workflow-actions">
                  <button
                    type="button"
                    className="primary-button"
                    onClick={() => openMeetingSummary("mtg_weekly_ops_current")}
                  >
                    <FileText size={15} />
                    Generate AI Meeting Summary
                  </button>
                  <button
                    type="button"
                    className="secondary-button"
                    onClick={() =>
                      generateEmailForMeeting("mtg_weekly_ops_current", true)
                    }
                  >
                    <Mail size={15} />
                    Generate Follow-Up Email
                  </button>
                  <button
                    type="button"
                    className="secondary-button"
                    onClick={() => navigateTo("Meeting History")}
                  >
                    <GitCompareArrows size={15} />
                    Compare with Previous Meeting
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Live Transcript + Screen-Share Visual + Live Intelligence */}
          <div className="simulation-columns">
            {/* Live Simulated Transcript */}
            <div className="content-card">
              <div className="card-heading">
                <div>
                  <h3>Live Simulated Transcript</h3>
                  <p>Speaker-diarized stream (10-second scripted demo)</p>
                </div>
                <StatusBadge label="DEMO DATA" variant="warning" />
              </div>

              {simTranscript.length === 0 ? (
                <div className="sim-empty-box">
                  <AudioLines size={24} />
                  <p>
                    Click <strong>Start Simulated Meeting</strong> to stream live
                    conversations between Aarav, Rahul, Priya, and Vikram.
                  </p>
                </div>
              ) : (
                <div className="live-transcript-feed">
                  {simTranscript.map((line) => (
                    <div
                      key={line.id}
                      className={`transcript-line ${
                        line.important ? "is-important" : ""
                      }`}
                    >
                      <div className="transcript-line-meta">
                        <span className="transcript-time">{line.time}</span>
                        <strong>{line.speaker}</strong>
                        <span className="transcript-role">{line.role}</span>
                        {line.important && (
                          <StatusBadge label="Important" variant="blue" />
                        )}
                      </div>
                      <p>&ldquo;{line.text}&rdquo;</p>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Visual Screen-Share Intelligence + Live Extractions */}
            <div className="sim-right-stack">
              <div className="content-card">
                <div className="card-heading">
                  <div>
                    <h3>Screen-Sharing Visual Intelligence</h3>
                    <p>Simulated presentation & sprint dashboard OCR</p>
                  </div>
                  <Monitor size={16} className="insight-sparkle" />
                </div>

                {!simVisualSlide ? (
                  <div className="sim-empty-box compact">
                    <Monitor size={22} />
                    <p>Shared screen frames & OCR insights will appear here.</p>
                  </div>
                ) : (
                  <div className="visual-share-frame">
                    <div className="visual-share-header">
                      <strong>{simVisualSlide.title}</strong>
                      <StatusBadge label={simVisualSlide.type} variant="blue" />
                    </div>
                    <div className="visual-progress-mock">
                      <div className="visual-progress-label">
                        <span>Sprint Completion Detected</span>
                        <strong>{simVisualSlide.completionPct}%</strong>
                      </div>
                      <div className="progress-track">
                        <div
                          className="progress-fill"
                          style={{ width: `${simVisualSlide.completionPct}%` }}
                        />
                      </div>
                      {simVisualSlide.storiesDone && (
                        <small>{simVisualSlide.storiesDone}</small>
                      )}
                    </div>
                    <ul className="visual-ocr-list">
                      {simVisualSlide.highlights.map((h, i) => (
                        <li key={i}>{h}</li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>

              <div className="content-card">
                <div className="card-heading">
                  <div>
                    <h3>Live Decisions & Action Extraction</h3>
                    <p>Automatically identified from audio + visual context</p>
                  </div>
                </div>

                <div className="live-extractions-block">
                  <h4>Key Discussion Points ({simDiscussionPoints.length})</h4>
                  {simDiscussionPoints.length === 0 ? (
                    <p className="muted-line">Waiting for discussion signals...</p>
                  ) : (
                    <ul>
                      {simDiscussionPoints.map((pt, idx) => (
                        <li key={idx}>{pt}</li>
                      ))}
                    </ul>
                  )}

                  <h4>Decisions ({simDecisions.length})</h4>
                  {simDecisions.length === 0 ? (
                    <p className="muted-line">No decisions locked yet...</p>
                  ) : (
                    <ul>
                      {simDecisions.map((dec, idx) => (
                        <li key={idx}>{dec}</li>
                      ))}
                    </ul>
                  )}

                  <h4>Extracted Action Items ({simExtractedActions.length})</h4>
                  {simExtractedActions.length === 0 ? (
                    <p className="muted-line">No tasks extracted yet...</p>
                  ) : (
                    <div className="mini-action-cards">
                      {simExtractedActions.map((act, idx) => (
                        <div className="mini-action-card" key={idx}>
                          <CheckSquare size={14} />
                          <div>
                            <strong>{act.title}</strong>
                            <span>
                              {act.assignee} · {act.deadlineLabel}
                            </span>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>
      ) : (
        /* Preserved Local Microphone Recorder */
        <div className="meeting-status-card">
          <div className="meeting-status-top">
            <div>
              <span className="section-label">LOCAL DEVICE AUDIO CAPTURE</span>
              <h2>Browser / Desktop Microphone Recording</h2>
              <p>
                Records your local microphone directly into a downloadable
                WebM audio clip and logs a session on your Dashboard.
              </p>
            </div>

            <div
              className={`status-badge ${
                meetingStatus === "Recording"
                  ? "status-recording"
                  : meetingStatus === "Paused"
                  ? "status-paused"
                  : ""
              }`}
            >
              <span className="status-dot"></span>
              {meetingStatus}
            </div>
          </div>

          <div className="recording-display">
            <div className="recording-icon">
              {meetingStatus === "Recording" ? (
                <AudioLines size={32} />
              ) : (
                <Mic size={32} />
              )}
            </div>

            <div className="recording-information">
              <h3>
                {meetingStatus === "Recording"
                  ? "Microphone recording in progress"
                  : meetingStatus === "Paused"
                  ? "Recording paused"
                  : "Ready for local microphone capture"}
              </h3>
              <p>
                {meetingStatus === "Recording"
                  ? "Capturing local microphone input only."
                  : meetingStatus === "Paused"
                  ? "Resume or stop to save your audio file."
                  : "Click Start Live Audio Recording to test microphone capture."}
              </p>
            </div>

            <div className="recording-timer">
              <Clock size={17} />
              <span>{formatTime(recordingTime)}</span>
            </div>
          </div>

          {recordingError && (
            <div className="recording-error">
              <MicOff size={17} />
              {recordingError}
            </div>
          )}

          <div className="meeting-action-area">
            <div className="meeting-controls">
              {meetingStatus === "Not Recording" && (
                <button
                  type="button"
                  className="primary-button live-recording-button"
                  disabled={!consentConfirmed}
                  onClick={startMeeting}
                >
                  <Mic size={18} />
                  Start Live Audio Recording
                </button>
              )}

              {meetingStatus === "Recording" && (
                <>
                  <button
                    type="button"
                    className="secondary-button"
                    onClick={pauseMeeting}
                  >
                    <Pause size={17} />
                    Pause Recording
                  </button>
                  <button
                    type="button"
                    className="danger-button"
                    onClick={stopMeeting}
                  >
                    <Square size={16} />
                    Stop Recording
                  </button>
                </>
              )}

              {meetingStatus === "Paused" && (
                <>
                  <button
                    type="button"
                    className="primary-button"
                    onClick={resumeMeeting}
                  >
                    <Play size={17} />
                    Resume Recording
                  </button>
                  <button
                    type="button"
                    className="danger-button"
                    onClick={stopMeeting}
                  >
                    <Square size={16} />
                    Stop Recording
                  </button>
                </>
              )}
            </div>

            {audioUrl && meetingStatus === "Not Recording" && (
              <div className="audio-playback-row">
                <audio controls src={audioUrl} />
                <button
                  type="button"
                  className="download-button"
                  onClick={downloadRecording}
                >
                  <Download size={16} />
                  Download Recording (.webm)
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      <MeetingMediaManager consentConfirmed={consentConfirmed} />
    </div>
  );
}
