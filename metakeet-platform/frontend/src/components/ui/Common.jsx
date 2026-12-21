export function StatCard({ title, value, description, icon: Icon, tone = "blue", onClick, loading = false }) {
  const Tag = onClick ? "button" : "div";
  return (
    <Tag
      {...(onClick ? { type: "button", onClick } : {})}
      className={`stat-card ${onClick ? "stat-card-interactive" : ""}`}
    >
      <div className="stat-top">
        <span>{title}</span>
        <div className={`stat-icon stat-icon-${tone}`}>
          <Icon size={18} />
        </div>
      </div>
      <h2>{loading ? <span className="stat-skeleton" aria-label="Loading" /> : value}</h2>
      <p>{description}</p>
    </Tag>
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
