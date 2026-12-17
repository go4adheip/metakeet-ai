import { AppProvider } from "./context/AppContext";
import { useApp } from "./context/appContextStore";
import { Sidebar } from "./components/layout/Sidebar";
import { Topbar } from "./components/layout/Topbar";
import { DashboardPage } from "./pages/DashboardPage";
import { LiveMeetingsPage } from "./pages/LiveMeetingsPage";
import { AISummariesPage } from "./pages/AISummariesPage";
import { TranscriptsPage } from "./pages/TranscriptsPage";
import { ActionItemsPage } from "./pages/ActionItemsPage";
import { MeetingHistoryPage } from "./pages/MeetingHistoryPage";
import { TeamInsightsPage } from "./pages/TeamInsightsPage";
import { EmailCenterPage } from "./pages/EmailCenterPage";
import { IntegrationsPage } from "./pages/IntegrationsPage";
import { SettingsPage } from "./pages/SettingsPage";
import "./App.css";

function MainWorkspace() {
  const { activePage, mobileMenuOpen, setMobileMenuOpen } = useApp();

  const renderPage = () => {
    switch (activePage) {
      case "Dashboard":
        return <DashboardPage />;
      case "Live Meetings":
        return <LiveMeetingsPage />;
      case "AI Summaries":
        return <AISummariesPage />;
      case "Transcripts":
        return <TranscriptsPage />;
      case "Action Items":
        return <ActionItemsPage />;
      case "Meeting History":
        return <MeetingHistoryPage />;
      case "Team Insights":
        return <TeamInsightsPage />;
      case "Email Center":
        return <EmailCenterPage />;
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

        <div className="page-content">{renderPage()}</div>

        <footer className="app-footer no-print">
          <span>© 2026 METAKEET AI · Enterprise Meeting Intelligence</span>
          <span>Where Every Conversation Becomes Action.</span>
        </footer>
      </main>
    </div>
  );
}

function App() {
  return (
    <AppProvider>
      <MainWorkspace />
    </AppProvider>
  );
}

export default App;
