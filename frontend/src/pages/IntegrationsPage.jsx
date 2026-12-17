import { useState } from "react";
import {
  Blocks,
  Calendar,
  Mail,
  Settings2,
  ShieldCheck,
  Video,
  X,
} from "lucide-react";
import { useApp } from "../context/appContextStore";
import { StatusBadge } from "../components/ui/Common";

export function IntegrationsPage() {
  const { integrations, saveIntegrationConfig } = useApp();
  const [configuring, setConfiguring] = useState(null);
  const [clientId, setClientId] = useState("");
  const [tenantId, setTenantId] = useState("");
  const [redirectUri, setRedirectUri] = useState("http://localhost:5000/api/auth/callback");

  const getIcon = (id) => {
    if (id === "int_teams") return Video;
    if (id === "int_gcal") return Calendar;
    if (id === "int_outlook" || id === "int_gmail") return Mail;
    return Blocks;
  };

  const getStatusVariant = (status) => {
    if (status === "Connected") return "success";
    if (status.includes("Configuration")) return "warning";
    return "neutral";
  };

  const openConfig = (item) => {
    setConfiguring(item);
    setClientId(item.config?.clientId || "");
    setTenantId(item.config?.tenantId || "");
    setRedirectUri(
      item.config?.redirectUri || "http://localhost:5000/api/auth/callback"
    );
  };

  const handleSave = (e) => {
    e.preventDefault();
    if (!configuring) return;
    saveIntegrationConfig(configuring.id, {
      clientId: clientId.trim(),
      tenantId: tenantId.trim(),
      redirectUri: redirectUri.trim(),
    });
    setConfiguring(null);
  };

  return (
    <div className="integrations-page">
      <div className="page-heading">
        <div>
          <p className="eyebrow">ECOSYSTEM & OAUTH CONNECTORS</p>
          <h1>Integrations</h1>
          <p>
            Configure Microsoft Teams, Microsoft 365, Outlook, Gmail, and Google
            Calendar. Integrations remain marked disconnected until real OAuth
            verification succeeds.
          </p>
        </div>
      </div>

      <div className="recording-notice mb-20">
        <ShieldCheck size={16} />
        <span>
          <strong>Honest Connection State:</strong> Client secrets and refresh
          tokens are never stored in browser state. Backend OAuth routes in
          Phase 3 & Phase 7 handle secure server-side token exchange.
        </span>
      </div>

      <div className="integrations-grid">
        {integrations.map((item) => {
          const Icon = getIcon(item.id);
          return (
            <div className="content-card integration-card" key={item.id}>
              <div className="integration-top">
                <div className="feature-icon">
                  <Icon size={20} />
                </div>
                <StatusBadge
                  label={item.status}
                  variant={getStatusVariant(item.status)}
                />
              </div>

              <span className="integration-cat">{item.category}</span>
              <h3>{item.name}</h3>
              <p className="integration-desc">{item.description}</p>

              <div className="integration-perms">
                <strong>Required Permissions:</strong>
                <div className="perm-tags">
                  {item.permissions.map((perm) => (
                    <code key={perm}>{perm}</code>
                  ))}
                </div>
              </div>

              <p className="integration-note">{item.adminApproval}</p>

              <div className="integration-footer">
                <button
                  type="button"
                  className="secondary-button full-width"
                  onClick={() => openConfig(item)}
                >
                  <Settings2 size={15} />
                  Configure & View Requirements
                </button>
              </div>
            </div>
          );
        })}
      </div>

      {configuring && (
        <div className="modal-backdrop" onClick={() => setConfiguring(null)}>
          <form
            className="summary-modal small-modal"
            onClick={(e) => e.stopPropagation()}
            onSubmit={handleSave}
          >
            <div className="modal-header">
              <div>
                <h2>Configure {configuring.name}</h2>
                <p>{configuring.category}</p>
              </div>
              <button
                type="button"
                className="modal-close-btn"
                onClick={() => setConfiguring(null)}
              >
                <X size={17} />
              </button>
            </div>

            <div className="modal-body form-stack">
              <div className="modal-section highlight-blue">
                <h4>Hosting & Permission Requirements</h4>
                <p>{configuring.hostingNote}</p>
                <p className="mt-8">
                  <strong>Admin Consent:</strong> {configuring.adminApproval}
                </p>
              </div>

              <label>
                <span>OAuth Client / Application ID (Non-secret)</span>
                <input
                  type="text"
                  value={clientId}
                  onChange={(e) => setClientId(e.target.value)}
                  placeholder="e.g., 00000000-0000-0000-0000-000000000000"
                />
              </label>

              {(configuring.id === "int_teams" ||
                configuring.id === "int_m365" ||
                configuring.id === "int_outlook") && (
                <label>
                  <span>Microsoft Entra Tenant ID</span>
                  <input
                    type="text"
                    value={tenantId}
                    onChange={(e) => setTenantId(e.target.value)}
                    placeholder="e.g., common or tenant-uuid"
                  />
                </label>
              )}

              <label>
                <span>Backend OAuth Callback URI</span>
                <input
                  type="text"
                  value={redirectUri}
                  onChange={(e) => setRedirectUri(e.target.value)}
                />
              </label>
            </div>

            <div className="modal-footer">
              <button
                type="button"
                className="secondary-button"
                onClick={() => setConfiguring(null)}
              >
                Cancel
              </button>
              <button type="submit" className="primary-button">
                Save Configuration
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
