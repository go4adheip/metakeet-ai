import { useEffect, useState } from "react";
import { AlertTriangle, CheckCircle2, Clock, Target } from "lucide-react";
import { platformApi } from "../services/api";
import { EmptyState, StatCard, StatusBadge } from "../components/ui/Common";

export function CommitmentTrackerPage() {
  const [summary, setSummary] = useState(null);
  const [error, setError] = useState("");

  useEffect(() => {
    platformApi
      .getCommitmentsSummary()
      .then(setSummary)
      .catch((err) => setError(err.message));
  }, []);

  const totals = summary?.totals || {
    total: 0,
    completed: 0,
    pending: 0,
    overdue: 0,
    completionRatePct: 0,
  };

  return (
    <div>
      <div className="page-heading">
        <div>
          <p className="eyebrow">CONNECTED TO ACTION ITEMS</p>
          <h1>Commitment Tracker</h1>
          <p>
            Accountability metrics computed live from PostgreSQL action_items
            records.
          </p>
        </div>
      </div>

      {error && <div className="error-banner">{error}</div>}

      <div className="stats-grid-8 mb-20">
        <StatCard
          title="Total Commitments"
          value={totals.total}
          description="Tracked action items"
          icon={Target}
          tone="blue"
        />
        <StatCard
          title="Completion Rate"
          value={`${totals.completionRatePct}%`}
          description="Completed vs total"
          icon={CheckCircle2}
          tone="emerald"
        />
        <StatCard
          title="Pending"
          value={totals.pending}
          description="Open & in progress"
          icon={Clock}
          tone="amber"
        />
        <StatCard
          title="Overdue"
          value={totals.overdue}
          description="Past due date"
          icon={AlertTriangle}
          tone="rose"
        />
      </div>

      <div className="content-card">
        <div className="card-heading">
          <div>
            <h3>Employee Commitment Breakdown</h3>
            <p>Accountability across assigned team members</p>
          </div>
        </div>

        {!summary?.byEmployee?.length ? (
          <EmptyState
            icon={Target}
            title="No commitments tracked yet"
            description="Add tasks in Action Items to track completion and overdue metrics per employee."
          />
        ) : (
          <div className="table-responsive">
            <table className="saas-table">
              <thead>
                <tr>
                  <th>Assignee</th>
                  <th>Total</th>
                  <th>Completed</th>
                  <th>Overdue</th>
                </tr>
              </thead>
              <tbody>
                {summary.byEmployee.map((row) => (
                  <tr key={row.assignee}>
                    <td>
                      <strong>{row.assignee}</strong>
                    </td>
                    <td>{row.total}</td>
                    <td>
                      <StatusBadge label={`${row.completed}`} variant="success" />
                    </td>
                    <td>
                      <StatusBadge
                        label={`${row.overdue}`}
                        variant={row.overdue > 0 ? "danger" : "neutral"}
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
