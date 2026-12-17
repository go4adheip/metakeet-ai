import { useEffect, useState } from "react";
import { app as teamsApp } from "@microsoft/teams-js";
import {
  AudioLines,
  CheckSquare,
  Clock,
  FileText,
  FlaskConical,
  Mail,
  Pause,
  Play,
  Radio,
  Sparkles,
  Square,
  Users,
} from "lucide-react";
import { DEMO_SIMULATION_STEPS } from "../../data/demoData";
import { StatusBadge } from "../../components/ui/Common";
import "../modules.css";

/**
 * Microsoft Teams Meeting Side Panel (meetingSidePanel context).
 * Uses @microsoft/teams-js when running inside Microsoft Teams, and falls back
 * transparently to Demonstration Mode when previewed outside Teams.
 */
export function TeamsSidePanel({ onNavigateMain }) {
  const [teamsContext, setTeamsContext] = useState({
    initialized: false,
    inTeamsHost: false,
    meetingId: "demo-teams-mtg-001",
    meetingTitle: "Weekly Business Operations Review",
    userName: "Aarav Sharma",
    frameContext: "meetingSidePanel (Demo Preview)",
  });

  const [status, setStatus] = useState("Idle"); // Idle | Recording | Paused | Stopped
  const [seconds, setSeconds] = useState(0);
  const [postOutput, setPostOutput] = useState(null);

  useEffect(() => {
    let mounted = true;
    async function initTeams() {
      try {
        await teamsApp.initialize();
        const ctx = await teamsApp.getContext();
        if (!mounted) return;
        setTeamsContext({
          initialized: true,
          inTeamsHost: true,
          meetingId: ctx?.meeting?.id || "teams-meeting-id-unavailable",
          meetingTitle: ctx?.chat?.topic || "Microsoft Teams Meeting",
          userName: ctx?.user?.displayName || ctx?.user?.userPrincipalName || "Teams User",
          frameContext: ctx?.page?.frameContext || "meetingSidePanel",
        });
      } catch {
        if (!mounted) return;
        setTeamsContext((prev) => ({
          ...prev,
          initialized: true,
          inTeamsHost: false,
        }));
      }
    }
    initTeams();
    return () => {
      mounted = false;
    };
  }, []);

  useEffect(() => {
    if (status !== "Recording") return undefined;
    const timer = setInterval(() => {
      setSeconds((s) => s + 1);
    }, 1000);
    return () => clearInterval(timer);
  }, [status]);

  const activeSteps =
    status === "Idle"
      ? []
      : status === "Stopped"
      ? DEMO_SIMULATION_STEPS
      : DEMO_SIMULATION_STEPS.filter((s) => s.second <= seconds);

  const discussionPoints = activeSteps
    .filter((s) => s.discussionPoint)
    .map((s) => s.discussionPoint);
  const decisions = activeSteps
    .filter((s) => s.decision)
    .map((s) => s.decision);
  const actions = activeSteps
    .filter((s) => s.extractedAction)
    .map((s) => s.extractedAction);

  const fmt = (s) =>
    `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(
      2,
      "0"
    )}`;

  return (
    <div className="teams-panel-shell">
      <header className="teams-panel-header">
        <div className="teams-brand-row">
          <div className="brand-icon small">
            <AudioLines size={17} />
          </div>
          <div>
            <h2>METAKEET AI</h2>
            <span>TEAMS MEETING SIDE PANEL</span>
          </div>
        </div>

        <StatusBadge
          label={teamsContext.inTeamsHost ? "Teams Host Active" : "DEMO MODE"}
          variant={teamsContext.inTeamsHost ? "success" : "warning"}
        />
      </header>

      {!teamsContext.inTeamsHost && (
        <div className="teams-demo-note">
          <FlaskConical size={13} />
          <span>
            Running outside Microsoft Teams host — showing{" "}
            <strong>{teamsContext.frameContext}</strong>.
          </span>
        </div>
      )}

      {/* Meeting Information */}
      <section className="teams-card">
        <div className="teams-card-top">
          <strong>{teamsContext.meetingTitle}</strong>
          <StatusBadge
            label={status}
            variant={
              status === "Recording"
                ? "danger"
                : status === "Paused"
                ? "warning"
                : status === "Stopped"
                ? "success"
                : "neutral"
            }
          />
        </div>
        <div className="teams-meta-grid">
          <span>
            <Users size={12} /> 4 participants · {teamsContext.userName}
          </span>
          <span>
            <Clock size={12} /> {fmt(seconds)} · ID: {teamsContext.meetingId}
          </span>
        </div>

        {/* Recording Controls */}
        <div className="teams-controls-row">
          {(status === "Idle" || status === "Stopped") && (
            <button
              type="button"
              className="primary-button full-width"
              onClick={() => {
                setSeconds(0);
                setPostOutput(null);
                setStatus("Recording");
              }}
            >
              <Radio size={14} /> Start Recording
            </button>
          )}
          {status === "Recording" && (
            <>
              <button
                type="button"
                className="secondary-button"
                onClick={() => setStatus("Paused")}
              >
                <Pause size={14} /> Pause
              </button>
              <button
                type="button"
                className="danger-button"
                onClick={() => setStatus("Stopped")}
              >
                <Square size={14} /> Stop Recording
              </button>
            </>
          )}
          {status === "Paused" && (
            <>
              <button
                type="button"
                className="primary-button"
                onClick={() => setStatus("Recording")}
              >
                <Play size={14} /> Resume
              </button>
              <button
                type="button"
                className="danger-button"
                onClick={() => setStatus("Stopped")}
              >
                <Square size={14} /> Stop Recording
              </button>
            </>
          )}
        </div>
      </section>

      {/* Live Intelligence */}
      <section className="teams-card">
        <h4>Live Transcription</h4>
        {activeSteps.length === 0 ? (
          <p className="muted-line">
            Start recording to view live meeting intelligence.
          </p>
        ) : (
          <div className="teams-transcript-scroll">
            {activeSteps.map((line) => (
              <div className="teams-line" key={line.second}>
                <strong>
                  {line.time} · {line.speaker}:
                </strong>{" "}
                <span>{line.text}</span>
              </div>
            ))}
          </div>
        )}
      </section>

      <section className="teams-card">
        <h4>Key Points, Decisions & Actions</h4>
        <div className="teams-intel-block">
          <strong>Important Discussions ({discussionPoints.length})</strong>
          <ul>
            {(discussionPoints.length
              ? discussionPoints
              : ["Waiting for discussion points..."]
            ).map((d, i) => (
              <li key={i}>{d}</li>
            ))}
          </ul>

          <strong>Decisions ({decisions.length})</strong>
          <ul>
            {(decisions.length ? decisions : ["No decisions yet..."]).map(
              (d, i) => (
                <li key={i}>{d}</li>
              )
            )}
          </ul>

          <strong>Action Items ({actions.length})</strong>
          <ul>
            {(actions.length
              ? actions.map((a) => `${a.title} (${a.assignee}, ${a.deadlineLabel})`)
              : ["No action items yet..."]
            ).map((a, i) => (
              <li key={i}>{a}</li>
            ))}
          </ul>
        </div>
      </section>

      {/* Post-Meeting Actions */}
      <section className="teams-card">
        <h4>After the Meeting</h4>
        <div className="teams-post-btns">
          <button
            type="button"
            className="secondary-button"
            onClick={() => {
              setPostOutput(
                "AI Summary ready: 72% sprint completion noted; dashboard release locked for Friday 5:00 PM."
              );
              if (onNavigateMain) onNavigateMain("AI Summaries");
            }}
          >
            <FileText size={14} /> Generate Summary
          </button>
          <button
            type="button"
            className="secondary-button"
            onClick={() => {
              setPostOutput(
                "Extracted 2 high-priority action items assigned to Rahul Verma and Priya Nair."
              );
              if (onNavigateMain) onNavigateMain("Action Items");
            }}
          >
            <CheckSquare size={14} /> Generate Action Items
          </button>
          <button
            type="button"
            className="primary-button"
            onClick={() => {
              setPostOutput(
                "Follow-up email draft prepared in Email Center (awaiting explicit user approval)."
              );
              if (onNavigateMain) onNavigateMain("Email Center");
            }}
          >
            <Mail size={14} /> Generate Follow-up Email
          </button>
        </div>

        {postOutput && (
          <div className="teams-post-result">
            <Sparkles size={13} /> <span>{postOutput}</span>
          </div>
        )}
      </section>
    </div>
  );
}
