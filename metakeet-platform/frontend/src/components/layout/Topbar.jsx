import { Database, Laptop, Menu, RefreshCw } from "lucide-react";
import { useLocation } from "react-router-dom";
import { usePlatform } from "../../context/platformStore";
import { resolveBreadcrumbLabel } from "../../routes";

export function Topbar() {
  const { pathname } = useLocation();
  const { company, health, backendStatus, checkHealth, setMobileMenuOpen } =
    usePlatform();
  const breadcrumbLabel = resolveBreadcrumbLabel(pathname);

  const pgConnected = Boolean(health?.postgresql?.connected);
  const isChecking = backendStatus === "checking" || backendStatus === "waking";
  const isElectron = Boolean(window.metakeetDesktop?.isElectron);
  const statusLabel = pgConnected
    ? "System Online"
    : backendStatus === "waking"
    ? "Waking Server..."
    : backendStatus === "checking"
    ? "Connecting..."
    : "Service Offline";
  const shortStatusLabel = pgConnected
    ? "Online"
    : backendStatus === "waking"
    ? "Waking..."
    : backendStatus === "checking"
    ? "Connecting..."
    : "Offline";

  return (
    <header className="topbar">
      <div className="topbar-left">
        <button
          type="button"
          className="mobile-menu-button"
          onClick={() => setMobileMenuOpen(true)}
          aria-label="Open menu"
        >
          <Menu size={18} />
        </button>

        <div className="breadcrumb">
          <span className="breadcrumb-prefix">{company?.name || "Workspace"}</span>
          <span className="breadcrumb-sep">/</span>
          <strong>{breadcrumbLabel}</strong>
        </div>
      </div>

      <div className="topbar-right">
        {isElectron && (
          <span className="telemetry-pill" title="Electron Global Dictation Shortcut">
            <Laptop size={13} />
            Ctrl+Shift+Space
          </span>
        )}

        <button
          type="button"
          className={`db-status-pill ${pgConnected ? "connected" : isChecking ? "" : "disconnected"}`}
          onClick={() => checkHealth({ allowRetry: true })}
          title={
            pgConnected
              ? "PostgreSQL Connected — click to re-check"
              : isChecking
              ? "Connecting to backend API..."
              : health?.postgresql?.error || "PostgreSQL not connected"
          }
        >
          <Database size={13} />
          <span className="db-status-pill-full">{statusLabel}</span>
          <span className="db-status-pill-short">{shortStatusLabel}</span>
          <RefreshCw size={11} />
        </button>
      </div>
    </header>
  );
}
