import { useEffect, useState } from "react";
import {
  AlertTriangle,
  ArrowUpRight,
  CalendarDays,
  CheckCircle2,
  CheckSquare,
  Clock,
  Mic,
  Radio,
  Sparkles,
  Timer,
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
import { platformApi } from "../services/api";
import { usePlatform } from "../context/platformStore";
import { EmptyState, StatCard, StatusBadge } from "../components/ui/Common";

export function DashboardPage() {
  const { user, company, navigateTo } = usePlatform();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    platformApi
      .getDashboardAnalytics()
      .then((res) => {
        if (active) setData(res);
      })
      .catch((err) => {
        if (active) setError(err.message);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const kpis = data?.kpis || {
    totalMeetings: 0,
    meetingsThisWeek: 0,
    totalMeetingHours: 0,
    aiSummariesGenerated: 0,
    pendingActionItems: 0,
    completedActionItems: 0,
    overdueTasks: 0,
    averageMeetingDuration: 0,
  };

  const totalActions =
    kpis.pendingActionItems + kpis.completedActionItems + kpis.overdueTasks;
  const totalWeeklyMeetings = (data?.weeklyActivity || []).reduce(
    (sum, d) => sum + Number(d.meetings || 0),
    0
  );
  const firstName = String(user?.name || "there").split(" ")[0];
  const todayLabel = new Date().toLocaleDateString(undefined, {
    weekday: "short",
    month: "short",
    day: "numeric",
  });

  return (
    <div className="dashboard-page">
      <div className="welcome-section">
        <div>
          <p className="eyebrow">WORKSPACE OVERVIEW</p>
          <h1>
            Welcome back, {firstName}.
            <span className="welcome-date">{todayLabel}</span>
          </h1>
          <p className="welcome-description">
            Live meetings, summaries, and follow-up commitments for{" "}
            <strong>{company?.name}</strong>.
          </p>
        </div>

        <div className="header-actions">
          <button
            type="button"
            className="secondary-button"
            onClick={() => navigateTo("Universal Voice-to-Text")}
          >
            <Mic size={15} />
            Voice-to-Text
          </button>
          <button
            type="button"
            className="primary-button"
            onClick={() => navigateTo("Live Meeting Intelligence")}
          >
            <Radio size={15} />
            Start Meeting Capture
          </button>
        </div>
      </div>

      {error && <div className="error-banner">{error}</div>}

      {/* Primary Hero KPIs */}
      <div className="stats-grid-4">
        <StatCard
          title="Meetings This Week"
          value={kpis.meetingsThisWeek}
          description="Last 7 days"
          icon={CalendarDays}
          tone="blue"
          loading={loading}
          onClick={() => navigateTo("Meeting Memory")}
        />
        <StatCard
          title="Pending Actions"
          value={kpis.pendingActionItems}
          description="Open & in progress"
          icon={CheckSquare}
          tone="amber"
          loading={loading}
          onClick={() => navigateTo("Action Items")}
        />
        <StatCard
          title="Overdue Tasks"
          value={kpis.overdueTasks}
          description={kpis.overdueTasks > 0 ? "Needs follow-up" : "All on track"}
          icon={AlertTriangle}
          tone={kpis.overdueTasks > 0 ? "rose" : "emerald"}
          loading={loading}
          onClick={() => navigateTo("Commitment Tracker")}
        />
        <StatCard
          title="AI Summaries"
          value={kpis.aiSummariesGenerated}
          description="Structured reports ready"
          icon={Sparkles}
          tone="indigo"
          loading={loading}
          onClick={() => navigateTo("AI Meeting Summaries")}
        />
      </div>

      {/* Compact Secondary Metrics Strip */}
      <div className="stats-secondary-strip">
        <div className="mini-stat-tile">
          <div className="mini-stat-left">
            <span className="mini-stat-icon"><Radio size={14} /></span>
            <span className="mini-stat-label">Total Meetings</span>
          </div>
          <strong className="mini-stat-value">{loading ? "—" : kpis.totalMeetings}</strong>
        </div>
        <div className="mini-stat-tile">
          <div className="mini-stat-left">
            <span className="mini-stat-icon"><Clock size={14} /></span>
            <span className="mini-stat-label">Meeting Hours</span>
          </div>
          <strong className="mini-stat-value">{loading ? "—" : `${kpis.totalMeetingHours}h`}</strong>
        </div>
        <div className="mini-stat-tile">
          <div className="mini-stat-left">
            <span className="mini-stat-icon"><CheckCircle2 size={14} /></span>
            <span className="mini-stat-label">Completed Tasks</span>
          </div>
          <strong className="mini-stat-value">{loading ? "—" : kpis.completedActionItems}</strong>
        </div>
        <div className="mini-stat-tile">
          <div className="mini-stat-left">
            <span className="mini-stat-icon"><Timer size={14} /></span>
            <span className="mini-stat-label">Avg. Duration</span>
          </div>
          <strong className="mini-stat-value">{loading ? "—" : `${kpis.averageMeetingDuration}m`}</strong>
        </div>
      </div>

      <div className="dashboard-bottom-grid mb-20">
        <div className="content-card">
          <div className="card-heading">
            <div>
              <h3>Meeting Activity</h3>
              <p>Sessions recorded over the last 7 days</p>
            </div>
            <button
              type="button"
              className="text-button"
              onClick={() => navigateTo("Live Meeting Intelligence")}
            >
              Record <ArrowUpRight size={14} />
            </button>
          </div>

          {!loading && totalWeeklyMeetings === 0 ? (
            <EmptyState
              icon={CalendarDays}
              title="No meetings in the last 7 days"
              description="Start a meeting capture or sync your Teams calendar to populate weekly activity."
              action={
                <button
                  type="button"
                  className="secondary-button"
                  onClick={() => navigateTo("Live Meeting Intelligence")}
                >
                  Open Live Meetings
                </button>
              }
            />
          ) : (
            <div className="chart-container">
              <ResponsiveContainer width="100%" height={230}>
                <BarChart data={data?.weeklyActivity || []}>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#edf1f7" />
                  <XAxis dataKey="day" axisLine={false} tickLine={false} />
                  <YAxis allowDecimals={false} axisLine={false} tickLine={false} />
                  <Tooltip />
                  <Bar
                    dataKey="meetings"
                    fill="#2563eb"
                    radius={[6, 6, 0, 0]}
                    maxBarSize={38}
                    isAnimationActive={false}
                  />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>

        <div className="content-card">
          <div className="card-heading">
            <div>
              <h3>Action Item Distribution</h3>
              <p>Live status breakdown across assigned tasks</p>
            </div>
            <button
              type="button"
              className="text-button"
              onClick={() => navigateTo("Action Items")}
            >
              Manage <ArrowUpRight size={14} />
            </button>
          </div>

          {totalActions === 0 ? (
            <EmptyState
              icon={CheckSquare}
              title="No action items yet"
              description="Tasks added manually or extracted from meeting summaries appear here."
              action={
                <button
                  type="button"
                  className="secondary-button"
                  onClick={() => navigateTo("Action Items")}
                >
                  Create Action Item
                </button>
              }
            />
          ) : (
            <div className="progress-chart-layout">
              <div className="donut-center-wrap">
                <ResponsiveContainer width="100%" height={200}>
                  <PieChart>
                    <Pie
                      data={data?.actionProgress || []}
                      dataKey="value"
                      nameKey="name"
                      cx="50%"
                      cy="50%"
                      innerRadius={58}
                      outerRadius={82}
                      paddingAngle={3}
                      isAnimationActive={false}
                    >
                      {(data?.actionProgress || []).map((entry) => (
                        <Cell key={entry.name} fill={entry.color} />
                      ))}
                    </Pie>
                    <Tooltip />
                  </PieChart>
                </ResponsiveContainer>
                <div className="donut-center-label">
                  <strong>{totalActions}</strong>
                  <span>Tasks</span>
                </div>
              </div>
              <div className="chart-legend-list">
                {(data?.actionProgress || []).map((seg) => (
                  <div className="legend-row" key={seg.name}>
                    <span className="legend-swatch" style={{ backgroundColor: seg.color }} />
                    <span className="legend-name">{seg.name}</span>
                    <strong className="legend-val">{seg.value}</strong>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>

      <div className="dashboard-bottom-grid">
        <div className="content-card">
          <div className="card-heading">
            <div>
              <h3>Recent Meetings</h3>
              <p>Click any meeting to review its summary</p>
            </div>
            <button
              type="button"
              className="text-button"
              onClick={() => navigateTo("Meeting Memory")}
            >
              View all <ArrowUpRight size={14} />
            </button>
          </div>

          {!data?.recentMeetings?.length ? (
            <EmptyState
              icon={Radio}
              title="No meetings recorded yet"
              description="Start a meeting capture or sync your calendar under Live Meetings."
              action={
                <button
                  type="button"
                  className="primary-button"
                  onClick={() => navigateTo("Live Meeting Intelligence")}
                >
                  Start First Meeting
                </button>
              }
            />
          ) : (
            <div className="table-responsive">
              <table className="saas-table">
                <thead>
                  <tr>
                    <th>Meeting</th>
                    <th>Date</th>
                    <th>Duration</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {data.recentMeetings.map((m) => (
                    <tr
                      key={m.id}
                      className="clickable-row"
                      onClick={() => navigateTo("AI Meeting Summaries")}
                    >
                      <td>
                        <strong>{m.title}</strong>
                      </td>
                      <td>{new Date(m.date).toLocaleDateString()}</td>
                      <td>{m.durationMinutes} min</td>
                      <td>
                        <StatusBadge
                          label={m.status}
                          variant={m.status === "Completed" ? "success" : "blue"}
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <div className="content-card">
          <div className="card-heading">
            <div>
              <h3>Pending Tasks</h3>
              <p>Open commitments awaiting completion</p>
            </div>
            <button
              type="button"
              className="text-button"
              onClick={() => navigateTo("Commitment Tracker")}
            >
              Commitments <ArrowUpRight size={14} />
            </button>
          </div>

          {!data?.pendingTasks?.length ? (
            <EmptyState
              icon={CheckSquare}
              title="You're all caught up"
              description="No pending commitments right now. New action items appear here automatically."
              action={
                <button
                  type="button"
                  className="secondary-button"
                  onClick={() => navigateTo("Action Items")}
                >
                  Open Action Items
                </button>
              }
            />
          ) : (
            <div className="task-feed">
              {data.pendingTasks.map((t) => (
                <div
                  className="task-feed-row task-feed-row-clickable"
                  key={t.id}
                  onClick={() => navigateTo("Action Items")}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      navigateTo("Action Items");
                    }
                  }}
                >
                  <div className="task-feed-main">
                    <strong>{t.title}</strong>
                    <div className="task-feed-meta">
                      <span>{t.assignee}</span>
                      <span>·</span>
                      <span>
                        {t.deadlineAt
                          ? new Date(t.deadlineAt).toLocaleDateString()
                          : "No deadline"}
                      </span>
                    </div>
                  </div>
                  <StatusBadge
                    label={t.status}
                    variant={t.status === "Overdue" ? "danger" : "warning"}
                  />
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
