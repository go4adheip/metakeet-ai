import { useState } from "react";
import {
  AlertCircle,
  Blocks,
  Calendar,
  ExternalLink,
  Mail,
  Settings2,
  ShieldCheck,
  Video,
  X,
} from "lucide-react";
import { useApp } from "../context/appContextStore";
import { apiClient } from "../services/api";
import { StatusBadge } from "../components/ui/Common";

export function IntegrationsPage() {
  const { integrations, saveIntegrationConfig, currentUser } = useApp();
  const [configuring, setConfiguring] = useState(null);
  const [clientId, setClientId] = useState("");
  const [tenantId, setTenantId] = useState("");
  const [redirectUri, setRedirectUri] = useState("http://localhost:5000/api/integrations/microsoft/callback");
  const [oauthFeedback, setOauthFeedback] = useState(null);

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
    setOauthFeedback(null);
    setClientId(item.config?.clientId || "");
    setTenantId(item.config?.tenantId || "");
    const defaultRedirect =
      item.id === "int_gmail" || item.id === "int_gcal"
        ? "http://localhost:5000/api/integrations/google/callback"
        : "http://localhost:5000/api/integrations/microsoft/callback";
    setRedirectUri(item.config?.redirectUri || defaultRedirect);
  };

  const handleSave = async (e) => {
    e.preventDefault();
    if (!configuring) return;
    const configPayload = {
      clientId: clientId.trim(),
      tenantId: tenantId.trim(),
      redirectUri: redirectUri.trim(),
    };
    saveIntegrationConfig(configuring.id, configPayload);
    try {
      const auth = await apiClient.demoLogin(currentUser.email);
      apiClient.setToken(auth.token);
      await apiClient.saveIntegrationConfig(configuring.id, configPayload);
    } catch {
      // Kept in local workspace state when backend is offline
    }
    setConfiguring(null);
  };

  const checkOAuthConnect = async (item) => {
    try {
      const auth = await apiClient.demoLogin(currentUser.email);
      apiClient.setToken(auth.token);
      const readiness = await apiClient.getOAuthAuthorizeUrl(item.id);
      setOauthFeedback({ itemName: item.name, ...readiness });
    } catch {
      setOauthFeedback({
        itemName: item.name,
        configured: false,
        missingEnvVars: [
          "Backend API offline — start backend and configure server OAuth env vars",
        ],
      });
    }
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
          tokens are never stored in browser state. Server-side OAuth routes
          handle AES-256-GCM encrypted token storage.
        </span>
      </div>

      {oauthFeedback && (
        <div className="vtt-module-card mb-20">
          <div className="vtt-module-header">
            <div>
              <h3>OAuth Connection Check: {oauthFeedback.itemName}</h3>
              <p>
                {oauthFeedback.configured
                  ? "Server OAuth credentials are configured and ready for consent redirect."
                  : `Missing server credentials in backend/.env: ${(
                      oauthFeedback.missingEnvVars || []
                    ).join(", ")}`}
              </p>
            </div>
            {oauthFeedback.configured && oauthFeedback.authorizeUrl ? (
              <a
                href={oauthFeedback.authorizeUrl}
                target="_blank"
                rel="noreferrer"
                className="primary-button"
              >
                <ExternalLink size={14} /> Launch OAuth Consent
              </a>
            ) : (
              <StatusBadge label="Credentials Required" variant="warning" />
            )}
          </div>
        </div>
      )}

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

              <div className="integration-footer header-actions">
                <button
                  type="button"
                  className="secondary-button full-width"
                  onClick={() => openConfig(item)}
                >
                  <Settings2 size={15} />
                  Configure
                </button>
                <button
                  type="button"
                  className="primary-button full-width"
                  onClick={() => checkOAuthConnect(item)}
                >
                  <AlertCircle size={15} />
                  Connect OAuth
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
