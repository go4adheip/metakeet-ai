import { Navigate, Route, Routes } from "react-router-dom";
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
import { MeetingDetailPage } from "./pages/MeetingDetailPage";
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
              <Routes>
                <Route path="/" element={<DashboardPage />} />
                <Route path="/voice-to-text" element={<VoiceToTextPage />} />
                <Route path="/live-meetings" element={<LiveMeetingsPage />} />
                <Route path="/transcription" element={<TranscriptionPage />} />
                <Route path="/media-intelligence" element={<MediaIntelligencePage />} />
                <Route path="/summaries" element={<SummariesPage />} />
                <Route path="/meeting-memory" element={<MeetingMemoryPage />} />
                <Route path="/meetings/:id" element={<MeetingDetailPage />} />
                <Route path="/action-items" element={<ActionItemsPage />} />
                <Route path="/commitments" element={<CommitmentTrackerPage />} />
                <Route path="/ai-writer" element={<AIWriterPage />} />
                <Route path="/email-center" element={<EmailCenterPage />} />
                <Route path="/company" element={<CompanyPage />} />
                <Route path="/integrations" element={<IntegrationsPage />} />
                <Route path="/settings" element={<SettingsPage />} />
                <Route path="*" element={<Navigate to="/" replace />} />
              </Routes>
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
