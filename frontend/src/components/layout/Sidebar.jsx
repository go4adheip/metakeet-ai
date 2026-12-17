import {
  LayoutDashboard,
  Radio,
  FileText,
  Captions,
  CheckSquare,
  History,
  BarChart3,
  Mail,
  Blocks,
  Settings,
  AudioLines,
  Building2,
  ChevronDown,
  X,
  ShieldCheck,
} from "lucide-react";
import { useState } from "react";
import { useApp } from "../../context/appContextStore";

const NAVIGATION_SECTIONS = [
  {
    title: "MEETING WORKSPACE",
    items: [
      { name: "Dashboard", icon: LayoutDashboard },
      { name: "Live Meetings", icon: Radio, showLiveDot: true },
      { name: "AI Summaries", icon: FileText },
      { name: "Transcripts", icon: Captions },
      { name: "Action Items", icon: CheckSquare },
      { name: "Meeting History", icon: History },
    ],
  },
  {
    title: "INTELLIGENCE & OUTREACH",
    items: [
      { name: "Team Insights", icon: BarChart3 },
      { name: "Email Center", icon: Mail },
    ],
  },
  {
    title: "ORGANIZATION",
    items: [
      { name: "Integrations", icon: Blocks },
      { name: "Settings", icon: Settings },
    ],
  },
];

export function Sidebar() {
  const {
    activePage,
    navigateTo,
    company,
    currentUser,
    setCurrentUser,
    users,
    mobileMenuOpen,
    setMobileMenuOpen,
    meetingStatus,
    dashboardMetrics,
  } = useApp();

  const [userMenuOpen, setUserMenuOpen] = useState(false);

  return (
    <aside className={`sidebar ${mobileMenuOpen ? "sidebar-open" : ""}`}>
      <div className="brand">
        <div className="brand-icon">
          <AudioLines size={21} />
        </div>

        <div className="brand-text">
          <h2>METAKEET AI</h2>
          <span>CONVERSATION TO ACTION</span>
        </div>

        <button
          className="mobile-close"
          onClick={() => setMobileMenuOpen(false)}
          aria-label="Close navigation menu"
        >
          <X size={19} />
        </button>
      </div>

      {/* Company Profile Card */}
      <div className="company-profile-card">
        <div className="workspace-avatar">
          <Building2 size={16} />
        </div>
        <div className="workspace-text">
          <span className="workspace-kicker">COMPANY WORKSPACE</span>
          <strong>{company.name}</strong>
          <small>
            {company.seatsUsed}/{company.seatsTotal} seats · {company.domain}
          </small>
        </div>
      </div>

      <nav className="sidebar-navigation" aria-label="Main navigation">
        {NAVIGATION_SECTIONS.map((section) => (
          <div className="nav-section" key={section.title}>
            <p className="nav-section-title">{section.title}</p>

            {section.items.map((item) => {
              const Icon = item.icon;
              const isActive = activePage === item.name;
              const badgeCount =
                item.name === "Action Items"
                  ? dashboardMetrics.pendingActionItems +
                    dashboardMetrics.overdueTasks
                  : null;

              return (
                <button
                  key={item.name}
                  type="button"
                  className={`nav-item ${isActive ? "active" : ""}`}
                  onClick={() => navigateTo(item.name)}
                >
                  <Icon size={17} strokeWidth={1.9} />
                  <span>{item.name}</span>

                  {item.showLiveDot && (
                    <span
                      className={`nav-live-dot ${
                        meetingStatus === "Recording" ? "is-recording" : ""
                      }`}
                      title={
                        meetingStatus === "Recording"
                          ? "Recording active"
                          : "Live Meeting Center"
                      }
                    />
                  )}

                  {badgeCount > 0 && (
                    <span className="nav-count-pill">{badgeCount}</span>
                  )}
                </button>
              );
            })}
          </div>
        ))}
      </nav>

      {/* User Profile & Role Switcher */}
      <div className="sidebar-bottom">
        <div className="security-pill">
          <ShieldCheck size={14} />
          <span>Tenant Isolated · RBAC Active</span>
        </div>

        <div className="sidebar-profile-wrapper">
          {userMenuOpen && (
            <div className="user-switcher-menu">
              <p className="switcher-heading">Switch Demo Profile</p>
              {users.map((user) => (
                <button
                  key={user.id}
                  type="button"
                  className={`switcher-option ${
                    user.id === currentUser.id ? "selected" : ""
                  }`}
                  onClick={() => {
                    setCurrentUser(user);
                    setUserMenuOpen(false);
                  }}
                >
                  <span className="switcher-avatar">{user.initials}</span>
                  <div>
                    <strong>{user.name}</strong>
                    <span>
                      {user.role} · {user.department}
                    </span>
                  </div>
                </button>
              ))}
            </div>
          )}

          <button
            type="button"
            className="sidebar-profile"
            onClick={() => setUserMenuOpen((prev) => !prev)}
            title="Switch active demo user profile"
          >
            <div className="profile-avatar">{currentUser.initials}</div>
            <div className="profile-information">
              <strong>{currentUser.name}</strong>
              <span>
                {currentUser.role} · {currentUser.department}
              </span>
            </div>
            <ChevronDown size={15} />
          </button>
        </div>
      </div>
    </aside>
  );
}
