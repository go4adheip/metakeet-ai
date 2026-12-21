import { PlatformProvider } from "./context/PlatformContext";
import { usePlatform } from "./context/platformStore";
import { Sidebar } from "./components/layout/Sidebar";
import { Topbar } from "./components/layout/Topbar";
import { AuthPage } from "./pages/AuthPage";
import { DashboardPage } from "./pages/DashboardPage";
import { VoiceToTextPage } from "./pages/VoiceToTextPage";
import { LiveMeetingsPage } from "./pages/LiveMeetingsPage";
import { TranscriptionPage } from "./pages/TranscriptionPage";
import { MediaIntelligencePage } from "./pages/MediaIntelligencePage";
import { SummariesPage } from "./pages/SummariesPage";
import { MeetingMemoryPage } from "./pages/MeetingMemoryPage";
import { ActionItemsPage } from "./pages/ActionItemsPage";
import { CommitmentTrackerPage } from "./pages/CommitmentTrackerPage";
import { AIWriterPage } from "./pages/AIWriterPage";
import { EmailCenterPage } from "./pages/EmailCenterPage";
import { CompanyPage } from "./pages/CompanyPage";
import { IntegrationsPage } from "./pages/IntegrationsPage";
import { SettingsPage } from "./pages/SettingsPage";
import "./App.css";

function WorkspaceShell() {
  const {
    activePage,
    user,
    authLoading,
    sessionValidating,
    backendStatus,
    mobileMenuOpen,
    setMobileMenuOpen,
  } = usePlatform();

  // Only show full login immediately when no session exists (never block on health checks).
  if (!user && !authLoading) {
    return <AuthPage />;
  }

  const renderPage = () => {
    switch (activePage) {
      case "Dashboard":
        return <DashboardPage />;
      case "Universal Voice-to-Text":
        return <VoiceToTextPage />;
      case "Live Meeting Intelligence":
        return <LiveMeetingsPage />;
      case "AI Transcription":
        return <TranscriptionPage />;
      case "Audio & Video Intelligence":
        return <MediaIntelligencePage />;
      case "AI Meeting Summaries":
        return <SummariesPage />;
      case "Meeting Memory":
        return <MeetingMemoryPage />;
      case "Action Items":
        return <ActionItemsPage />;
      case "Commitment Tracker":
        return <CommitmentTrackerPage />;
      case "AI Writer":
        return <AIWriterPage />;
      case "Email Center":
        return <EmailCenterPage />;
      case "Company Management":
        return <CompanyPage />;
      case "Integrations":
        return <IntegrationsPage />;
      case "Settings":
        return <SettingsPage />;
      default:
        return <DashboardPage />;
    }
  };

  return (
    <div className="app-container">
      {mobileMenuOpen && (
        <div
          className="mobile-overlay no-print"
          onClick={() => setMobileMenuOpen(false)}
        />
      )}

      <Sidebar />

      <main className="main-area">
        <Topbar />
        <div className="page-content">
          {authLoading || !user ? (
            <div className="card">
              <h3>Restoring your workspace session...</h3>
              <p>
                {backendStatus === "waking"
                  ? "Backend server is waking up. This usually takes a few seconds."
                  : backendStatus === "unreachable"
                  ? "Backend server is currently unreachable. Check your connection or retry from the top bar."
                  : "Verifying your session securely in the background."}
              </p>
            </div>
          ) : (
            <>
              {sessionValidating && (
                <div className="success-banner" style={{ marginBottom: 12 }}>
                  {backendStatus === "waking"
                    ? "Backend server is waking up — verifying your session in the background..."
                    : "Syncing live workspace session..."}
                </div>
              )}
              {renderPage()}
            </>
          )}
        </div>
        <footer className="app-footer no-print">
          <span>© 2026 METAKEET AI</span>
          <span>Where Every Conversation Becomes Action.</span>
        </footer>
      </main>
    </div>
  );
}

export default function App() {
  return (
    <PlatformProvider>
      <WorkspaceShell />
    </PlatformProvider>
  );
}
