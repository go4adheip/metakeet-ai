import { useMemo, useState } from "react";
import {
  Check,
  CheckSquare,
  Edit3,
  Kanban,
  List,
  Plus,
  Search,
  Trash2,
  Users,
  X,
} from "lucide-react";
import { useApp } from "../context/appContextStore";
import { EmptyState, StatusBadge } from "../components/ui/Common";

const STATUS_COLUMNS = ["Pending", "In Progress", "Overdue", "Completed"];

export function ActionItemsPage() {
  const {
    actionItems,
    users,
    meetings,
    addActionItem,
    updateActionItem,
    deleteActionItem,
    toggleTaskStatus,
  } = useApp();

  const [viewMode, setViewMode] = useState("list"); // list | kanban | employees
  const [query, setQuery] = useState("");
  const [employeeFilter, setEmployeeFilter] = useState("All");
  const [priorityFilter, setPriorityFilter] = useState("All");
  const [statusFilter, setStatusFilter] = useState("All");

  const [formOpen, setFormOpen] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [formState, setFormState] = useState({
    title: "",
    description: "",
    assignee: users[1]?.name || "Rahul Verma",
    meetingId: meetings[0]?.id || "",
    deadlineLabel: "This Friday, 5:00 PM",
    priority: "Medium",
    status: "Pending",
  });

  const filteredTasks = useMemo(() => {
    const q = query.trim().toLowerCase();
    return actionItems.filter((task) => {
      if (employeeFilter !== "All" && task.assignee !== employeeFilter)
        return false;
      if (priorityFilter !== "All" && task.priority !== priorityFilter)
        return false;
      if (statusFilter !== "All" && task.status !== statusFilter) return false;
      if (!q) return true;
      return (
        task.title.toLowerCase().includes(q) ||
        task.assignee.toLowerCase().includes(q) ||
        (task.meetingTitle || "").toLowerCase().includes(q)
      );
    });
  }, [actionItems, query, employeeFilter, priorityFilter, statusFilter]);

  const employeeGroups = useMemo(() => {
    const map = {};
    filteredTasks.forEach((task) => {
      const name = task.assignee || "Not specified";
      if (!map[name]) {
        map[name] = {
          name,
          tasks: [],
          completed: 0,
          pending: 0,
          overdue: 0,
        };
      }
      map[name].tasks.push(task);
      if (task.status === "Completed") map[name].completed += 1;
      else if (task.status === "Overdue") map[name].overdue += 1;
      else map[name].pending += 1;
    });
    return Object.values(map);
  }, [filteredTasks]);

  const openCreateModal = () => {
    setEditingId(null);
    setFormState({
      title: "",
      description: "",
      assignee: users[1]?.name || "Rahul Verma",
      meetingId: meetings[0]?.id || "",
      deadlineLabel: "Next Monday, 5:00 PM",
      priority: "Medium",
      status: "Pending",
    });
    setFormOpen(true);
  };

  const openEditModal = (task) => {
    setEditingId(task.id);
    setFormState({
      title: task.title,
      description: task.description || "",
      assignee: task.assignee,
      meetingId: task.meetingId || "",
      deadlineLabel: task.deadlineLabel || "Needs confirmation",
      priority: task.priority,
      status: task.status,
    });
    setFormOpen(true);
  };

  const handleSaveForm = (e) => {
    e.preventDefault();
    if (!formState.title.trim()) return;
    const matchedMeeting = meetings.find((m) => m.id === formState.meetingId);
    const matchedUser = users.find((u) => u.name === formState.assignee);

    const payload = {
      ...formState,
      title: formState.title.trim(),
      meetingTitle: matchedMeeting?.title || "Manual Entry",
      department: matchedUser?.department || "Operations",
    };

    if (editingId) {
      updateActionItem(editingId, payload);
    } else {
      addActionItem(payload);
    }
    setFormOpen(false);
  };

  const getPriorityVariant = (p) =>
    p === "High" ? "danger" : p === "Medium" ? "warning" : "neutral";

  const getStatusVariant = (s) =>
    s === "Completed"
      ? "success"
      : s === "Overdue"
      ? "danger"
      : s === "In Progress"
      ? "blue"
      : "warning";

  return (
    <div className="action-items-page">
      <div className="page-heading">
        <div>
          <p className="eyebrow">COMMITMENT & TASK TRACKER</p>
          <h1>Action Items</h1>
          <p>
            Track extracted tasks, owners, priorities, and deadlines across
            List, Kanban Board, and Employee-wise views.
          </p>
        </div>

        <div className="header-actions">
          <div className="segmented-control">
            <button
              type="button"
              className={viewMode === "list" ? "active" : ""}
              onClick={() => setViewMode("list")}
            >
              <List size={14} /> List
            </button>
            <button
              type="button"
              className={viewMode === "kanban" ? "active" : ""}
              onClick={() => setViewMode("kanban")}
            >
              <Kanban size={14} /> Kanban
            </button>
            <button
              type="button"
              className={viewMode === "employees" ? "active" : ""}
              onClick={() => setViewMode("employees")}
            >
              <Users size={14} /> By Employee
            </button>
          </div>

          <button
            type="button"
            className="primary-button"
            onClick={openCreateModal}
          >
            <Plus size={16} />
            New Action Item
          </button>
        </div>
      </div>

      {/* Filters Toolbar */}
      <div className="content-card filters-bar">
        <div className="search-box">
          <Search size={15} />
          <input
            type="text"
            placeholder="Search tasks, owners, meetings..."
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>

        <div className="filter-selects">
          <select
            value={employeeFilter}
            onChange={(e) => setEmployeeFilter(e.target.value)}
            aria-label="Filter by employee"
          >
            <option value="All">All Employees</option>
            {users.map((u) => (
              <option key={u.id} value={u.name}>
                {u.name}
              </option>
            ))}
          </select>

          <select
            value={priorityFilter}
            onChange={(e) => setPriorityFilter(e.target.value)}
            aria-label="Filter by priority"
          >
            <option value="All">All Priorities</option>
            <option value="High">High</option>
            <option value="Medium">Medium</option>
            <option value="Low">Low</option>
          </select>

          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            aria-label="Filter by status"
          >
            <option value="All">All Statuses</option>
            {STATUS_COLUMNS.map((st) => (
              <option key={st} value={st}>
                {st}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Views */}
      {filteredTasks.length === 0 ? (
        <div className="content-card">
          <EmptyState
            icon={CheckSquare}
            title="No action items match your filters"
            description="Create a new action item or reset your filter selections."
          />
        </div>
      ) : viewMode === "list" ? (
        <div className="content-card">
          <div className="table-responsive">
            <table className="saas-table">
              <thead>
                <tr>
                  <th>Task</th>
                  <th>Assigned To</th>
                  <th>Meeting Reference</th>
                  <th>Deadline</th>
                  <th>Priority</th>
                  <th>Status</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {filteredTasks.map((task) => (
                  <tr key={task.id}>
                    <td>
                      <div className="table-primary-cell">
                        <strong>{task.title}</strong>
                        <span>{task.description || task.department}</span>
                      </div>
                    </td>
                    <td>{task.assignee}</td>
                    <td>
                      <span className="muted-table-text">
                        {task.meetingTitle}
                      </span>
                    </td>
                    <td>{task.deadlineLabel}</td>
                    <td>
                      <StatusBadge
                        label={task.priority}
                        variant={getPriorityVariant(task.priority)}
                      />
                    </td>
                    <td>
                      <StatusBadge
                        label={task.status}
                        variant={getStatusVariant(task.status)}
                      />
                    </td>
                    <td>
                      <div className="row-icon-actions">
                        <button
                          type="button"
                          className="icon-btn"
                          onClick={() => toggleTaskStatus(task.id)}
                          title={
                            task.status === "Completed"
                              ? "Reopen task"
                              : "Mark completed"
                          }
                        >
                          <Check size={14} />
                        </button>
                        <button
                          type="button"
                          className="icon-btn"
                          onClick={() => openEditModal(task)}
                          title="Edit task"
                        >
                          <Edit3 size={14} />
                        </button>
                        <button
                          type="button"
                          className="icon-btn danger"
                          onClick={() => deleteActionItem(task.id)}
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
      ) : viewMode === "kanban" ? (
        <div className="kanban-grid">
          {STATUS_COLUMNS.map((colStatus) => {
            const colTasks = filteredTasks.filter(
              (t) => t.status === colStatus
            );
            return (
              <div className="kanban-column" key={colStatus}>
                <div className="kanban-col-header">
                  <StatusBadge
                    label={colStatus}
                    variant={getStatusVariant(colStatus)}
                  />
                  <span>{colTasks.length}</span>
                </div>

                <div className="kanban-cards">
                  {colTasks.map((task) => (
                    <div className="kanban-card" key={task.id}>
                      <div className="kanban-card-top">
                        <StatusBadge
                          label={task.priority}
                          variant={getPriorityVariant(task.priority)}
                        />
                        <div className="row-icon-actions">
                          <button
                            type="button"
                            className="icon-btn"
                            onClick={() => openEditModal(task)}
                            title="Edit task"
                          >
                            <Edit3 size={13} />
                          </button>
                          <button
                            type="button"
                            className="icon-btn danger"
                            onClick={() => deleteActionItem(task.id)}
                            title="Delete task"
                          >
                            <Trash2 size={13} />
                          </button>
                        </div>
                      </div>

                      <strong>{task.title}</strong>
                      <p className="kanban-meta">
                        {task.assignee} · {task.deadlineLabel}
                      </p>

                      <select
                        className="kanban-status-select"
                        value={task.status}
                        onChange={(e) =>
                          updateActionItem(task.id, { status: e.target.value })
                        }
                        aria-label={`Change status for ${task.title}`}
                      >
                        {STATUS_COLUMNS.map((s) => (
                          <option key={s} value={s}>
                            Move to: {s}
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
      ) : (
        <div className="employee-cards-grid">
          {employeeGroups.map((group) => (
            <div className="content-card" key={group.name}>
              <div className="card-heading">
                <div>
                  <h3>{group.name}</h3>
                  <p>{group.tasks.length} assigned action items</p>
                </div>
                <div className="header-actions">
                  <StatusBadge
                    label={`${group.completed} Done`}
                    variant="success"
                  />
                  {group.overdue > 0 && (
                    <StatusBadge
                      label={`${group.overdue} Overdue`}
                      variant="danger"
                    />
                  )}
                </div>
              </div>

              <div className="task-feed">
                {group.tasks.map((task) => (
                  <div className="task-feed-row" key={task.id}>
                    <button
                      type="button"
                      className="task-checkbox"
                      onClick={() => toggleTaskStatus(task.id)}
                      title="Toggle completed"
                    >
                      <span
                        className={`checkbox-box ${
                          task.status === "Completed" ? "checked" : ""
                        }`}
                      />
                    </button>
                    <div className="task-feed-main">
                      <div className="task-feed-title">
                        <strong>{task.title}</strong>
                      </div>
                      <div className="task-feed-meta">
                        <span>{task.meetingTitle}</span>
                        <span>·</span>
                        <span>{task.deadlineLabel}</span>
                      </div>
                    </div>
                    <StatusBadge
                      label={task.status}
                      variant={getStatusVariant(task.status)}
                    />
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Create / Edit Task Modal */}
      {formOpen && (
        <div className="modal-backdrop" onClick={() => setFormOpen(false)}>
          <form
            className="summary-modal small-modal"
            onClick={(e) => e.stopPropagation()}
            onSubmit={handleSaveForm}
          >
            <div className="modal-header">
              <h2>{editingId ? "Edit Action Item" : "New Action Item"}</h2>
              <button
                type="button"
                className="modal-close-btn"
                onClick={() => setFormOpen(false)}
              >
                <X size={17} />
              </button>
            </div>

            <div className="modal-body form-stack">
              <label>
                <span>Task Title</span>
                <input
                  type="text"
                  required
                  value={formState.title}
                  onChange={(e) =>
                    setFormState({ ...formState, title: e.target.value })
                  }
                  placeholder="e.g., Finalize client dashboard API testing"
                />
              </label>

              <label>
                <span>Description</span>
                <textarea
                  rows={2}
                  value={formState.description}
                  onChange={(e) =>
                    setFormState({ ...formState, description: e.target.value })
                  }
                />
              </label>

              <div className="form-two-col">
                <label>
                  <span>Assigned Employee</span>
                  <select
                    value={formState.assignee}
                    onChange={(e) =>
                      setFormState({ ...formState, assignee: e.target.value })
                    }
                  >
                    {users.map((u) => (
                      <option key={u.id} value={u.name}>
                        {u.name}
                      </option>
                    ))}
                  </select>
                </label>

                <label>
                  <span>Deadline</span>
                  <input
                    type="text"
                    value={formState.deadlineLabel}
                    onChange={(e) =>
                      setFormState({
                        ...formState,
                        deadlineLabel: e.target.value,
                      })
                    }
                  />
                </label>
              </div>

              <div className="form-two-col">
                <label>
                  <span>Priority</span>
                  <select
                    value={formState.priority}
                    onChange={(e) =>
                      setFormState({ ...formState, priority: e.target.value })
                    }
                  >
                    <option value="High">High</option>
                    <option value="Medium">Medium</option>
                    <option value="Low">Low</option>
                  </select>
                </label>

                <label>
                  <span>Status</span>
                  <select
                    value={formState.status}
                    onChange={(e) =>
                      setFormState({ ...formState, status: e.target.value })
                    }
                  >
                    {STATUS_COLUMNS.map((st) => (
                      <option key={st} value={st}>
                        {st}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              <label>
                <span>Meeting Reference</span>
                <select
                  value={formState.meetingId}
                  onChange={(e) =>
                    setFormState({ ...formState, meetingId: e.target.value })
                  }
                >
                  {meetings.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.title}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <div className="modal-footer">
              <button
                type="button"
                className="secondary-button"
                onClick={() => setFormOpen(false)}
              >
                Cancel
              </button>
              <button type="submit" className="primary-button">
                {editingId ? "Save Task" : "Create Task"}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
