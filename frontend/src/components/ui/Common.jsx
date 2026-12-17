export function StatCard({ title, value, description, icon: Icon, trend, tone = "blue" }) {
  return (
    <div className="stat-card">
      <div className="stat-top">
        <span>{title}</span>
        <div className={`stat-icon stat-icon-${tone}`}>
          <Icon size={18} strokeWidth={2} />
        </div>
      </div>

      <div className="stat-value-row">
        <h2>{value}</h2>
        {trend && <span className={`stat-trend stat-trend-${tone}`}>{trend}</span>}
      </div>

      <p>{description}</p>
    </div>
  );
}

export function StatusBadge({ label, variant = "neutral" }) {
  return <span className={`badge badge-${variant}`}>{label}</span>;
}

export function EmptyState({ icon: Icon, title, description, action }) {
  return (
    <div className="empty-state">
      <div className="empty-icon">
        <Icon size={22} />
      </div>
      <h4>{title}</h4>
      <p>{description}</p>
      {action && <div className="empty-action">{action}</div>}
    </div>
  );
}

export function FeatureCard({ icon: Icon, title, description }) {
  return (
    <div className="feature-card">
      <div className="feature-icon">
        <Icon size={20} />
      </div>
      <h3>{title}</h3>
      <p>{description}</p>
    </div>
  );
}
