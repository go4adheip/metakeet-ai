import { useEffect, useState } from "react";
import { Building2, CheckCircle2, Plus, Save } from "lucide-react";
import { platformApi } from "../services/api";
import { usePlatform } from "../context/platformStore";
import { StatusBadge } from "../components/ui/Common";

const ROLES = ["Super Admin", "Company Admin", "Manager", "Employee"];

export function CompanyPage() {
  const { setCompany } = usePlatform();
  const [workspace, setWorkspace] = useState(null);
  const [deptForm, setDeptForm] = useState({ name: "", leadName: "" });
  const [userForm, setUserForm] = useState({
    name: "",
    email: "",
    password: "",
    role: "Employee",
    title: "",
    departmentId: "",
  });
  const [feedback, setFeedback] = useState("");
  const [error, setError] = useState("");

  const loadWorkspace = () => {
    platformApi
      .getCompanyWorkspace()
      .then((res) => setWorkspace(res))
      .catch((err) => setError(err.message));
  };

  useEffect(() => {
    loadWorkspace();
  }, []);

  const saveCompany = async (e) => {
    e.preventDefault();
    if (!workspace?.company) return;
    setError("");
    try {
      const res = await platformApi.updateCompany({
        name: workspace.company.name,
        domain: workspace.company.domain,
        industry: workspace.company.industry,
        microsoftTenantId: workspace.company.microsoftTenantId,
      });
      setCompany(res.company);
      setFeedback("Company profile updated in PostgreSQL.");
    } catch (err) {
      setError(err.message);
    }
  };

  const handleAddDept = async (e) => {
    e.preventDefault();
    if (!deptForm.name.trim()) return;
    setError("");
    try {
      await platformApi.createDepartment(deptForm);
      setDeptForm({ name: "", leadName: "" });
      loadWorkspace();
    } catch (err) {
      setError(err.message);
    }
  };

  const handleAddUser = async (e) => {
    e.preventDefault();
    setError("");
    try {
      await platformApi.createUser({
        ...userForm,
        departmentId: userForm.departmentId || null,
      });
      setUserForm({
        name: "",
        email: "",
        password: "",
        role: "Employee",
        title: "",
        departmentId: "",
      });
      setFeedback("Employee account created with bcrypt password hash.");
      loadWorkspace();
    } catch (err) {
      setError(err.message);
    }
  };

  const handleRoleChange = async (userId, role) => {
    try {
      await platformApi.updateUserRole(userId, role);
      loadWorkspace();
    } catch (err) {
      setError(err.message);
    }
  };

  return (
    <div>
      <div className="page-heading">
        <div>
          <p className="eyebrow">POSTGRESQL MULTI-TENANT RBAC</p>
          <h1>Company Management</h1>
          <p>
            Manage organization profile, Microsoft 365 Tenant ID, departments,
            and role-based access control.
          </p>
        </div>
      </div>

      {error && <div className="error-banner">{error}</div>}
      {feedback && <div className="success-banner">{feedback}</div>}

      {workspace && (
        <div className="settings-stack">
          <div className="dashboard-bottom-grid">
            <form className="content-card form-stack" onSubmit={saveCompany}>
              <div className="card-heading">
                <h3>Company Profile</h3>
                <Building2 size={17} />
              </div>
              <label>
                <span>Company Name</span>
                <input
                  type="text"
                  value={workspace.company.name}
                  onChange={(e) =>
                    setWorkspace({
                      ...workspace,
                      company: { ...workspace.company, name: e.target.value },
                    })
                  }
                />
              </label>
              <div className="form-two-col">
                <label>
                  <span>Domain</span>
                  <input
                    type="text"
                    value={workspace.company.domain}
                    onChange={(e) =>
                      setWorkspace({
                        ...workspace,
                        company: { ...workspace.company, domain: e.target.value },
                      })
                    }
                  />
                </label>
                <label>
                  <span>Microsoft 365 Tenant ID</span>
                  <input
                    type="text"
                    value={workspace.company.microsoftTenantId || ""}
                    placeholder="Azure Entra Tenant UUID"
                    onChange={(e) =>
                      setWorkspace({
                        ...workspace,
                        company: {
                          ...workspace.company,
                          microsoftTenantId: e.target.value,
                        },
                      })
                    }
                  />
                </label>
              </div>
              <button type="submit" className="primary-button">
                <Save size={14} /> Save Company Profile
              </button>
            </form>

            <div className="content-card form-stack">
              <h3>Departments ({workspace.departments.length})</h3>
              <div className="dept-chips">
                {workspace.departments.map((d) => (
                  <div className="dept-chip" key={d.id}>
                    <strong>{d.name}</strong>
                    <span>Lead: {d.leadName || "Unassigned"}</span>
                  </div>
                ))}
              </div>

              <form className="custom-recipient-row" onSubmit={handleAddDept}>
                <input
                  type="text"
                  placeholder="Department name..."
                  value={deptForm.name}
                  onChange={(e) => setDeptForm({ ...deptForm, name: e.target.value })}
                />
                <input
                  type="text"
                  placeholder="Lead name..."
                  value={deptForm.leadName}
                  onChange={(e) =>
                    setDeptForm({ ...deptForm, leadName: e.target.value })
                  }
                />
                <button type="submit" className="secondary-button">
                  <Plus size={14} /> Add
                </button>
              </form>
            </div>
          </div>

          <div className="content-card">
            <div className="card-heading">
              <div>
                <h3>
                  Workspace Subscription:{" "}
                  {workspace.subscription?.planName || "Free Unlimited"} (
                  {workspace.subscription?.priceLabel || "₹0"}/month)
                </h3>
                <p>
                  All METAKEET AI modules are unlocked for internal company use with{" "}
                  <strong>{workspace.subscription?.seatLimitLabel || "Unlimited"}</strong>{" "}
                  seats and no artificial usage caps (subject only to local server hardware
                  capacity).
                </p>
              </div>
              <StatusBadge label="All Features Unlocked · ₹0" variant="success" />
            </div>

            <div className="dept-chips">
              {(workspace.subscription?.features || []).map((feat) => (
                <div className="dept-chip" key={feat.key}>
                  <strong>
                    <CheckCircle2 size={13} /> {feat.label}
                  </strong>
                  <span>{feat.limit}</span>
                </div>
              ))}
            </div>
          </div>

          <div className="content-card">
            <h3>Employees ({workspace.users.length})</h3>
            <div className="table-responsive">
              <table className="saas-table">
                <thead>
                  <tr>
                    <th>Name</th>
                    <th>Email</th>
                    <th>Department</th>
                    <th>Role</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {workspace.users.map((u) => (
                    <tr key={u.id}>
                      <td>
                        <strong>{u.name}</strong>
                      </td>
                      <td>{u.email}</td>
                      <td>{u.departmentName || "General"}</td>
                      <td>
                        <select
                          className="select-input"
                          value={u.role}
                          onChange={(e) => handleRoleChange(u.id, e.target.value)}
                        >
                          {ROLES.map((r) => (
                            <option key={r} value={r}>
                              {r}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td>
                        <StatusBadge label={u.status} variant="success" />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <form className="invite-bar" onSubmit={handleAddUser}>
              <input
                type="text"
                required
                placeholder="Full name"
                value={userForm.name}
                onChange={(e) => setUserForm({ ...userForm, name: e.target.value })}
              />
              <input
                type="email"
                required
                placeholder="Work email"
                value={userForm.email}
                onChange={(e) => setUserForm({ ...userForm, email: e.target.value })}
              />
              <input
                type="password"
                required
                minLength={8}
                placeholder="Temp password (8+ chars)"
                value={userForm.password}
                onChange={(e) =>
                  setUserForm({ ...userForm, password: e.target.value })
                }
              />
              <select
                value={userForm.role}
                onChange={(e) => setUserForm({ ...userForm, role: e.target.value })}
              >
                {ROLES.map((r) => (
                  <option key={r} value={r}>
                    {r}
                  </option>
                ))}
              </select>
              <button type="submit" className="primary-button">
                <Plus size={14} /> Add Employee
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
