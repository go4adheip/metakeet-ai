import { useEffect, useState } from "react";
import { CheckCircle2, Save, Shield, Trash2 } from "lucide-react";
import { platformApi } from "../services/api";
import { usePlatform } from "../context/platformStore";
import { EmptyState, StatusBadge } from "../components/ui/Common";

export function SettingsPage() {
  const { company, setCompany, user } = usePlatform();
  const [retentionDays, setRetentionDays] = useState(company?.retentionDays || 90);
  const [settings, setSettings] = useState(company?.settings || {});
  const [auditLogs, setAuditLogs] = useState([]);
  const [feedback, setFeedback] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    platformApi
      .getAuditLogs()
      .then((res) => setAuditLogs(res.auditLogs || []))
      .catch(() => {});
  }, []);

  const saveSettings = async (e) => {
    e.preventDefault();
    setError("");
    try {
      const res = await platformApi.updateCompany({
        retentionDays: Number(retentionDays),
        settings,
      });
      setCompany(res.company);
      setFeedback("Settings & retention policy saved.");
    } catch (err) {
      setError(err.message);
    }
  };

  const purgeExpired = async () => {
    setError("");
    try {
      const res = await platformApi.purgeExpiredRecordings();
      setFeedback(`Purged ${res.purgedCount} expired recording(s).`);
    } catch (err) {
      setError(err.message);
    }
  };

  return (
    <div>
      <div className="page-heading">
        <div>
          <p className="eyebrow">PREFERENCES, PRIVACY & AUDIT LOGS</p>
          <h1>Settings</h1>
          <p>
            Configure audio/video capture preferences, recording retention
            policies, and workspace audit logs.
          </p>
        </div>
      </div>

      {error && <div className="error-banner">{error}</div>}
      {feedback && <div className="success-banner">{feedback}</div>}

      <div className="settings-stack">
        <div className="content-card">
          <div className="card-heading">
            <div>
              <h3>About This Demonstration Project</h3>
              <p>
                METAKEET AI is a standalone personal demonstration project built with
                React, Express, PostgreSQL, Faster-Whisper STT, Gemini API, and
                optional Microsoft Graph integrations.
              </p>
            </div>
            <StatusBadge label="Personal Demo" variant="blue" />
          </div>
          <p style={{ fontSize: 13, opacity: 0.85, margin: 0 }}>
            Disclaimer: This project is independently developed for personal
            demonstration and evaluation only. It does not represent any company
            ownership, endorsement, partnership, or official product release.
          </p>
        </div>

        <div className="content-card">
          <div className="card-heading">
            <div>
              <h3>
                Subscription & Access:{" "}
                {company?.subscription?.planName || company?.planName || "Free Unlimited"}{" "}
                ({company?.subscription?.priceLabel || "₹0"})
              </h3>
              <p>
                {company?.subscription?.billingCycle ||
                  "Personal Demo Mode (Free)"}{" "}
                — Independent demonstration workspace with AI Summaries (Gemini),
                Voice-to-Text (Faster-Whisper), Meeting Memory, Action Items, and
                Microsoft 365 integration support.
              </p>
            </div>
            <StatusBadge label="Free · Unlimited Access" variant="success" />
          </div>
          <div className="header-actions">
            <StatusBadge
              label={`Seats: ${company?.subscription?.seatLimitLabel || "Unlimited"}`}
              variant="blue"
            />
            <StatusBadge
              label="All 12 Platform Modules Unlocked"
              variant="success"
            />
            <StatusBadge
              label="Standalone Personal Demo"
              variant="neutral"
            />
          </div>
          {company?.subscription?.features?.length > 0 && (
            <div className="dept-chips mt-16">
              {company.subscription.features.map((feat) => (
                <div className="dept-chip" key={feat.key}>
                  <strong>
                    <CheckCircle2 size={13} /> {feat.label}
                  </strong>
                  <span>{feat.limit}</span>
                </div>
              ))}
            </div>
          )}
        </div>

        <form className="content-card form-stack" onSubmit={saveSettings}>
          <div className="card-heading">
            <div>
              <h3>Capture, Privacy & Retention Settings</h3>
              <p>Signed in as {user?.name} ({user?.role})</p>
            </div>
            <Shield size={18} />
          </div>

          <div className="form-two-col">
            <label>
              <span>Capture Mode Preference</span>
              <select
                value={settings.audioVideoMode || "audio_video"}
                onChange={(e) =>
                  setSettings({ ...settings, audioVideoMode: e.target.value })
                }
              >
                <option value="audio_only">Audio Only</option>
                <option value="audio_video">Audio & Video + Screen Share</option>
              </select>
            </label>

            <label>
              <span>Media Retention Period (Days)</span>
              <input
                type="number"
                min={7}
                max={3650}
                value={retentionDays}
                onChange={(e) => setRetentionDays(e.target.value)}
              />
            </label>

            <label>
              <span>Max Stored Audio Recordings (FIFO)</span>
              <input
                type="number"
                min={1}
                max={1000}
                value={settings.maxStoredRecordings ?? 4}
                onChange={(e) =>
                  setSettings({
                    ...settings,
                    maxStoredRecordings: Math.max(1, Number(e.target.value) || 4),
                  })
                }
              />
            </label>
          </div>

          <label className="consent-checkbox-row">
            <input
              type="checkbox"
              checked={Boolean(settings.requireParticipantConsent)}
              onChange={(e) =>
                setSettings({
                  ...settings,
                  requireParticipantConsent: e.target.checked,
                })
              }
            />
            <span>Require explicit participant consent before recording</span>
          </label>

          <label className="consent-checkbox-row">
            <input
              type="checkbox"
              checked={Boolean(settings.screenShareAnalysis)}
              onChange={(e) =>
                setSettings({ ...settings, screenShareAnalysis: e.target.checked })
              }
            />
            <span>Enable screen-share text extraction (OCR) when available</span>
          </label>

          <div className="header-actions">
            <button type="submit" className="primary-button">
              <Save size={14} /> Save Preferences
            </button>
            <button type="button" className="secondary-button" onClick={purgeExpired}>
              <Trash2 size={14} /> Purge Expired Recordings
            </button>
          </div>
        </form>

        <div className="content-card">
          <h3>Workspace Audit Logs ({auditLogs.length})</h3>
          {auditLogs.length === 0 ? (
            <EmptyState
              icon={Shield}
              title="No audit events yet"
              description="Workspace actions are logged automatically."
            />
          ) : (
            <div className="table-responsive">
              <table className="saas-table">
                <thead>
                  <tr>
                    <th>Time</th>
                    <th>Actor</th>
                    <th>Action</th>
                    <th>Target</th>
                    <th>Detail</th>
                  </tr>
                </thead>
                <tbody>
                  {auditLogs.map((log) => (
                    <tr key={log.id}>
                      <td>{new Date(log.timestamp).toLocaleString()}</td>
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
          )}
        </div>
      </div>
    </div>
  );
}
