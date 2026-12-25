import { useEffect, useState } from "react";
import { Blocks, CalendarDays, Download, ExternalLink, Mail, Settings2, ShieldCheck, Video, X } from "lucide-react";

const M365_PROVIDER_IDS = new Set(["int_teams", "int_outlook", "int_m365"]);

function getProviderVisual(id) {
  if (id === "int_teams") return { Icon: Video, cls: "provider-badge-teams" };
  if (id === "int_outlook") return { Icon: Mail, cls: "provider-badge-outlook" };
  if (id === "int_m365") return { Icon: ShieldCheck, cls: "provider-badge-entra" };
  if (id === "int_outlook_calendar") return { Icon: CalendarDays, cls: "provider-badge-calendar" };
  return { Icon: Blocks, cls: "" };
}
import { getBackendOrigin, platformApi } from "../services/api";
import { StatusBadge } from "../components/ui/Common";

function readInitialOAuthParams() {
  if (typeof window === "undefined") return { error: "", feedback: "", hadParams: false };
  const params = new URLSearchParams(window.location.search);
  const oauthErr = params.get("oauthError");
  const oauthOk = params.get("oauthConnected");
  const oauthEmail = params.get("email");
  if (oauthErr) {
    return { error: oauthErr, feedback: "", hadParams: true };
  }
  if (oauthOk) {
    return {
      error: "",
      feedback: oauthEmail
        ? `Connected ${oauthOk} using workspace account ${oauthEmail}.`
        : `Connected ${oauthOk} successfully.`,
      hadParams: true,
    };
  }
  return { error: "", feedback: "", hadParams: false };
}

export function IntegrationsPage() {
  const initialOAuth = readInitialOAuthParams();
  const [integrations, setIntegrations] = useState([]);
  const [aiServices, setAiServices] = useState(null);
  const [teamsStatus, setTeamsStatus] = useState(null);
  const [configuring, setConfiguring] = useState(null);
  const [form, setForm] = useState({ clientId: "", tenantId: "", redirectUri: "" });
  const [oauthCheck, setOauthCheck] = useState(null);
  const [feedback, setFeedback] = useState(initialOAuth.feedback);
  const [error, setError] = useState(initialOAuth.error);

  const loadIntegrations = () => {
    Promise.all([platformApi.listIntegrations(), platformApi.getTeamsStatus()])
      .then(([res, tRes]) => {
        setIntegrations(res.integrations || []);
        setAiServices(res.aiServices || null);
        setTeamsStatus(tRes);
      })
      .catch((err) => setError(err.message));
  };

  useEffect(() => {
    if (window.location.search) {
      const params = new URLSearchParams(window.location.search);
      if (params.has("oauthError") || params.has("oauthConnected")) {
        window.history.replaceState({}, "", window.location.pathname);
      }
    }
    loadIntegrations();
  }, []);

  const openConfig = (item) => {
    setConfiguring(item);
    const backendOrigin = getBackendOrigin();
    const defaultRedirect =
      teamsStatus?.redirectUri || `${backendOrigin}/api/integrations/microsoft/callback`;
    setForm({
      clientId: item.config?.clientId || "",
      tenantId: item.config?.tenantId || "",
      redirectUri: item.config?.redirectUri || defaultRedirect,
    });
  };

  const downloadTeamsManifest = async () => {
    setError("");
    try {
      const res = await platformApi.getTeamsManifest(window.location.origin);
      const blob = new Blob([JSON.stringify(res.manifest, null, 2)], {
        type: "application/json",
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = "manifest.json";
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      setError(err.message);
    }
  };

  const handleSave = async (e) => {
    e.preventDefault();
    if (!configuring) return;
    setError("");
    setFeedback("");
    try {
      const cleaned = {
        ...(form.clientId.trim() ? { clientId: form.clientId.trim() } : {}),
        ...(form.tenantId.trim() ? { tenantId: form.tenantId.trim() } : {}),
        ...(form.redirectUri.trim() ? { redirectUri: form.redirectUri.trim() } : {}),
      };
      await platformApi.saveIntegrationConfig(configuring.id, cleaned);
      setFeedback(`Saved ${configuring.name} configuration.`);
      setConfiguring(null);
      loadIntegrations();
    } catch (err) {
      setError(err.message);
    }
  };

  const handleAuthorize = async (item) => {
    setError("");
    try {
      const res = await platformApi.getOAuthAuthorizeUrl(item.id);
      setOauthCheck({ name: item.name, ...res });
    } catch (err) {
      setError(err.message);
    }
  };

  const handleDisconnect = async (item) => {
    setError("");
    setFeedback("");
    try {
      await platformApi.disconnectIntegration(item.id);
      setFeedback(`Disconnected ${item.name}.`);
      loadIntegrations();
    } catch (err) {
      setError(err.message);
    }
  };

  return (
    <div>
      <div className="page-heading">
        <div>
          <p className="eyebrow">MICROSOFT 365 &amp; TEAMS OAUTH</p>
          <h1>Integrations</h1>
          <p>
            Configure Microsoft 365 tenant authorization, Microsoft Teams, Outlook Mail,
            Outlook Calendar, and Entra ID. Status stays disconnected until real OAuth succeeds.
          </p>
        </div>
      </div>

      {error && <div className="error-banner">{error}</div>}
      {feedback && <div className="success-banner">{feedback}</div>}

      {teamsStatus && (
        <div className="content-card mb-20">
          <div className="card-heading">
            <div>
              <h3>Microsoft Teams (Personal & Microsoft Account Access)</h3>
              <p>
                Configure an Azure App Registration (Personal Microsoft accounts /{" "}
                <code>common</code> or <code>consumers</code>) with redirect URI{" "}
                <code>{teamsStatus.redirectUri}</code>.
              </p>
            </div>
            <StatusBadge
              label={teamsStatus.connected ? "Teams Connected" : teamsStatus.status}
              variant={teamsStatus.connected ? "success" : "warning"}
            />
          </div>

          <div className="header-actions mb-16">
            <StatusBadge
              label={
                teamsStatus.allowPersonalAccounts
                  ? "Tenant: Personal / Common (No Org Tenant Required)"
                  : `Tenant ID: ${teamsStatus.tenantConfigured ? "Set" : "Missing"}`
              }
              variant={teamsStatus.tenantConfigured ? "success" : "warning"}
            />
            <StatusBadge
              label={`Azure Client ID: ${teamsStatus.clientConfigured ? "Set" : "Missing"}`}
              variant={teamsStatus.clientConfigured ? "success" : "warning"}
            />
            <StatusBadge
              label={`Client Secret: ${
                teamsStatus.secretConfigured ? "Configured" : "Missing"
              }`}
              variant={teamsStatus.secretConfigured ? "success" : "warning"}
            />
            <StatusBadge
              label={`Synced Meetings: ${teamsStatus.syncedMeetingsCount || 0}`}
              variant="blue"
            />
            <StatusBadge
              label={
                teamsStatus.allowPersonalAccounts
                  ? "Personal Email Access Enabled"
                  : `Workspace Email Only: @${teamsStatus.workspaceDomain || "company"}`
              }
              variant={teamsStatus.allowPersonalAccounts ? "success" : "warning"}
            />
            {teamsStatus.connectedAccountEmail && (
              <StatusBadge
                label={`Connected: ${teamsStatus.connectedAccountEmail}${
                  teamsStatus.connectedAccountType === "personal"
                    ? " (Personal Outlook)"
                    : teamsStatus.connectedAccountType === "workspace"
                    ? " (M365 Work/School)"
                    : ""
                }`}
                variant="success"
              />
            )}
          </div>

          <div className="info-banner mb-16">
            <span>
              {teamsStatus.connected ? (
                teamsStatus.connectedAccountType === "personal" ? (
                  <>
                    <strong>Personal Outlook Account Connected:</strong> Calendar read
                    access is active, but Microsoft Graph Teams online-meeting and
                    transcript APIs (<code>OnlineMeetings.Read</code>,{" "}
                    <code>OnlineMeetingTranscript.Read.All</code>) are only supported on
                    Microsoft 365 work/school accounts.
                  </>
                ) : (
                  <>
                    <strong>Microsoft 365 Work/School Account Connected:</strong> Authorized
                    for Microsoft Graph calendar, Teams online meetings, and meeting
                    transcript synchronization.
                  </>
                )
              ) : teamsStatus.allowPersonalAccounts ? (
                <>
                  <strong>Personal Email Access Enabled:</strong> Personal Outlook/Hotmail
                  accounts can connect for Calendar sync only, while Microsoft 365
                  work/school accounts support full Teams Meetings &amp; Graph Transcripts
                  (when <code>AZURE_TENANT_ID</code> is configured with a work/school
                  Entra Tenant ID).
                </>
              ) : (
                <>
                  <strong>Workspace Team Email Policy:</strong> Microsoft Teams & M365
                  OAuth accepts only work/school email addresses
                  {teamsStatus.workspaceDomain
                    ? ` (@${teamsStatus.workspaceDomain})`
                    : ""}{" "}
                  belonging to the configured Microsoft Entra tenant. Personal Outlook,
                  Hotmail, and Live personal accounts are automatically rejected.
                </>
              )}
            </span>
          </div>

          {teamsStatus.oauthRequired && (
            <div className="info-banner mb-16">
              <span>
                <strong>Step Remaining — Authorize Microsoft Account:</strong> Server
                Azure credentials are already set. Click <strong>Connect OAuth</strong>{" "}
                on the <strong>Microsoft Teams (M365)</strong> card below to sign in,
                resolve the pending connection, and sync calendar meetings.
              </span>
            </div>
          )}

          {teamsStatus.missingEnvVars?.length > 0 && (
            <div className="info-banner mb-16">
              <span>
                <strong>OAuth Setup Required:</strong> Provide{" "}
                <code>{teamsStatus.missingEnvVars.join(", ")}</code>{" "}
                {teamsStatus.allowPersonalAccounts
                  ? "from an Azure App Registration (with Personal Microsoft accounts / common enabled in portal.azure.com) to authorize Microsoft OAuth."
                  : `from your company Microsoft Entra Admin Center (with ${(
                      teamsStatus.requiredPermissions || []
                    ).join(", ")} consented) to complete real Teams OAuth & calendar/transcript sync.`}
              </span>
            </div>
          )}

          <div className="header-actions">
            <button
              type="button"
              className="secondary-button"
              onClick={downloadTeamsManifest}
            >
              <Download size={14} /> Download Teams manifest.json
            </button>
            <a
              href="/?teamsSidePanel=1"
              target="_blank"
              rel="noreferrer"
              className="secondary-button"
            >
              <Video size={14} /> Open Teams Side Panel View
            </a>
          </div>
        </div>
      )}

      {aiServices && (
        <div className="content-card mb-20">
          <div className="card-heading">
            <div>
              <h3>AI Engine Status</h3>
              <p>Live readiness of speech recognition, summarization, and screen OCR services.</p>
            </div>
            <ShieldCheck size={17} />
          </div>
          <div className="header-actions">
            <StatusBadge
              label={`Speech-to-Text: ${aiServices.sttConfigured ? "Ready" : "Not Configured"}`}
              variant={aiServices.sttConfigured ? "success" : "warning"}
            />
            <StatusBadge
              label={
                aiServices.llmConfigured
                  ? `Summary AI: Ready${
                      aiServices.llmModel ? ` (${aiServices.llmModel})` : ""
                    }`
                  : "Summary AI: Not Configured"
              }
              variant={aiServices.llmConfigured ? "success" : "warning"}
            />
            <StatusBadge
              label={
                aiServices.ocrConfigured
                  ? "Screen OCR: Enabled"
                  : "Screen OCR: Optional"
              }
              variant={aiServices.ocrConfigured ? "success" : "neutral"}
            />
          </div>
        </div>
      )}

      {oauthCheck && (
        <div className="content-card mb-20">
          <div className="card-heading">
            <div>
              <h3>OAuth Check: {oauthCheck.name}</h3>
              <p>
                {oauthCheck.configured
                  ? "Credentials configured and ready for OAuth consent."
                  : `Missing backend/.env credentials: ${(
                      oauthCheck.missingEnvVars || []
                    ).join(", ")}`}
              </p>
            </div>
            {oauthCheck.configured && oauthCheck.authorizeUrl ? (
              <a
                href={oauthCheck.authorizeUrl}
                target="_blank"
                rel="noreferrer"
                className="primary-button"
              >
                <ExternalLink size={14} /> Authorize Tenant
              </a>
            ) : (
              <StatusBadge label="Credentials Required" variant="warning" />
            )}
          </div>
        </div>
      )}

      <div className="integrations-grid">
        {integrations
          .filter((item) => M365_PROVIDER_IDS.has(item.id))
          .map((item) => {
          const { Icon: ProviderIcon, cls: providerCls } = getProviderVisual(item.id);
          return (
          <div className="content-card integration-card" key={item.id}>
            <div className="integration-top">
              <div className={`feature-icon ${providerCls}`}>
                <ProviderIcon size={18} />
              </div>
              <StatusBadge
                label={item.status}
                variant={
                  item.status === "Connected"
                    ? "success"
                    : item.status === "OAuth Authorization Required" ||
                      item.status.includes("Configuration")
                    ? "warning"
                    : "neutral"
                }
              />
            </div>

            <span className="integration-cat">{item.category}</span>
            <h3>{item.name}</h3>
            {item.config?.connectedAccountEmail && (
              <p style={{ fontSize: 12.5, marginTop: 4 }}>
                Workspace account: <strong>{item.config.connectedAccountEmail}</strong>
              </p>
            )}
            {!item.connected && item.oauthRequired && (
              <p style={{ fontSize: 12.5, marginTop: 4 }}>
                Server config ready — click <strong>Connect OAuth</strong> to authorize.
              </p>
            )}
            {!item.connected && item.missingEnvVars?.length > 0 && (
              <p style={{ fontSize: 12.5, marginTop: 4 }}>
                Missing: <code>{item.missingEnvVars.join(", ")}</code>
              </p>
            )}

            <div className="integration-footer header-actions mt-16">
              <button
                type="button"
                className="secondary-button"
                onClick={() => openConfig(item)}
              >
                <Settings2 size={14} /> Configure
              </button>
              {item.status === "Connected" ? (
                <button
                  type="button"
                  className="danger-button"
                  onClick={() => handleDisconnect(item)}
                >
                  Disconnect
                </button>
              ) : (
                <button
                  type="button"
                  className="primary-button"
                  onClick={() => handleAuthorize(item)}
                >
                  Connect OAuth
                </button>
              )}
            </div>
          </div>
          );
        })}
        {teamsStatus && (
          <div className="content-card integration-card" key="int_outlook_calendar">
            <div className="integration-top">
              <div className="feature-icon provider-badge-calendar">
                <CalendarDays size={18} />
              </div>
              <StatusBadge
                label={teamsStatus.connected ? "Synced via Graph" : teamsStatus.status}
                variant={teamsStatus.connected ? "success" : "warning"}
              />
            </div>
            <span className="integration-cat">Calendar Sync</span>
            <h3>Microsoft Outlook Calendar</h3>
            <p style={{ fontSize: 12.5, marginTop: 4 }}>
              {teamsStatus.connected
                ? `Active via Microsoft Graph (Calendars.Read) — ${
                    teamsStatus.syncedMeetingsCount || 0
                  } synced meeting(s).`
                : "Uses your Microsoft Teams (M365) OAuth connection with Calendars.Read scope."}
            </p>
            <div className="integration-footer header-actions mt-16">
              <button
                type="button"
                className="secondary-button"
                onClick={() => {
                  const teamsCard = integrations.find((i) => i.id === "int_teams");
                  if (teamsCard) openConfig(teamsCard);
                }}
              >
                <Settings2 size={14} /> Manage M365 App
              </button>
            </div>
          </div>
        )}
      </div>

      {configuring && (
        <div className="modal-backdrop" onClick={() => setConfiguring(null)}>
          <form
            className="summary-modal small-modal"
            onClick={(e) => e.stopPropagation()}
            onSubmit={handleSave}
          >
            <div className="modal-header">
              <h2>Configure {configuring.name}</h2>
              <button
                type="button"
                className="modal-close-btn"
                onClick={() => setConfiguring(null)}
              >
                <X size={16} />
              </button>
            </div>
            <div className="modal-body form-stack">
              <label>
                <span>Client / Application ID</span>
                <input
                  type="text"
                  value={form.clientId}
                  onChange={(e) => setForm({ ...form, clientId: e.target.value })}
                />
              </label>
              <label>
                <span>Microsoft Entra Tenant ID (M365 only)</span>
                <input
                  type="text"
                  value={form.tenantId}
                  onChange={(e) => setForm({ ...form, tenantId: e.target.value })}
                />
              </label>
              <label>
                <span>Redirect URI</span>
                <input
                  type="text"
                  value={form.redirectUri}
                  onChange={(e) => setForm({ ...form, redirectUri: e.target.value })}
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
