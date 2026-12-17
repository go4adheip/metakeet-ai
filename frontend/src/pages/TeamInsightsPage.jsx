import { useMemo, useState } from "react";
import {
  AlertTriangle,
  BarChart3,
  CheckCircle2,
  Clock,
  FolderKanban,
  Users,
} from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { useApp } from "../context/appContextStore";
import { EmptyState, StatCard, StatusBadge } from "../components/ui/Common";

export function TeamInsightsPage() {
  const { meetings, actionItems, users, departments } = useApp();
  const [daysWindow, setDaysWindow] = useState(30);

  const windowMeetings = useMemo(() => {
    const cutoff = new Date();
    cutoff.setDate(cutoff.getDate() - daysWindow);
    return meetings.filter(
      (m) => m.status !== "Scheduled" && new Date(m.date) >= cutoff
    );
  }, [meetings, daysWindow]);

  const meetingsPerEmployee = useMemo(
    () =>
      users.map((u) => {
        const count = windowMeetings.filter((m) =>
          m.participants.includes(u.name)
        ).length;
        return {
          name: u.name.split(" ")[0],
          fullName: u.name,
          meetings: count,
        };
      }),
    [users, windowMeetings]
  );

  const departmentStats = useMemo(
    () =>
      departments.map((d) => {
        const deptMeetings = windowMeetings.filter(
          (m) => m.department === d.name
        ).length;
        const deptOverdue = actionItems.filter(
          (t) => t.department === d.name && t.status === "Overdue"
        ).length;
        const deptCompleted = actionItems.filter(
          (t) => t.department === d.name && t.status === "Completed"
        ).length;
        return {
          department: d.name,
          meetings: deptMeetings,
          overdue: deptOverdue,
          completed: deptCompleted,
        };
      }),
    [departments, windowMeetings, actionItems]
  );

  const projectSummary = useMemo(() => {
    const map = {};
    windowMeetings.forEach((m) => {
      const proj = m.project || m.department;
      if (!map[proj]) {
        map[proj] = {
          project: proj,
          meetings: 0,
          totalMinutes: 0,
          pendingTasks: 0,
        };
      }
      map[proj].meetings += 1;
      map[proj].totalMinutes += m.durationMinutes || 0;
      map[proj].pendingTasks += actionItems.filter(
        (t) => t.meetingId === m.id && t.status !== "Completed"
      ).length;
    });
    return Object.values(map);
  }, [windowMeetings, actionItems]);

  const completionRate = useMemo(() => {
    if (actionItems.length === 0) return 0;
    const completed = actionItems.filter((t) => t.status === "Completed").length;
    return Math.round((completed / actionItems.length) * 100);
  }, [actionItems]);

  const avgDuration = useMemo(() => {
    if (windowMeetings.length === 0) return 0;
    const mins = windowMeetings.reduce(
      (s, m) => s + (m.durationMinutes || 0),
      0
    );
    return Math.round(mins / windowMeetings.length);
  }, [windowMeetings]);

  const totalOverdue = actionItems.filter((t) => t.status === "Overdue").length;

  return (
    <div className="insights-page">
      <div className="page-heading">
        <div>
          <p className="eyebrow">ENTERPRISE ANALYTICS & COMMITMENTS</p>
          <h1>Team Insights</h1>
          <p>
            Analyze meeting load per employee, department overdue trends, and
            action completion rates.
          </p>
        </div>

        <div className="segmented-control">
          {[7, 30, 90].map((days) => (
            <button
              key={days}
              type="button"
              className={daysWindow === days ? "active" : ""}
              onClick={() => setDaysWindow(days)}
            >
              Last {days} days
            </button>
          ))}
        </div>
      </div>

      <div className="stats-grid-8">
        <StatCard
          title="Meetings in Window"
          value={windowMeetings.length}
          description={`Across last ${daysWindow} days`}
          icon={BarChart3}
          tone="blue"
        />
        <StatCard
          title="Avg. Meeting Duration"
          value={`${avgDuration}m`}
          description="Mean duration per meeting"
          icon={Clock}
          tone="indigo"
        />
        <StatCard
          title="Completion Rate"
          value={`${completionRate}%`}
          description="Completed vs total tasks"
          icon={CheckCircle2}
          tone="emerald"
        />
        <StatCard
          title="Overdue Tasks"
          value={totalOverdue}
          description="Across all departments"
          icon={AlertTriangle}
          tone="rose"
        />
      </div>

      <div className="dashboard-bottom-grid">
        <div className="content-card">
          <div className="card-heading">
            <div>
              <h3>Meetings per Employee</h3>
              <p>Participation count over the selected {daysWindow}-day window</p>
            </div>
            <Users size={16} className="insight-sparkle" />
          </div>

          <div className="chart-container">
            <ResponsiveContainer width="100%" height={250}>
              <BarChart data={meetingsPerEmployee}>
                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#edf1f7" />
                <XAxis dataKey="name" axisLine={false} tickLine={false} />
                <YAxis allowDecimals={false} axisLine={false} tickLine={false} />
                <Tooltip />
                <Bar dataKey="meetings" fill="#2563eb" radius={[6, 6, 0, 0]} maxBarSize={42} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="content-card">
          <div className="card-heading">
            <div>
              <h3>Department Activity & Overdue Tasks</h3>
              <p>Meetings vs. completed and overdue tasks by department</p>
            </div>
          </div>

          <div className="chart-container">
            <ResponsiveContainer width="100%" height={250}>
              <BarChart data={departmentStats}>
                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#edf1f7" />
                <XAxis dataKey="department" axisLine={false} tickLine={false} />
                <YAxis allowDecimals={false} axisLine={false} tickLine={false} />
                <Tooltip />
                <Legend />
                <Bar dataKey="meetings" name="Meetings" fill="#2563eb" radius={[4, 4, 0, 0]} />
                <Bar dataKey="completed" name="Completed" fill="#10b981" radius={[4, 4, 0, 0]} />
                <Bar dataKey="overdue" name="Overdue" fill="#ef4444" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      <div className="content-card mt-20">
        <div className="card-heading">
          <div>
            <h3>Frequently Discussed Projects & Pending Commitments</h3>
            <p>Calculated from meetings and linked action items</p>
          </div>
          <FolderKanban size={16} className="insight-sparkle" />
        </div>

        {projectSummary.length === 0 ? (
          <EmptyState
            icon={FolderKanban}
            title="No project activity in this window"
            description="Expand the date range to 30 or 90 days."
          />
        ) : (
          <div className="table-responsive">
            <table className="saas-table">
              <thead>
                <tr>
                  <th>Project / Initiative</th>
                  <th>Meetings</th>
                  <th>Total Time</th>
                  <th>Pending Commitments</th>
                </tr>
              </thead>
              <tbody>
                {projectSummary.map((proj) => (
                  <tr key={proj.project}>
                    <td>
                      <strong>{proj.project}</strong>
                    </td>
                    <td>{proj.meetings}</td>
                    <td>{proj.totalMinutes} min</td>
                    <td>
                      <StatusBadge
                        label={`${proj.pendingTasks} pending`}
                        variant={proj.pendingTasks > 0 ? "warning" : "success"}
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
