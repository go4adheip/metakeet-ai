import { useEffect, useState } from "react";
import { Mail, Plus, Save, Send, ShieldAlert, X } from "lucide-react";
import { platformApi } from "../services/api";
import { usePlatform } from "../context/platformStore";
import { EmptyState, StatusBadge } from "../components/ui/Common";

export function EmailCenterPage() {
  const { user } = usePlatform();
  const [drafts, setDrafts] = useState([]);
  const [selectedId, setSelectedId] = useState("");
  const [recipientInput, setRecipientInput] = useState("");
  const [feedback, setFeedback] = useState("");
  const [error, setError] = useState("");
  const [confirmProvider, setConfirmProvider] = useState(null);

  const loadDrafts = () => {
    platformApi
      .listEmailDrafts()
      .then((res) => {
        const list = res.drafts || [];
        setDrafts(list);
        if (list[0]) setSelectedId(list[0].id);
      })
      .catch((err) => setError(err.message));
  };

  useEffect(() => {
    loadDrafts();
  }, []);

  const active = drafts.find((d) => d.id === selectedId) || null;

  const updateLocal = (patch) => {
    setDrafts((prev) =>
      prev.map((d) => (d.id === active.id ? { ...d, ...patch } : d))
    );
  };

  const createBlankDraft = async () => {
    setError("");
    try {
      const res = await platformApi.createEmailDraft({
        subject: "Meeting Follow-up",
        body: `Dear Team,\n\nPlease find the meeting summary below.\n\nRegards,\n${user?.name || "Team"}`,
        recipients: [],
      });
      setDrafts((prev) => [res.draft, ...prev]);
      setSelectedId(res.draft.id);
    } catch (err) {
      setError(err.message);
    }
  };

  const saveActive = async () => {
    if (!active) return;
    setError("");
    try {
      const res = await platformApi.updateEmailDraft(active.id, {
        subject: active.subject,
        body: active.body,
        recipients: active.recipients || [],
      });
      updateLocal(res.draft);
      setFeedback("Email draft saved to PostgreSQL.");
    } catch (err) {
      setError(err.message);
    }
  };

  const addRecipient = (e) => {
    e.preventDefault();
    if (!active || !recipientInput.trim()) return;
    const next = [...new Set([...(active.recipients || []), recipientInput.trim()])];
    updateLocal({ recipients: next });
    setRecipientInput("");
  };

  const removeRecipient = (email) => {
    if (!active) return;
    updateLocal({
      recipients: (active.recipients || []).filter((r) => r !== email),
    });
  };

  const executeSend = async () => {
    if (!active || !confirmProvider) return;
    setError("");
    setFeedback("");
    try {
      await platformApi.updateEmailDraft(active.id, {
        subject: active.subject,
        body: active.body,
        recipients: active.recipients || [],
      });
      const res = await platformApi.sendEmailDraft(active.id, {
        provider: confirmProvider,
        explicitApproval: true,
      });
      updateLocal(res.draft);
      setFeedback(`Email delivered via ${confirmProvider}.`);
      setConfirmProvider(null);
    } catch (err) {
      setError(err.message);
      setConfirmProvider(null);
    }
  };

  return (
    <div>
      <div className="page-heading">
        <div>
          <p className="eyebrow">EXPLICIT APPROVAL REQUIRED</p>
          <h1>Email Center</h1>
          <p>
            Manage PostgreSQL email drafts and dispatch via authenticated
            Microsoft Outlook or Gmail OAuth.
          </p>
        </div>

        <button type="button" className="primary-button" onClick={createBlankDraft}>
          <Plus size={14} /> New Draft
        </button>
      </div>

      <div className="info-banner mb-20">
        <ShieldAlert size={16} />
        <span>
          Emails are never sent automatically. Sending requires explicit user
          approval and a connected OAuth provider in Integrations.
        </span>
      </div>

      {error && <div className="error-banner">{error}</div>}
      {feedback && <div className="success-banner">{feedback}</div>}

      {drafts.length === 0 ? (
        <div className="content-card">
          <EmptyState
            icon={Mail}
            title="No email drafts yet"
            description="Create a draft here or compose one in AI Writer."
          />
        </div>
      ) : (
        <div className="split-workspace">
          <div className="content-card selector-rail">
            <h3>Drafts ({drafts.length})</h3>
            <div className="selector-list">
              {drafts.map((d) => (
                <button
                  key={d.id}
                  type="button"
                  className={`selector-item ${active?.id === d.id ? "active" : ""}`}
                  onClick={() => setSelectedId(d.id)}
                >
                  <strong>{d.subject}</strong>
                  <span>{d.status}</span>
                </button>
              ))}
            </div>
          </div>

          {active && (
            <div className="content-card form-stack">
              <div className="card-heading">
                <StatusBadge label={active.status} variant="warning" />
                <button type="button" className="secondary-button" onClick={saveActive}>
                  <Save size={14} /> Save Draft
                </button>
              </div>

              <form className="custom-recipient-row" onSubmit={addRecipient}>
                <input
                  type="email"
                  value={recipientInput}
                  onChange={(e) => setRecipientInput(e.target.value)}
                  placeholder="Add recipient email..."
                />
                <button type="submit" className="secondary-button">
                  Add
                </button>
              </form>

              <div className="recipient-chips">
                {(active.recipients || []).map((r) => (
                  <span className="recipient-chip selected" key={r}>
                    {r}
                    <button
                      type="button"
                      className="recipient-chip-remove"
                      onClick={() => removeRecipient(r)}
                      aria-label={`Remove ${r}`}
                      title={`Remove ${r}`}
                    >
                      <X size={12} />
                    </button>
                  </span>
                ))}
              </div>

              <label>
                <span>Subject</span>
                <input
                  type="text"
                  value={active.subject}
                  onChange={(e) => updateLocal({ subject: e.target.value })}
                />
              </label>

              <label>
                <span>Body</span>
                <textarea
                  rows={10}
                  value={active.body}
                  onChange={(e) => updateLocal({ body: e.target.value })}
                />
              </label>

              <div className="header-actions">
                <button
                  type="button"
                  className="primary-button"
                  onClick={() => setConfirmProvider("Outlook")}
                >
                  <Send size={14} /> Send via Outlook
                </button>
                <button
                  type="button"
                  className="secondary-button"
                  onClick={() => setConfirmProvider("Gmail")}
                >
                  <Send size={14} /> Send via Gmail
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {confirmProvider && active && (
        <div className="modal-backdrop" onClick={() => setConfirmProvider(null)}>
          <div className="summary-modal small-modal" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h2>Confirm Send via {confirmProvider}</h2>
            </div>
            <div className="modal-body">
              <p>
                Approve sending <strong>{active.subject}</strong> to{" "}
                {(active.recipients || []).join(", ") || "0 recipients"}?
              </p>
              {(active.recipients || []).length === 0 && (
                <div className="error-banner mt-16" style={{ marginBottom: 0 }}>
                  Add at least one recipient before sending this email.
                </div>
              )}
            </div>
            <div className="modal-footer">
              <button
                type="button"
                className="secondary-button"
                onClick={() => setConfirmProvider(null)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="primary-button"
                disabled={(active.recipients || []).length === 0}
                onClick={executeSend}
              >
                Approve & Send
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
