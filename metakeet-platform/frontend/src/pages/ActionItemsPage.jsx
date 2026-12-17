import { useEffect, useState } from "react";
import { Check, CheckSquare, Plus, Trash2 } from "lucide-react";
import { platformApi } from "../services/api";
import { EmptyState, StatusBadge } from "../components/ui/Common";

const STATUSES = ["Pending", "In Progress", "Overdue", "Completed"];

export function ActionItemsPage() {
  const [items, setItems] = useState([]);
  const [meetings, setMeetings] = useState([]);
  const [view, setView] = useState("list"); // list | kanban
  const [form, setForm] = useState({
    title: "",
    assigneeName: "",
    meetingId: "",
    priority: "Medium",
    status: "Pending",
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

  const handleCreate = async (e) => {
    e.preventDefault();
    if (!form.title.trim()) return;
    setError("");
    try {
      const res = await platformApi.createActionItem({
        title: form.title.trim(),
        assigneeName: form.assigneeName.trim() || "Not specified",
        meetingId: form.meetingId || null,
        priority: form.priority,
        status: form.status,
      });
      setItems((prev) => [res.actionItem, ...prev]);
      setForm({
        title: "",
        assigneeName: "",
        meetingId: "",
        priority: "Medium",
        status: "Pending",
      });
    } catch (err) {
      setError(err.message);
    }
  };

  const handleStatusChange = async (id, nextStatus) => {
    try {
      const res = await platformApi.updateActionItem(id, { status: nextStatus });
      setItems((prev) => prev.map((it) => (it.id === id ? res.actionItem : it)));
    } catch (err) {
      setError(err.message);
    }
  };

  const handleDelete = async (id) => {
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
          <p className="eyebrow">POSTGRESQL TASK MANAGEMENT</p>
          <h1>Action Items</h1>
          <p>Create, assign, and track action items across List and Kanban views.</p>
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

      <form className="content-card invite-bar mb-20" onSubmit={handleCreate}>
        <input
          type="text"
          required
          placeholder="Action item title..."
          value={form.title}
          onChange={(e) => setForm({ ...form, title: e.target.value })}
        />
        <input
          type="text"
          placeholder="Assigned person..."
          value={form.assigneeName}
          onChange={(e) => setForm({ ...form, assigneeName: e.target.value })}
        />
        <select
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

      {items.length === 0 ? (
        <div className="content-card">
          <EmptyState
            icon={CheckSquare}
            title="No action items yet"
            description="Create a task above to begin tracking team execution."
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
                  <th>Priority</th>
                  <th>Status</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {items.map((item) => (
                  <tr key={item.id}>
                    <td>
                      <strong>{item.title}</strong>
                    </td>
                    <td>{item.assigneeName}</td>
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
                        onChange={(e) => handleStatusChange(item.id, e.target.value)}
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
                            handleStatusChange(
                              item.id,
                              item.status === "Completed" ? "Pending" : "Completed"
                            )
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
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        <div className="kanban-grid">
          {STATUSES.map((col) => {
            const colItems = items.filter((i) => i.status === col);
            return (
              <div className="kanban-column" key={col}>
                <div className="kanban-col-header">
                  <strong>{col}</strong>
                  <span>{colItems.length}</span>
                </div>
                <div className="kanban-cards">
                  {colItems.map((item) => (
                    <div className="kanban-card" key={item.id}>
                      <strong>{item.title}</strong>
                      <p className="kanban-meta">{item.assigneeName}</p>
                      <select
                        className="kanban-status-select"
                        value={item.status}
                        onChange={(e) => handleStatusChange(item.id, e.target.value)}
                      >
                        {STATUSES.map((s) => (
                          <option key={s} value={s}>
                            {s}
                          </option>
                        ))}
                      </select>
                    </div>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
