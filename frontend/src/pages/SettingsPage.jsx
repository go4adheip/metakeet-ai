import { useState } from "react";
import {
  Building2,
  Check,
  CreditCard,
  Plus,
  Shield,
  Sparkles,
  UserCheck,
  Video,
} from "lucide-react";
import { useApp } from "../context/appContextStore";
import { apiClient } from "../services/api";
import { PRICING_PLANS } from "../data/demoData";
import { StatusBadge } from "../components/ui/Common";
import { formatMeetingDate } from "../utils/metrics";

const TABS = [
  { id: "profile", label: "Profile & Notifications" },
  { id: "company", label: "Company & RBAC" },
  { id: "media", label: "Audio & Video Intelligence" },
  { id: "privacy", label: "Privacy, Retention & Audit Logs" },
  { id: "pricing", label: "Plans & Pricing (₹199/user)" },
];

const ROLES = ["Super Admin", "Company Admin", "Manager", "Employee"];

export function SettingsPage() {
  const {
    company,
    updateCompany,
    departments,
    addDepartment,
    users,
    inviteEmployee,
    updateUserRole,
    currentUser,
    settings,
    updateSettings,
    auditLogs,
  } = useApp();

  const [activeTab, setActiveTab] = useState("profile");
  const [savedToast, setSavedToast] = useState("");
  const [deptName, setDeptName] = useState("");
  const [deptLead, setDeptLead] = useState("");
  const [inviteForm, setInviteForm] = useState({
    name: "",
    email: "",
    role: "Employee",
    department: departments[0]?.name || "Operations",
    title: "",
  });
  const [proSeats, setProSeats] = useState(company.seatsTotal || 25);

  const flashSaved = (msg) => {
    setSavedToast(msg);
    setTimeout(() => setSavedToast(""), 2400);
  };

  const handleInvite = (e) => {
    e.preventDefault();
    if (!inviteForm.name.trim() || !inviteForm.email.trim()) return;
    inviteEmployee(inviteForm);
    setInviteForm({
      name: "",
      email: "",
      role: "Employee",
      department: departments[0]?.name || "Operations",
      title: "",
    });
    flashSaved("Employee added to workspace (Demo Mode)");
  };

  const handleAddDepartment = (e) => {
    e.preventDefault();
    if (!deptName.trim()) return;
    addDepartment(deptName, deptLead);
    setDeptName("");
    setDeptLead("");
    flashSaved("Department created");
  };

  return (
    <div className="settings-page">
      <div className="page-heading">
        <div>
          <p className="eyebrow">WORKSPACE ADMINISTRATION & PREFERENCES</p>
          <h1>Settings</h1>
          <p>
            Manage profile, company RBAC, audio/video intelligence, retention
            policies, audit logs, and subscription plans.
          </p>
        </div>

        {savedToast && (
          <div className="saved-toast">
            <Check size={14} /> {savedToast}
          </div>
        )}
      </div>

      {/* Tabs */}
      <div className="settings-tabs">
        {TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            className={`mode-tab ${activeTab === t.id ? "active" : ""}`}
            onClick={() => setActiveTab(t.id)}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* Profile & Notifications */}
      {activeTab === "profile" && (
        <div className="dashboard-bottom-grid">
          <div className="content-card form-stack">
            <div className="card-heading">
              <div>
                <h3>User Profile</h3>
                <p>Active workspace identity and RBAC role</p>
              </div>
              <UserCheck size={18} className="insight-sparkle" />
            </div>

            <label>
              <span>Full Name</span>
              <input type="text" value={currentUser.name} readOnly />
            </label>
            <label>
              <span>Email Address</span>
              <input type="email" value={currentUser.email} readOnly />
            </label>
            <div className="form-two-col">
              <label>
                <span>Role</span>
                <input type="text" value={currentUser.role} readOnly />
              </label>
              <label>
                <span>Department</span>
                <input type="text" value={currentUser.department} readOnly />
              </label>
            </div>
          </div>

          <div className="content-card form-stack">
            <div className="card-heading">
              <div>
                <h3>Notifications & AI Preferences</h3>
                <p>Configure alerts, LLM provider, and email signature</p>
              </div>
              <Sparkles size={18} className="insight-sparkle" />
            </div>

            <label className="consent-checkbox-row">
              <input
                type="checkbox"
                checked={settings.notifyOverdueTasks}
                onChange={(e) => {
                  updateSettings({ notifyOverdueTasks: e.target.checked });
                  flashSaved("Notification preference saved");
                }}
              />
              <span>Alert on overdue tasks in AI Intelligence popover</span>
            </label>

            <label className="consent-checkbox-row">
              <input
                type="checkbox"
                checked={settings.notifySummaryReady}
                onChange={(e) => {
                  updateSettings({ notifySummaryReady: e.target.checked });
                  flashSaved("Notification preference saved");
                }}
              />
              <span>Notify when AI meeting summary & actions are ready</span>
            </label>

            <label>
              <span>Configurable AI Summary Provider</span>
              <select
                value={settings.aiProvider}
                onChange={(e) => {
                  updateSettings({ aiProvider: e.target.value });
                  flashSaved("AI provider updated");
                }}
              >
                <option value="configurable_open_llm">
                  Open-Source LLM (Self-Hosted / Ollama / vLLM)
                </option>
                <option value="openai_compatible">
                  OpenAI-Compatible Endpoint (Configurable Env)
                </option>
                <option value="azure_openai">
                  Azure OpenAI Enterprise Tenant
                </option>
              </select>
            </label>

            <label>
              <span>Default Follow-up Email Signature</span>
              <textarea
                rows={2}
                value={settings.emailSignature}
                onChange={(e) =>
                  updateSettings({ emailSignature: e.target.value })
                }
              />
            </label>
          </div>
        </div>
      )}

      {/* Company & RBAC */}
      {activeTab === "company" && (
        <div className="settings-stack">
          <div className="dashboard-bottom-grid">
            <div className="content-card form-stack">
              <div className="card-heading">
                <div>
                  <h3>Company Profile & Tenant Isolation</h3>
                  <p>Organization-level separation enforced across all queries</p>
                </div>
                <Building2 size={18} className="insight-sparkle" />
              </div>

              <label>
                <span>Company Name</span>
                <input
                  type="text"
                  value={company.name}
                  onChange={(e) => updateCompany({ name: e.target.value })}
                />
              </label>

              <div className="form-two-col">
                <label>
                  <span>Primary Domain</span>
                  <input
                    type="text"
                    value={company.domain}
                    onChange={(e) => updateCompany({ domain: e.target.value })}
                  />
                </label>
                <label>
                  <span>Industry</span>
                  <input
                    type="text"
                    value={company.industry}
                    onChange={(e) =>
                      updateCompany({ industry: e.target.value })
                    }
                  />
                </label>
              </div>
            </div>

            <div className="content-card form-stack">
              <div className="card-heading">
                <div>
                  <h3>Departments ({departments.length})</h3>
                  <p>Organize teams for analytics and access filtering</p>
                </div>
              </div>

              <div className="dept-chips">
                {departments.map((d) => (
                  <div className="dept-chip" key={d.id}>
                    <strong>{d.name}</strong>
                    <span>Lead: {d.lead}</span>
                  </div>
                ))}
              </div>

              <form className="custom-recipient-row" onSubmit={handleAddDepartment}>
                <input
                  type="text"
                  placeholder="New department name..."
                  value={deptName}
                  onChange={(e) => setDeptName(e.target.value)}
                />
                <input
                  type="text"
                  placeholder="Lead name..."
                  value={deptLead}
                  onChange={(e) => setDeptLead(e.target.value)}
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
                <h3>Employee Management & Role-Based Access ({users.length})</h3>
                <p>
                  Roles: Super Admin, Company Admin, Manager, and Employee
                </p>
              </div>
            </div>

            <div className="table-responsive">
              <table className="saas-table">
                <thead>
                  <tr>
                    <th>Employee</th>
                    <th>Department</th>
                    <th>Title</th>
                    <th>RBAC Role</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {users.map((u) => (
                    <tr key={u.id}>
                      <td>
                        <div className="table-primary-cell">
                          <strong>{u.name}</strong>
                          <span>{u.email}</span>
                        </div>
                      </td>
                      <td>{u.department}</td>
                      <td>{u.title}</td>
                      <td>
                        <select
                          value={u.role}
                          onChange={(e) => {
                            updateUserRole(u.id, e.target.value);
                            flashSaved(`Updated role for ${u.name}`);
                          }}
                          aria-label={`Role for ${u.name}`}
                        >
                          {ROLES.map((r) => (
                            <option key={r} value={r}>
                              {r}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td>
                        <StatusBadge label={u.status || "Active"} variant="success" />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <form className="invite-bar" onSubmit={handleInvite}>
              <input
                type="text"
                required
                placeholder="Full name"
                value={inviteForm.name}
                onChange={(e) =>
                  setInviteForm({ ...inviteForm, name: e.target.value })
                }
              />
              <input
                type="email"
                required
                placeholder="Work email"
                value={inviteForm.email}
                onChange={(e) =>
                  setInviteForm({ ...inviteForm, email: e.target.value })
                }
              />
              <select
                value={inviteForm.department}
                onChange={(e) =>
                  setInviteForm({ ...inviteForm, department: e.target.value })
                }
              >
                {departments.map((d) => (
                  <option key={d.id} value={d.name}>
                    {d.name}
                  </option>
                ))}
              </select>
              <select
                value={inviteForm.role}
                onChange={(e) =>
                  setInviteForm({ ...inviteForm, role: e.target.value })
                }
              >
                {ROLES.map((r) => (
                  <option key={r} value={r}>
                    {r}
                  </option>
                ))}
              </select>
              <button type="submit" className="primary-button">
                <Plus size={14} /> Invite Employee
              </button>
            </form>
          </div>
        </div>
      )}

      {/* Audio & Video Intelligence Settings */}
      {activeTab === "media" && (
        <div className="content-card form-stack">
          <div className="card-heading">
            <div>
              <h3>Audio & Video Meeting Intelligence Settings</h3>
              <p>
                Control capture modes, screen-sharing OCR, Faster-Whisper
                language, and mandatory consent enforcement.
              </p>
            </div>
            <Video size={18} className="insight-sparkle" />
          </div>

          <div className="form-two-col">
            <label>
              <span>Capture Mode</span>
              <select
                value={settings.audioVideoMode}
                onChange={(e) => {
                  updateSettings({ audioVideoMode: e.target.value });
                  flashSaved("Media mode saved");
                }}
              >
                <option value="audio_only">Audio-Only Mode</option>
                <option value="audio_video">
                  Audio + Video & Screen-Sharing Mode
                </option>
              </select>
            </label>

            <label>
              <span>Transcription Language</span>
              <select
                value={settings.transcriptionLanguage}
                onChange={(e) => {
                  updateSettings({ transcriptionLanguage: e.target.value });
                  flashSaved("Language saved");
                }}
              >
                <option value="en-IN">English (India / Global)</option>
                <option value="en-US">English (US)</option>
                <option value="multi">Auto-Detect Multilingual</option>
              </select>
            </label>
          </div>

          <div className="form-two-col">
            <label>
              <span>Speech-to-Text Engine</span>
              <select
                value={settings.whisperModel}
                onChange={(e) => {
                  updateSettings({ whisperModel: e.target.value });
                  flashSaved("STT model updated");
                }}
              >
                <option value="faster-whisper-medium">
                  Faster-Whisper Medium (Recommended)
                </option>
                <option value="faster-whisper-large-v3">
                  Faster-Whisper Large-v3 (High Accuracy)
                </option>
              </select>
            </label>

            <label>
              <span>Recording Quality</span>
              <select
                value={settings.recordingQuality}
                onChange={(e) => {
                  updateSettings({ recordingQuality: e.target.value });
                  flashSaved("Quality saved");
                }}
              >
                <option value="standard_720p">Standard (720p / 64kbps)</option>
                <option value="high_1080p">High (1080p / 128kbps)</option>
              </select>
            </label>
          </div>

          <label className="consent-checkbox-row">
            <input
              type="checkbox"
              checked={settings.screenShareAnalysis}
              onChange={(e) => {
                updateSettings({ screenShareAnalysis: e.target.checked });
                flashSaved("Screen-share OCR setting updated");
              }}
            />
            <span>
              Enable Screen-Sharing Intelligence (extract slide text, metrics &
              charts when permitted)
            </span>
          </label>

          <label className="consent-checkbox-row">
            <input
              type="checkbox"
              checked={settings.speakerIdentification}
              onChange={(e) => {
                updateSettings({ speakerIdentification: e.target.checked });
                flashSaved("Speaker identification updated");
              }}
            />
            <span>Enable Speaker Identification (diarization where supported)</span>
          </label>

          <label className="consent-checkbox-row">
            <input
              type="checkbox"
              checked={settings.requireParticipantConsent}
              onChange={(e) => {
                updateSettings({ requireParticipantConsent: e.target.checked });
                flashSaved("Consent policy updated");
              }}
            />
            <span>
              Enforce visible recording indicator & participant consent check
              before capture
            </span>
          </label>
        </div>
      )}

      {/* Privacy, Retention & Audit Logs */}
      {activeTab === "privacy" && (
        <div className="settings-stack">
          <div className="content-card form-stack">
            <div className="card-heading">
              <div>
                <h3>Privacy & Data Retention Controls</h3>
                <p>
                  Media binaries are stored in object storage (not PostgreSQL
                  blobs) with configurable retention lifecycles.
                </p>
              </div>
              <Shield size={18} className="insight-sparkle" />
            </div>

            <div className="form-two-col">
              <label>
                <span>Media Retention Period</span>
                <select
                  value={settings.retentionDays}
                  onChange={(e) => {
                    updateSettings({ retentionDays: Number(e.target.value) });
                    flashSaved("Retention period updated");
                  }}
                >
                  <option value={30}>30 Days</option>
                  <option value={90}>90 Days (Recommended)</option>
                  <option value={180}>180 Days</option>
                  <option value={365}>365 Days</option>
                </select>
              </label>

              <div className="retention-toggle-box">
                <label className="consent-checkbox-row">
                  <input
                    type="checkbox"
                    checked={settings.autoDeleteExpired}
                    onChange={(e) => {
                      updateSettings({ autoDeleteExpired: e.target.checked });
                      flashSaved("Auto-deletion policy saved");
                    }}
                  />
                  <span>
                    Automatically purge expired audio/video recordings after{" "}
                    {settings.retentionDays} days
                  </span>
                </label>

                <button
                  type="button"
                  className="secondary-button mt-8"
                  onClick={async () => {
                    try {
                      const auth = await apiClient.demoLogin(currentUser.email);
                      apiClient.setToken(auth.token);
                      const res = await apiClient.purgeExpiredRecordings();
                      flashSaved(
                        `Retention cleanup ran (${res.purgedCount} expired recording(s) removed).`
                      );
                    } catch {
                      flashSaved("Backend offline — retention policy saved locally.");
                    }
                  }}
                >
                  Run Expired Media Purge Now
                </button>
              </div>
            </div>
          </div>

          <div className="content-card">
            <div className="card-heading">
              <div>
                <h3>Security Audit Logs ({auditLogs.length})</h3>
                <p>Immutable trail of key workspace, summary, and export events</p>
              </div>
            </div>

            <div className="table-responsive">
              <table className="saas-table">
                <thead>
                  <tr>
                    <th>Timestamp</th>
                    <th>Actor</th>
                    <th>Action</th>
                    <th>Target</th>
                    <th>Detail</th>
                  </tr>
                </thead>
                <tbody>
                  {auditLogs.map((log) => (
                    <tr key={log.id}>
                      <td>{formatMeetingDate(log.timestamp)}</td>
                      <td>
                        <strong>{log.actor}</strong> ({log.role})
                      </td>
                      <td>
                        <StatusBadge label={log.action} variant="blue" />
                      </td>
                      <td>{log.target}</td>
                      <td>{log.detail}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* Plans & Pricing */}
      {activeTab === "pricing" && (
        <div className="settings-stack">
          <div className="content-card pricing-calculator">
            <div>
              <div className="demo-banner-inline">
                <CreditCard size={13} />
                <span>PROPOSED CONFIGURABLE PLANS</span>
              </div>
              <h3>Pro Plan Estimator (₹199/user/month)</h3>
              <p>
                Configure seat allocation for your organization. Payment gateway
                checkout is intentionally left decoupled until a verified billing
                provider is connected.
              </p>
            </div>

            <div className="seat-estimator-controls">
              <label>
                <span>Seats: {proSeats} users</span>
                <input
                  type="range"
                  min={5}
                  max={250}
                  step={5}
                  value={proSeats}
                  onChange={(e) => setProSeats(Number(e.target.value))}
                />
              </label>
              <div className="estimated-total">
                <span>Estimated Monthly Total</span>
                <strong>₹{(proSeats * 199).toLocaleString("en-IN")}/mo</strong>
              </div>
            </div>
          </div>

          <div className="pricing-grid">
            {PRICING_PLANS.map((plan) => (
              <div
                key={plan.id}
                className={`content-card pricing-card ${
                  plan.highlighted ? "highlighted" : ""
                }`}
              >
                <div className="pricing-head">
                  <h3>{plan.name}</h3>
                  {plan.highlighted && (
                    <StatusBadge label="Recommended" variant="blue" />
                  )}
                </div>

                <div className="pricing-price">
                  <strong>{plan.priceLabel}</strong>
                  <span>{plan.cadence}</span>
                </div>

                <p className="pricing-desc">{plan.description}</p>

                <ul className="pricing-features">
                  {plan.features.map((feat, i) => (
                    <li key={i}>
                      <Check size={14} /> {feat}
                    </li>
                  ))}
                </ul>

                <button
                  type="button"
                  className={
                    plan.highlighted
                      ? "primary-button full-width"
                      : "secondary-button full-width"
                  }
                  onClick={() =>
                    flashSaved(
                      `${plan.name} selected as proposed workspace plan (billing gateway pending).`
                    )
                  }
                >
                  {plan.cta}
                </button>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
