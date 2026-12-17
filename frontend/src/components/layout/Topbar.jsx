import { useState } from "react";
import {
  Bell,
  FlaskConical,
  Menu,
  Radio,
  Search,
  Sparkles,
  X,
} from "lucide-react";
import { useApp } from "../../context/appContextStore";

export function Topbar() {
  const {
    activePage,
    company,
    currentUser,
    demoMode,
    setDemoMode,
    searchQuery,
    setSearchQuery,
    setMobileMenuOpen,
    aiInsights,
    navigateTo,
    meetingStatus,
    recordingTime,
    backendStatus,
  } = useApp();

  const [notificationsOpen, setNotificationsOpen] = useState(false);

  const formatTimer = (sec) => {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
  };

  return (
    <header className="topbar">
      <div className="topbar-left">
        <button
          type="button"
          className="mobile-menu-button"
          onClick={() => setMobileMenuOpen(true)}
          aria-label="Open navigation menu"
        >
          <Menu size={21} />
        </button>

        <div className="breadcrumb">
          <span className="breadcrumb-org">{company.name}</span>
          <span className="breadcrumb-sep">/</span>
          <strong>{activePage}</strong>
        </div>

        <button
          type="button"
          className={`demo-mode-pill ${demoMode ? "demo-active" : "demo-off"}`}
          onClick={() => setDemoMode((prev) => !prev)}
          title="Toggle between Demonstration Mode sample data and Live-Only workspace"
        >
          <FlaskConical size={13} />
          <span>{demoMode ? "DEMO MODE · Simulated Data" : "LIVE WORKSPACE ONLY"}</span>
        </button>

        <span
          className="telemetry-pill"
          title={
            backendStatus.reachable
              ? `Backend API Online (${backendStatus.mode})`
              : "Backend API offline — running in standalone Frontend Demo Mode"
          }
        >
          {backendStatus.databaseConnected
            ? "PostgreSQL Connected"
            : backendStatus.reachable
            ? "API Online (Demo Store)"
            : "Local Demo State"}
        </span>

        {meetingStatus !== "Not Recording" && (
          <button
            type="button"
            className="topbar-live-pill"
            onClick={() => navigateTo("Live Meetings")}
          >
            <Radio size={13} />
            <span>
              {meetingStatus} · {formatTimer(recordingTime)}
            </span>
          </button>
        )}
      </div>

      <div className="topbar-right">
        <div className="search-box">
          <Search size={15} />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Filter meetings, tasks, owners..."
            aria-label="Search workspace"
          />
          {searchQuery && (
            <button
              type="button"
              className="search-clear"
              onClick={() => setSearchQuery("")}
              aria-label="Clear search"
            >
              <X size={13} />
            </button>
          )}
        </div>

        <div className="notification-wrapper">
          <button
            type="button"
            className="notification-button"
            onClick={() => setNotificationsOpen((prev) => !prev)}
            aria-label="Workspace notifications"
          >
            <Bell size={18} />
            {aiInsights.length > 0 && <span className="notification-dot" />}
          </button>

          {notificationsOpen && (
            <div className="notification-popover">
              <div className="popover-header">
                <div>
                  <strong>AI Intelligence Alerts</strong>
                  <span>{aiInsights.length} active signals</span>
                </div>
                <button
                  type="button"
                  onClick={() => setNotificationsOpen(false)}
                  aria-label="Close notifications"
                >
                  <X size={15} />
                </button>
              </div>

              <div className="popover-list">
                {aiInsights.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    className="popover-item"
                    onClick={() => {
                      navigateTo(item.targetPage);
                      setNotificationsOpen(false);
                    }}
                  >
                    <Sparkles size={14} className={`insight-icon-${item.severity}`} />
                    <div>
                      <strong>{item.title}</strong>
                      <p>{item.description}</p>
                    </div>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>

        <div className="topbar-profile" title={`${currentUser.name} (${currentUser.role})`}>
          {currentUser.initials}
        </div>
      </div>
    </header>
  );
}
