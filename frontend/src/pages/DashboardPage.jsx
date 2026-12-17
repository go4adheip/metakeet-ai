import { useMemo, useState } from "react";
import {
  AlertTriangle,
  ArrowUpRight,
  CalendarDays,
  CheckCircle2,
  CheckSquare,
  Clock,
  Eye,
  FileText,
  Flame,
  Info,
  PlayCircle,
  Radio,
  Sparkles,
  Timer,
  Users,
} from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { useApp } from "../context/appContextStore";
import { EmptyState, StatCard, StatusBadge } from "../components/ui/Common";
import { SummaryPreviewModal } from "../components/dashboard/SummaryPreviewModal";
import { formatMeetingDate } from "../utils/metrics";

export function DashboardPage() {
  const {
    currentUser,
    company,
    demoMode,
    setDemoMode,
    meetings,
    actionItems,
    dashboardMetrics,
    weeklyActivity,
    actionProgress,
    aiInsights,
    toggleTaskStatus,
    navigateTo,
    openMeetingSummary,
    searchQuery,
  } = useApp();

  const [previewMeeting, setPreviewMeeting] = useState(null);
  const [activityMetric, setActivityMetric] = useState("meetings");

  const normalizedQuery = searchQuery.trim().toLowerCase();

  const recentMeetings = useMemo(() => {
    const list = meetings.filter((m) => m.status !== "Scheduled");
    if (!normalizedQuery) return list.slice(0, 5);
    return list
      .filter(
        (m) =>
          m.title.toLowerCase().includes(normalizedQuery) ||
          m.department.toLowerCase().includes(normalizedQuery) ||
          m.participants.some((p) => p.toLowerCase().includes(normalizedQuery))
      )
      .slice(0, 5);
  }, [meetings, normalizedQuery]);

  const pendingTasks = useMemo(() => {
    const list = actionItems.filter((t) => t.status !== "Completed");
    if (!normalizedQuery) return list.slice(0, 6);
    return list
      .filter(
        (t) =>
          t.title.toLowerCase().includes(normalizedQuery) ||
          t.assignee.toLowerCase().includes(normalizedQuery) ||
          t.department.toLowerCase().includes(normalizedQuery)
      )
      .slice(0, 6);
  }, [actionItems, normalizedQuery]);

  const totalActionCount = actionItems.length;

  const getPriorityVariant = (priority) => {
    if (priority === "High") return "danger";
    if (priority === "Medium") return "warning";
    return "neutral";
  };

  const getStatusVariant = (status) => {
    if (status === "Completed") return "success";
    if (status === "Overdue") return "danger";
    if (status === "In Progress") return "blue";
    return "warning";
  };

  const getInsightIcon = (severity) => {
    if (severity === "danger") return AlertTriangle;
    if (severity === "warning") return Flame;
    if (severity === "info") return Sparkles;
    return Info;
  };

  return (
    <div className="dashboard-page">
      {/* Header */}
      <div className="welcome-section">
        <div>
          <p className="eyebrow">EXECUTIVE INTELLIGENCE WORKSPACE</p>
          <h1>Welcome back, {currentUser.name.split(" ")[0]}.</h1>
          <p className="welcome-description">
            Real-time meeting intelligence, commitments, and follow-up outcomes for{" "}
            <strong>{company.name}</strong>.
          </p>
        </div>

        <div className="header-actions">
          <button
            type="button"
            className="secondary-button"
            onClick={() => navigateTo("AI Summaries")}
          >
            <FileText size={16} />
            Review Summaries
          </button>
          <button
            type="button"
            className="primary-button"
            onClick={() => navigateTo("Live Meetings")}
          >
            <Radio size={16} />
            Start Live Meeting
          </button>
        </div>
      </div>

      {/* Compact Executive Banner */}
      <div className="dashboard-hero">
        <div className="hero-content">
          <div className="hero-label">
            <Sparkles size={14} />
            <span>
              {demoMode
                ? "DEMONSTRATION MODE ACTIVE · SIMULATED ENTERPRISE DATA"
                : "LIVE WORKSPACE MODE · MICROSOFT TEAMS READY"}
            </span>
          </div>

          <h2>Turn every Teams conversation into tracked execution.</h2>
          <p>
            Capture permitted audio and shared screens, extract accountable action items,
            compare continuity across recurring meetings, and draft verified follow-ups.
          </p>
        </div>

        <div className="hero-actions-panel">
          <button
            type="button"
            className="hero-button"
            onClick={() => {
              const demoMeeting = meetings.find(
                (m) => m.title === "Weekly Business Operations Review"
              );
              if (demoMeeting) setPreviewMeeting(demoMeeting);
              else navigateTo("Live Meetings");
            }}
          >
            <PlayCircle size={16} />
            Inspect Demo Report
          </button>

          <button
            type="button"
            className="hero-ghost-button"
            onClick={() => setDemoMode((prev) => !prev)}
          >
            {demoMode ? "Switch to Live-Only View" : "Load Demo Workspace"}
          </button>
        </div>
      </div>

      {/* 8 Calculated KPI Cards */}
      <div className="section-heading">
        <div>
          <h2>Workspace KPIs</h2>
          <p>All metrics are dynamically computed from active meetings and tasks.</p>
        </div>
      </div>

      <div className="stats-grid-8">
        <StatCard
          title="Total Meetings"
          value={dashboardMetrics.totalMeetings}
          description="Completed & recorded sessions"
          icon={Radio}
          tone="blue"
        />
        <StatCard
          title="Meetings This Week"
          value={dashboardMetrics.meetingsThisWeek}
          description="Active in the last 7 days"
          icon={CalendarDays}
          tone="indigo"
        />
        <StatCard
          title="Total Meeting Hours"
          value={`${dashboardMetrics.totalMeetingHours}h`}
          description="Cumulative tracked time"
          icon={Clock}
          tone="navy"
        />
        <StatCard
          title="AI Summaries"
          value={dashboardMetrics.aiSummariesGenerated}
          description="Structured reports generated"
          icon={Sparkles}
          tone="blue"
        />
        <StatCard
          title="Pending Actions"
          value={dashboardMetrics.pendingActionItems}
          description="Pending & in-progress items"
          icon={CheckSquare}
          tone="amber"
        />
        <StatCard
          title="Completed Actions"
          value={dashboardMetrics.completedActionItems}
          description="Verified finished tasks"
          icon={CheckCircle2}
          tone="emerald"
        />
        <StatCard
          title="Overdue Tasks"
          value={dashboardMetrics.overdueTasks}
          description="Past assigned deadline"
          icon={AlertTriangle}
          tone="rose"
        />
        <StatCard
          title="Avg. Duration"
          value={`${dashboardMetrics.averageMeetingDuration}m`}
          description="Average length per meeting"
          icon={Timer}
          tone="indigo"
        />
      </div>

      {/* Charts + AI Insights Row */}
      <div className="dashboard-analytics-grid">
        {/* A. Meeting Activity Chart */}
        <div className="content-card chart-card">
          <div className="card-heading">
            <div>
              <h3>Meeting Activity (Last 7 Days)</h3>
              <p>Calculated daily meeting volume and hours</p>
            </div>

            <div className="segmented-control">
              <button
                type="button"
                className={activityMetric === "meetings" ? "active" : ""}
                onClick={() => setActivityMetric("meetings")}
              >
                Count
              </button>
              <button
                type="button"
                className={activityMetric === "hours" ? "active" : ""}
                onClick={() => setActivityMetric("hours")}
              >
                Hours
              </button>
            </div>
          </div>

          <div className="chart-container">
            <ResponsiveContainer width="100%" height={240}>
              <BarChart
                data={weeklyActivity}
                margin={{ top: 16, right: 10, left: -18, bottom: 0 }}
              >
                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#edf1f7" />
                <XAxis
                  dataKey="day"
                  axisLine={false}
                  tickLine={false}
                  tick={{ fill: "#64748b", fontSize: 12 }}
                />
                <YAxis
                  allowDecimals={activityMetric === "hours"}
                  axisLine={false}
                  tickLine={false}
                  tick={{ fill: "#64748b", fontSize: 12 }}
                />
                <Tooltip
                  cursor={{ fill: "#f4f7fc" }}
                  contentStyle={{
                    borderRadius: 10,
                    border: "1px solid #e2e8f0",
                    boxShadow: "0 10px 25px rgba(15, 23, 42, 0.08)",
                    fontSize: 12,
                  }}
                  formatter={(value) =>
                    activityMetric === "hours"
                      ? [`${value} hrs`, "Meeting Hours"]
                      : [`${value}`, "Meetings"]
                  }
                  labelFormatter={(label, payload) =>
                    payload?.[0]?.payload?.fullDate
                      ? `${label} (${payload[0].payload.fullDate})`
                      : label
                  }
                />
                <Bar
                  dataKey={activityMetric}
                  fill="#2563eb"
                  radius={[6, 6, 0, 0]}
                  maxBarSize={38}
                />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* B. Action Item Progress Chart */}
        <div className="content-card chart-card">
          <div className="card-heading">
            <div>
              <h3>Action Item Progress</h3>
              <p>Live distribution across {totalActionCount} tracked commitments</p>
            </div>
            <button
              type="button"
              className="text-button"
              onClick={() => navigateTo("Action Items")}
            >
              Manage <ArrowUpRight size={14} />
            </button>
          </div>

          {totalActionCount === 0 ? (
            <EmptyState
              icon={CheckSquare}
              title="No action items yet"
              description="Extract tasks from a meeting or enable Demo Mode."
            />
          ) : (
            <div className="progress-chart-layout">
              <div className="donut-wrapper">
                <ResponsiveContainer width="100%" height={220}>
                  <PieChart>
                    <Pie
                      data={actionProgress}
                      dataKey="value"
                      nameKey="name"
                      cx="50%"
                      cy="50%"
                      innerRadius={56}
                      outerRadius={82}
                      paddingAngle={3}
                    >
                      {actionProgress.map((entry) => (
                        <Cell key={entry.name} fill={entry.color} />
                      ))}
                    </Pie>
                    <Tooltip
                      contentStyle={{
                        borderRadius: 10,
                        border: "1px solid #e2e8f0",
                        fontSize: 12,
                      }}
                    />
                  </PieChart>
                </ResponsiveContainer>
                <div className="donut-center">
                  <strong>
                    {Math.round(
                      (dashboardMetrics.completedActionItems / totalActionCount) * 100
                    )}
                    %
                  </strong>
                  <span>Done</span>
                </div>
              </div>

              <div className="chart-legend-list">
                {actionProgress.map((segment) => (
                  <div className="legend-row" key={segment.name}>
                    <span
                      className="legend-swatch"
                      style={{ backgroundColor: segment.color }}
                    />
                    <span className="legend-name">{segment.name}</span>
                    <strong className="legend-val">{segment.value}</strong>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* E. AI Insights Panel */}
        <div className="content-card insights-card">
          <div className="card-heading">
            <div>
              <h3>AI Intelligence Insights</h3>
              <p>Automated operational & continuity alerts</p>
            </div>
            <Sparkles size={16} className="insight-sparkle" />
          </div>

          <div className="insights-list">
            {aiInsights.map((insight) => {
              const Icon = getInsightIcon(insight.severity);
              return (
                <button
                  key={insight.id}
                  type="button"
                  className={`insight-item insight-${insight.severity}`}
                  onClick={() => navigateTo(insight.targetPage)}
                >
                  <div className="insight-icon-wrap">
                    <Icon size={15} />
                  </div>
                  <div className="insight-text">
                    <strong>{insight.title}</strong>
                    <p>{insight.description}</p>
                  </div>
                  <ArrowUpRight size={14} className="insight-arrow" />
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* C. Recent Meetings & D. Pending Tasks */}
      <div className="dashboard-bottom-grid">
        {/* Recent Meetings */}
        <div className="content-card">
          <div className="card-heading">
            <div>
              <h3>Recent Meetings</h3>
              <p>Click View Summary to inspect decisions and continuity</p>
            </div>
            <button
              type="button"
              className="text-button"
              onClick={() => navigateTo("Meeting History")}
            >
              History <ArrowUpRight size={14} />
            </button>
          </div>

          {recentMeetings.length === 0 ? (
            <EmptyState
              icon={Radio}
              title="No meetings match your filter"
              description="Record a live session or clear your search filter."
            />
          ) : (
            <div className="table-responsive">
              <table className="saas-table">
                <thead>
                  <tr>
                    <th>Meeting</th>
                    <th>Date & Duration</th>
                    <th>Participants</th>
                    <th>Status</th>
                    <th></th>
                  </tr>
                </thead>
                <tbody>
                  {recentMeetings.map((meeting) => (
                    <tr key={meeting.id}>
                      <td>
                        <div className="table-primary-cell">
                          <strong>{meeting.title}</strong>
                          <span>{meeting.department}</span>
                        </div>
                      </td>
                      <td>
                        <div className="table-secondary-cell">
                          <span>{formatMeetingDate(meeting.date)}</span>
                          <small>{meeting.durationMinutes} min</small>
                        </div>
                      </td>
                      <td>
                        <div className="participants-pill" title={meeting.participants.join(", ")}>
                          <Users size={13} />
                          <span>{meeting.participants.length}</span>
                        </div>
                      </td>
                      <td>
                        <StatusBadge
                          label={meeting.status}
                          variant={
                            meeting.status === "Completed" ? "success" : "blue"
                          }
                        />
                      </td>
                      <td className="table-action-cell">
                        <button
                          type="button"
                          className="table-action-btn"
                          onClick={() => setPreviewMeeting(meeting)}
                        >
                          <Eye size={13} />
                          View Summary
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* Pending Tasks */}
        <div className="content-card">
          <div className="card-heading">
            <div>
              <h3>Pending & Overdue Tasks</h3>
              <p>Toggle completion to update workspace metrics in real time</p>
            </div>
            <button
              type="button"
              className="text-button"
              onClick={() => navigateTo("Action Items")}
            >
              All tasks <ArrowUpRight size={14} />
            </button>
          </div>

          {pendingTasks.length === 0 ? (
            <EmptyState
              icon={CheckSquare}
              title="All caught up"
              description="No pending tasks match your current filter."
            />
          ) : (
            <div className="task-feed">
              {pendingTasks.map((task) => (
                <div className="task-feed-row" key={task.id}>
                  <button
                    type="button"
                    className="task-checkbox"
                    onClick={() => toggleTaskStatus(task.id)}
                    aria-label={`Mark "${task.title}" as completed`}
                    title="Mark task completed"
                  >
                    <span className="checkbox-box" />
                  </button>

                  <div className="task-feed-main">
                    <div className="task-feed-title">
                      <strong>{task.title}</strong>
                    </div>
                    <div className="task-feed-meta">
                      <span>{task.assignee}</span>
                      <span>·</span>
                      <span>{task.deadlineLabel}</span>
                    </div>
                  </div>

                  <div className="task-feed-badges">
                    <StatusBadge
                      label={task.priority}
                      variant={getPriorityVariant(task.priority)}
                    />
                    <StatusBadge
                      label={task.status}
                      variant={getStatusVariant(task.status)}
                    />
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      <SummaryPreviewModal
        meeting={previewMeeting}
        onClose={() => setPreviewMeeting(null)}
        onOpenFullSummaries={() => {
          if (previewMeeting) openMeetingSummary(previewMeeting.id);
          navigateTo("AI Summaries");
        }}
      />
    </div>
  );
}
