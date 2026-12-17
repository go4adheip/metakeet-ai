import { Database, Laptop, Menu, RefreshCw } from "lucide-react";
import { usePlatform } from "../../context/platformStore";

export function Topbar() {
  const { activePage, company, health, checkHealth, setMobileMenuOpen } =
    usePlatform();

  const pgConnected = Boolean(health?.postgresql?.connected);
  const isElectron = Boolean(window.metakeetDesktop?.isElectron);

  return (
    <header className="topbar">
      <div className="topbar-left">
        <button
          type="button"
          className="mobile-menu-button"
          onClick={() => setMobileMenuOpen(true)}
          aria-label="Open menu"
        >
          <Menu size={20} />
        </button>

        <div className="breadcrumb">
          <span>{company?.name || "Workspace"}</span>
          <span className="breadcrumb-sep">/</span>
          <strong>{activePage}</strong>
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
          className={`db-status-pill ${pgConnected ? "connected" : "disconnected"}`}
          onClick={checkHealth}
          title={
            pgConnected
              ? "PostgreSQL Connected — click to re-check"
              : health?.postgresql?.error || "PostgreSQL not connected"
          }
        >
          <Database size={13} />
          <span>{pgConnected ? "PostgreSQL Connected" : "PostgreSQL Disconnected"}</span>
          <RefreshCw size={11} />
        </button>
      </div>
    </header>
  );
}
