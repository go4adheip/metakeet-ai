import {
  AudioLines,
  Blocks,
  Building2,
  Captions,
  CheckSquare,
  FileText,
  History,
  LayoutDashboard,
  LogOut,
  Mail,
  Mic,
  PenTool,
  Radio,
  Settings,
  Target,
  Video,
  X,
} from "lucide-react";
import { usePlatform } from "../../context/platformStore";

const NAV_SECTIONS = [
  {
    title: "CORE INTELLIGENCE",
    items: [
      { name: "Dashboard", icon: LayoutDashboard },
      { name: "Universal Voice-to-Text", icon: Mic },
      { name: "Live Meeting Intelligence", icon: Radio },
      { name: "AI Transcription", icon: Captions },
      { name: "Audio & Video Intelligence", icon: Video },
    ],
  },
  {
    title: "KNOWLEDGE & MEMORY",
    items: [
      { name: "AI Meeting Summaries", icon: FileText },
      { name: "Meeting Memory", icon: History },
    ],
  },
  {
    title: "EXECUTION & OUTREACH",
    items: [
      { name: "Action Items", icon: CheckSquare },
      { name: "Commitment Tracker", icon: Target },
      { name: "AI Writer", icon: PenTool },
      { name: "Email Center", icon: Mail },
    ],
  },
  {
    title: "ORGANIZATION",
    items: [
      { name: "Company Management", icon: Building2 },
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
    user,
    signOut,
    mobileMenuOpen,
    setMobileMenuOpen,
  } = usePlatform();

  const initials = (user?.name || "U")
    .split(" ")
    .map((p) => p[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();

  return (
    <aside className={`sidebar ${mobileMenuOpen ? "sidebar-open" : ""}`}>
      <div className="brand">
        <div className="brand-icon">
          <AudioLines size={20} />
        </div>
        <div className="brand-text">
          <h2>METAKEET AI</h2>
          <span>ENTERPRISE PLATFORM</span>
        </div>
        <button
          type="button"
          className="mobile-close"
          onClick={() => setMobileMenuOpen(false)}
          aria-label="Close sidebar"
        >
          <X size={18} />
        </button>
      </div>

      {company && (
        <div className="company-profile-card">
          <div className="workspace-avatar">
            <Building2 size={15} />
          </div>
          <div className="workspace-text">
            <span className="workspace-kicker">COMPANY TENANT</span>
            <strong>{company.name}</strong>
            <small>
              {company.domain} · {company.planName || "Free Unlimited"}
            </small>
          </div>
        </div>
      )}

      <nav className="sidebar-navigation" aria-label="Primary navigation">
        {NAV_SECTIONS.map((section) => (
          <div className="nav-section" key={section.title}>
            <p className="nav-section-title">{section.title}</p>
            {section.items.map((item) => {
              const Icon = item.icon;
              return (
                <button
                  key={item.name}
                  type="button"
                  className={`nav-item ${activePage === item.name ? "active" : ""}`}
                  aria-current={activePage === item.name ? "page" : undefined}
                  onClick={() => navigateTo(item.name)}
                >
                  <Icon size={16} />
                  <span>{item.name}</span>
                </button>
              );
            })}
          </div>
        ))}
      </nav>

      <div className="sidebar-bottom">
        <div className="sidebar-profile">
          <div className="profile-avatar">{initials}</div>
          <div className="profile-information">
            <strong>{user?.name}</strong>
            <span>{user?.role}</span>
          </div>
          <button
            type="button"
            className="icon-btn"
            onClick={signOut}
            title="Sign out"
            aria-label="Sign out"
          >
            <LogOut size={15} />
          </button>
        </div>
      </div>
    </aside>
  );
}
