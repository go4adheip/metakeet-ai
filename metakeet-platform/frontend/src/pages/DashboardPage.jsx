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

  return (
    <div className="dashboard-page">
      <div className="welcome-section">
        <div>
          <p className="eyebrow">POSTGRESQL WORKSPACE INTELLIGENCE</p>
          <h1>Welcome, {user?.name}.</h1>
          <p className="welcome-description">
            Live workspace metrics for <strong>{company?.name}</strong>. All
            figures are calculated from stored PostgreSQL records.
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

      <div className="stats-grid-8">
        <StatCard
          title="Total Meetings"
          value={loading ? "—" : kpis.totalMeetings}
          description="Meetings recorded in PostgreSQL"
          icon={Radio}
          tone="blue"
        />
        <StatCard
          title="Meetings This Week"
          value={loading ? "—" : kpis.meetingsThisWeek}
          description="Last 7 days"
          icon={CalendarDays}
          tone="indigo"
        />
        <StatCard
          title="Meeting Hours"
          value={loading ? "—" : `${kpis.totalMeetingHours}h`}
          description="Cumulative duration"
          icon={Clock}
          tone="navy"
        />
        <StatCard
          title="AI Summaries"
          value={loading ? "—" : kpis.aiSummariesGenerated}
          description="Structured reports saved"
          icon={Sparkles}
          tone="blue"
        />
        <StatCard
          title="Pending Actions"
          value={loading ? "—" : kpis.pendingActionItems}
          description="Pending & in progress"
          icon={CheckSquare}
          tone="amber"
        />
        <StatCard
          title="Completed Actions"
          value={loading ? "—" : kpis.completedActionItems}
          description="Marked completed"
          icon={CheckCircle2}
          tone="emerald"
        />
        <StatCard
          title="Overdue Tasks"
          value={loading ? "—" : kpis.overdueTasks}
          description="Requires immediate follow-up"
          icon={AlertTriangle}
          tone="rose"
        />
        <StatCard
          title="Avg. Duration"
          value={loading ? "—" : `${kpis.averageMeetingDuration}m`}
          description="Minutes per meeting"
          icon={Timer}
          tone="indigo"
        />
      </div>

      <div className="dashboard-bottom-grid mb-20">
        <div className="content-card">
          <div className="card-heading">
            <div>
              <h3>Meeting Activity (Last 7 Days)</h3>
              <p>Calculated from PostgreSQL meeting dates</p>
            </div>
          </div>

          <div className="chart-container">
            <ResponsiveContainer width="100%" height={230}>
              <BarChart data={data?.weeklyActivity || []}>
                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#edf1f7" />
                <XAxis dataKey="day" axisLine={false} tickLine={false} />
                <YAxis allowDecimals={false} axisLine={false} tickLine={false} />
                <Tooltip />
                <Bar dataKey="meetings" fill="#2563eb" radius={[6, 6, 0, 0]} maxBarSize={38} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="content-card">
          <div className="card-heading">
            <div>
              <h3>Action Item Distribution</h3>
              <p>Live status breakdown across stored tasks</p>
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
              description="Action items created manually or extracted from meetings will appear here."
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
              <div className="donut-wrapper">
                <ResponsiveContainer width="100%" height={210}>
                  <PieChart>
                    <Pie
                      data={data?.actionProgress || []}
                      dataKey="value"
                      nameKey="name"
                      cx="50%"
                      cy="50%"
                      innerRadius={52}
                      outerRadius={78}
                      paddingAngle={3}
                    >
                      {(data?.actionProgress || []).map((entry) => (
                        <Cell key={entry.name} fill={entry.color} />
                      ))}
                    </Pie>
                    <Tooltip />
                  </PieChart>
                </ResponsiveContainer>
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
              <p>Recorded and scheduled meetings</p>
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
              description="Start a meeting capture or log a session under Live Meeting Intelligence."
              action={
                <button
                  type="button"
                  className="primary-button"
                  onClick={() => navigateTo("Live Meeting Intelligence")}
                >
                  Open Live Meeting Intelligence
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
                    <tr key={m.id}>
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
              title="No pending tasks"
              description="Tasks added in Action Items or extracted from summaries appear here."
            />
          ) : (
            <div className="task-feed">
              {data.pendingTasks.map((t) => (
                <div className="task-feed-row" key={t.id}>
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
