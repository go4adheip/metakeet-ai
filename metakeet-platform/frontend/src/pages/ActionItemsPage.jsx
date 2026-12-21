import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Calendar, Check, CheckSquare, Plus, Search, Trash2, X } from "lucide-react";
import { platformApi } from "../services/api";
import { EmptyState, StatusBadge } from "../components/ui/Common";

const STATUSES = ["Pending", "In Progress", "Overdue", "Completed", "Cancelled"];
const KANBAN_STATUSES = ["Pending", "In Progress", "Overdue", "Completed"];
const FILTER_PILLS = ["All", "Overdue", "Pending", "In Progress", "Completed", "Cancelled"];

function formatDateInput(iso) {
  if (!iso) return "";
  try {
    return new Date(iso).toISOString().slice(0, 10);
  } catch {
    return "";
  }
}

function toDeadlineIso(dateStr) {
  if (!dateStr) return null;
  return `${dateStr}T12:00:00.000Z`;
}

function isItemOverdue(item) {
  if (item.isOverdue !== undefined) return Boolean(item.isOverdue);
  if (item.status === "Overdue") return true;
  if (!item.deadlineAt || item.status === "Completed" || item.status === "Cancelled") return false;
  return new Date(item.deadlineAt).getTime() < Date.now();
}

export function ActionItemsPage() {
  const navigate = useNavigate();
  const [items, setItems] = useState([]);
  const [meetings, setMeetings] = useState([]);
  const [view, setView] = useState("list"); // list | kanban
  const [form, setForm] = useState({
    title: "",
    assigneeName: "",
    meetingId: "",
    deadlineDate: "",
    priority: "Medium",
    status: "Pending",
  });
  const [filters, setFilters] = useState({
    q: "",
    status: "All",
    priority: "",
    assignee: "",
    meetingId: "",
  });
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    Promise.all([platformApi.listActionItems(), platformApi.listMeetings()])
      .then(([tRes, mRes]) => {
        if (!active) return;
        setItems(tRes.actionItems || []);
        setMeetings(mRes.meetings || []);
      })
      .catch((err) => {
        if (active) setError(err.message);
      });
    return () => {
      active = false;
    };
  }, []);

  const assignees = useMemo(() => {
    return Array.from(new Set(items.map((i) => i.assigneeName).filter(Boolean))).sort();
  }, [items]);

  const filteredItems = useMemo(() => {
    const q = filters.q.trim().toLowerCase();
    return items.filter((item) => {
      if (filters.status === "Overdue") {
        if (!isItemOverdue(item)) return false;
      } else if (filters.status !== "All" && item.status !== filters.status) {
        return false;
      }
      if (filters.priority && item.priority !== filters.priority) return false;
      if (filters.assignee && item.assigneeName !== filters.assignee) return false;
      if (filters.meetingId && item.meetingId !== filters.meetingId) return false;
      if (q) {
        const hay = `${item.title} ${item.assigneeName} ${item.meetingTitle || ""}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [items, filters]);

  const hasActiveFilters =
    filters.q.trim() !== "" ||
    filters.status !== "All" ||
    filters.priority !== "" ||
    filters.assignee !== "" ||
    filters.meetingId !== "";

  const clearFilters = () =>
    setFilters({ q: "", status: "All", priority: "", assignee: "", meetingId: "" });

  const handleCreate = async (e) => {
    e.preventDefault();
    if (!form.title.trim()) return;
    setError("");
    try {
      const res = await platformApi.createActionItem({
        title: form.title.trim(),
        assigneeName: form.assigneeName.trim() || "Not specified",
        meetingId: form.meetingId || null,
        deadlineAt: toDeadlineIso(form.deadlineDate),
        priority: form.priority,
        status: form.status,
      });
      setItems((prev) => [res.actionItem, ...prev]);
      setForm({
        title: "",
        assigneeName: "",
        meetingId: "",
        deadlineDate: "",
        priority: "Medium",
        status: "Pending",
      });
    } catch (err) {
      setError(err.message);
    }
  };

  const handleUpdate = async (id, patch) => {
    setError("");
    try {
      const res = await platformApi.updateActionItem(id, patch);
      setItems((prev) => prev.map((it) => (it.id === id ? res.actionItem : it)));
    } catch (err) {
      setError(err.message);
    }
  };

  const handleDelete = async (id) => {
    setError("");
    try {
      await platformApi.deleteActionItem(id);
      setItems((prev) => prev.filter((it) => it.id !== id));
    } catch (err) {
      setError(err.message);
    }
  };

  return (
    <div>
      <div className="page-heading">
        <div>
          <p className="eyebrow">TASK MANAGEMENT</p>
          <h1>Action Items</h1>
          <p>Assign, filter, set due dates, and track follow-up tasks across List and Kanban views.</p>
        </div>

        <div className="segmented-control">
          <button
            type="button"
            className={view === "list" ? "active" : ""}
            onClick={() => setView("list")}
          >
            List
          </button>
          <button
            type="button"
            className={view === "kanban" ? "active" : ""}
            onClick={() => setView("kanban")}
          >
            Kanban
          </button>
        </div>
      </div>

      {error && <div className="error-banner">{error}</div>}

      <form className="content-card invite-bar invite-bar-6 mb-16" onSubmit={handleCreate}>
        <input
          type="text"
          required
          aria-label="Action item title"
          placeholder="Action item title..."
          value={form.title}
          onChange={(e) => setForm({ ...form, title: e.target.value })}
        />
        <input
          type="text"
          aria-label="Assigned person"
          placeholder="Assigned person..."
          value={form.assigneeName}
          onChange={(e) => setForm({ ...form, assigneeName: e.target.value })}
        />
        <input
          type="date"
          aria-label="Due date"
          value={form.deadlineDate}
          onChange={(e) => setForm({ ...form, deadlineDate: e.target.value })}
        />
        <select
          aria-label="Linked meeting"
          value={form.meetingId}
          onChange={(e) => setForm({ ...form, meetingId: e.target.value })}
        >
          <option value="">No linked meeting</option>
          {meetings.map((m) => (
            <option key={m.id} value={m.id}>
              {m.title}
            </option>
          ))}
        </select>
        <select
          aria-label="Priority"
          value={form.priority}
          onChange={(e) => setForm({ ...form, priority: e.target.value })}
        >
          <option value="High">High</option>
          <option value="Medium">Medium</option>
          <option value="Low">Low</option>
        </select>
        <button type="submit" className="primary-button">
          <Plus size={14} /> Add Task
        </button>
      </form>

      <div className="content-card mb-20">
        <div className="filter-pills mb-12" role="group" aria-label="Filter by status">
          {FILTER_PILLS.map((pill) => (
            <button
              key={pill}
              type="button"
              className={`filter-pill ${filters.status === pill ? "active" : ""}`}
              onClick={() => setFilters((prev) => ({ ...prev, status: pill }))}
            >
              {pill}
            </button>
          ))}
        </div>

        <div className="filter-bar">
          <div className="search-box">
            <Search size={14} />
            <input
              type="text"
              placeholder="Search task, assignee, or meeting..."
              value={filters.q}
              onChange={(e) => setFilters((prev) => ({ ...prev, q: e.target.value }))}
            />
          </div>
          <select
            className="select-input"
            aria-label="Filter by priority"
            value={filters.priority}
            onChange={(e) => setFilters((prev) => ({ ...prev, priority: e.target.value }))}
          >
            <option value="">All Priorities</option>
            <option value="High">High</option>
            <option value="Medium">Medium</option>
            <option value="Low">Low</option>
          </select>
          <select
            className="select-input"
            aria-label="Filter by assignee"
            value={filters.assignee}
            onChange={(e) => setFilters((prev) => ({ ...prev, assignee: e.target.value }))}
          >
            <option value="">All Assignees</option>
            {assignees.map((a) => (
              <option key={a} value={a}>
                {a}
              </option>
            ))}
          </select>
          <select
            className="select-input"
            aria-label="Filter by meeting"
            value={filters.meetingId}
            onChange={(e) => setFilters((prev) => ({ ...prev, meetingId: e.target.value }))}
          >
            <option value="">All Meetings</option>
            {meetings.map((m) => (
              <option key={m.id} value={m.id}>
                {m.title}
              </option>
            ))}
          </select>
          {hasActiveFilters && (
            <button type="button" className="secondary-button" onClick={clearFilters}>
              <X size={13} /> Clear
            </button>
          )}
        </div>
      </div>

      {filteredItems.length === 0 ? (
        <div className="content-card">
          <EmptyState
            icon={CheckSquare}
            title={hasActiveFilters ? "No tasks match your filters" : "No action items yet"}
            description={
              hasActiveFilters
                ? "Try clearing or adjusting your active filters."
                : "Create a task above to begin tracking team execution."
            }
            action={
              hasActiveFilters ? (
                <button type="button" className="secondary-button" onClick={clearFilters}>
                  Reset Filters
                </button>
              ) : null
            }
          />
        </div>
      ) : view === "list" ? (
        <div className="content-card">
          <div className="table-responsive">
            <table className="saas-table">
              <thead>
                <tr>
                  <th>Task</th>
                  <th>Assigned To</th>
                  <th>Due Date</th>
                  <th>Meeting</th>
                  <th>Priority</th>
                  <th>Status</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {filteredItems.map((item) => {
                  const overdue = isItemOverdue(item);
                  return (
                    <tr key={item.id}>
                      <td>
                        <strong>{item.title}</strong>
                      </td>
                      <td>{item.assigneeName}</td>
                      <td>
                        <input
                          type="date"
                          aria-label={`Due date for ${item.title}`}
                          className={`date-inline-input ${overdue ? "is-overdue" : ""}`}
                          value={formatDateInput(item.deadlineAt)}
                          onChange={(e) =>
                            handleUpdate(item.id, { deadlineAt: toDeadlineIso(e.target.value) })
                          }
                        />
                      </td>
                      <td>
                        {item.meetingId && item.meetingTitle ? (
                          <button
                            type="button"
                            className="kanban-meeting-link"
                            onClick={() => navigate(`/meetings/${item.meetingId}`)}
                          >
                            {item.meetingTitle}
                          </button>
                        ) : (
                          <span className="muted">—</span>
                        )}
                      </td>
                      <td>
                        <StatusBadge
                          label={item.priority}
                          variant={item.priority === "High" ? "danger" : "neutral"}
                        />
                      </td>
                      <td>
                        <select
                          className="select-input"
                          value={item.status}
                          onChange={(e) => handleUpdate(item.id, { status: e.target.value })}
                        >
                          {STATUSES.map((s) => (
                            <option key={s} value={s}>
                              {s}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td>
                        <div className="row-icon-actions">
                          <button
                            type="button"
                            className="icon-btn"
                            onClick={() =>
                              handleUpdate(item.id, {
                                status: item.status === "Completed" ? "Pending" : "Completed",
                              })
                            }
                            title="Toggle completed"
                          >
                            <Check size={14} />
                          </button>
                          <button
                            type="button"
                            className="icon-btn danger"
                            onClick={() => handleDelete(item.id)}
                            title="Delete task"
                          >
                            <Trash2 size={14} />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        <div className="kanban-grid">
          {KANBAN_STATUSES.map((col) => {
            const colItems = filteredItems.filter((i) => i.status === col);
            return (
              <div className="kanban-column" key={col}>
                <div className="kanban-col-header">
                  <strong>{col}</strong>
                  <span>{colItems.length}</span>
                </div>
                <div className="kanban-cards">
                  {colItems.map((item) => {
                    const overdue = isItemOverdue(item);
                    return (
                      <div className="kanban-card" key={item.id}>
                        <div className="kanban-card-top">
                          <StatusBadge
                            label={item.priority}
                            variant={item.priority === "High" ? "danger" : "neutral"}
                          />
                          <button
                            type="button"
                            className="icon-btn danger"
                            onClick={() => handleDelete(item.id)}
                            title="Delete task"
                            aria-label={`Delete ${item.title}`}
                          >
                            <Trash2 size={12} />
                          </button>
                        </div>
                        <strong>{item.title}</strong>
                        <p className="kanban-meta">{item.assigneeName}</p>
                        {item.deadlineAt && (
                          <div className={`kanban-due ${overdue ? "is-overdue" : ""}`}>
                            <Calendar size={11} />
                            <span>{new Date(item.deadlineAt).toLocaleDateString()}</span>
                          </div>
                        )}
                        {item.meetingId && item.meetingTitle && (
                          <button
                            type="button"
                            className="kanban-meeting-link mb-12"
                            onClick={() => navigate(`/meetings/${item.meetingId}`)}
                          >
                            {item.meetingTitle}
                          </button>
                        )}
                        <select
                          className="kanban-status-select"
                          value={item.status}
                          onChange={(e) => handleUpdate(item.id, { status: e.target.value })}
                        >
                          {STATUSES.map((s) => (
                            <option key={s} value={s}>
                              {s}
                            </option>
                          ))}
                        </select>
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
