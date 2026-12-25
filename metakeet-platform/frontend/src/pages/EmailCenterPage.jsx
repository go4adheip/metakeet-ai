import { useEffect, useState } from "react";
import {
  ChevronDown,
  ChevronRight,
  Mail,
  Paperclip,
  Plus,
  Save,
  Send,
  ShieldAlert,
  X,
} from "lucide-react";
import { platformApi } from "../services/api";
import { usePlatform } from "../context/platformStore";
import { EmptyState, StatusBadge } from "../components/ui/Common";

function splitQuotedHistory(body = "") {
  const text = String(body || "");
  const markers = [
    /\n-{3,}\s*Original Message\s*-{3,}/i,
    /\nOn .+ wrote:\s*\n/i,
    /\nFrom:\s.+\nSent:\s/i,
  ];
  for (const re of markers) {
    const match = text.match(re);
    if (match && match.index !== undefined) {
      return {
        main: text.slice(0, match.index).trimEnd(),
        quoted: text.slice(match.index).trim(),
      };
    }
  }
  return { main: text, quoted: "" };
}

function buildOutlookSignature({ name, title, companyName, email }) {
  return [
    "Regards,",
    name || "Employee",
    title || null,
    companyName || null,
    email || null,
  ]
    .filter(Boolean)
    .join("\n");
}

export function EmailCenterPage() {
  const { user, company } = usePlatform();
  const [drafts, setDrafts] = useState([]);
  const [selectedId, setSelectedId] = useState("");
  const [recipientInput, setRecipientInput] = useState("");
  const [outlookAccount, setOutlookAccount] = useState(null);
  const [showQuoted, setShowQuoted] = useState(false);
  const [feedback, setFeedback] = useState("");
  const [error, setError] = useState("");
  const [confirmSend, setConfirmSend] = useState(false);

  const loadData = () => {
    Promise.all([
      platformApi.listEmailDrafts(),
      platformApi.listIntegrations().catch(() => ({ integrations: [] })),
    ])
      .then(([dRes, iRes]) => {
        const list = dRes.drafts || [];
        setDrafts(list);
        if (list[0]) setSelectedId((prev) => prev || list[0].id);
        const outlook = (iRes.integrations || []).find((i) => i.id === "int_outlook");
        if (outlook?.connected && outlook.config?.connectedAccountEmail) {
          setOutlookAccount(outlook.config.connectedAccountEmail);
        } else {
          setOutlookAccount(null);
        }
      })
      .catch((err) => setError(err.message));
  };

  useEffect(() => {
    loadData();
  }, []);

  const active = drafts.find((d) => d.id === selectedId) || null;
  const fromEmail = outlookAccount || user?.email || "";
  const fromLabel = user?.name
    ? fromEmail
      ? `${user.name} <${fromEmail}>`
      : user.name
    : fromEmail || "Authenticated Outlook Account";

  const isSent = Boolean(
    active?.sentAt ||
      active?.automationStatus === "sent" ||
      String(active?.status || "").startsWith("Sent via")
  );

  const { quoted: quotedHistory } = splitQuotedHistory(active?.body || "");

  const updateLocal = (patch) => {
    if (!active || isSent) return;
    setDrafts((prev) =>
      prev.map((d) => (d.id === active.id ? { ...d, ...patch } : d))
    );
  };

  const createBlankDraft = async () => {
    setError("");
    const sig = buildOutlookSignature({
      name: user?.name,
      title: user?.title,
      companyName: company?.name,
      email: fromEmail,
    });
    try {
      const res = await platformApi.createEmailDraft({
        subject: "Meeting Follow-up",
        body: `Dear Team,\n\nPlease find the meeting summary and next steps below.\n\n${sig}`,
        recipients: [],
      });
      setDrafts((prev) => [res.draft, ...prev]);
      setSelectedId(res.draft.id);
      setShowQuoted(false);
    } catch (err) {
      setError(err.message);
    }
  };

  const saveActive = async () => {
    if (!active || isSent) return;
    setError("");
    try {
      const res = await platformApi.updateEmailDraft(active.id, {
        subject: active.subject,
        body: active.body,
        recipients: active.recipients || [],
      });
      updateLocal(res.draft);
      setFeedback("Email draft saved.");
    } catch (err) {
      setError(err.message);
    }
  };

  const addRecipient = (e) => {
    e.preventDefault();
    if (!active || isSent || !recipientInput.trim()) return;
    const next = [...new Set([...(active.recipients || []), recipientInput.trim()])];
    updateLocal({ recipients: next });
    setRecipientInput("");
  };

  const removeRecipient = (email) => {
    if (!active || isSent) return;
    updateLocal({
      recipients: (active.recipients || []).filter((r) => r !== email),
    });
  };

  const executeSend = async () => {
    if (!active) return;
    setError("");
    setFeedback("");
    try {
      await platformApi.updateEmailDraft(active.id, {
        subject: active.subject,
        body: active.body,
        recipients: active.recipients || [],
      });
      const res = await platformApi.sendEmailDraft(active.id, {
        provider: "Outlook",
        explicitApproval: true,
      });
      updateLocal(res.draft);
      setFeedback("Email delivered via Microsoft Outlook.");
      setConfirmSend(false);
    } catch (err) {
      setError(err.message);
      setConfirmSend(false);
    }
  };

  return (
    <div>
      <div className="page-heading">
        <div>
          <p className="eyebrow">OUTLOOK-STYLE EMAIL &amp; APPROVAL WORKFLOW</p>
          <h1>Email Center</h1>
          <p>
            Review, edit, and approve follow-up emails formatted for Microsoft
            Outlook with your authenticated employee signature.
          </p>
        </div>

        <button type="button" className="primary-button" onClick={createBlankDraft}>
          <Plus size={14} /> New Draft
        </button>
      </div>

      <div className="info-banner mb-20">
        <ShieldAlert size={16} />
        <span>
          Emails are never sent automatically. Every message requires explicit
          approval and a connected <strong>Microsoft Outlook</strong> account
          under Integrations.
        </span>
      </div>

      {error && <div className="error-banner">{error}</div>}
      {feedback && <div className="success-banner">{feedback}</div>}

      {drafts.length === 0 ? (
        <div className="content-card">
          <EmptyState
            icon={Mail}
            title="No email drafts yet"
            description="Create a draft here, generate one from a meeting, or compose one in AI Writer."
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
                  onClick={() => {
                    setSelectedId(d.id);
                    setShowQuoted(false);
                  }}
                >
                  <strong>{d.subject}</strong>
                  <span>
                    {d.status}
                    {d.updatedAt ? ` · ${new Date(d.updatedAt).toLocaleDateString()}` : ""}
                  </span>
                </button>
              ))}
            </div>
          </div>

          {active && (
            <div className="content-card outlook-mail-shell">
              <div className="outlook-mail-topbar">
                <div className="header-actions">
                  <StatusBadge
                    label={active.status}
                    variant={isSent ? "success" : "warning"}
                  />
                  {outlookAccount ? (
                    <StatusBadge label={`Outlook Connected`} variant="blue" />
                  ) : (
                    <StatusBadge label="Outlook Not Connected" variant="neutral" />
                  )}
                </div>
                {!isSent && (
                  <button
                    type="button"
                    className="secondary-button"
                    onClick={saveActive}
                  >
                    <Save size={14} /> Save Draft
                  </button>
                )}
              </div>

              <div className="outlook-mail-headers">
                <div className="outlook-mail-row">
                  <span className="outlook-mail-label">From</span>
                  <span className="outlook-mail-from">{fromLabel}</span>
                </div>

                <div className="outlook-mail-row">
                  <span className="outlook-mail-label">To</span>
                  <div>
                    {!isSent && (
                      <form className="custom-recipient-row mb-12" onSubmit={addRecipient}>
                        <input
                          type="email"
                          value={recipientInput}
                          onChange={(e) => setRecipientInput(e.target.value)}
                          placeholder="Add recipient email address..."
                        />
                        <button type="submit" className="secondary-button">
                          Add
                        </button>
                      </form>
                    )}
                    <div className="recipient-chips">
                      {(active.recipients || []).length === 0 ? (
                        <span className="muted">No recipients added yet</span>
                      ) : (
                        (active.recipients || []).map((r) => (
                          <span className="recipient-chip selected" key={r}>
                            {r}
                            {!isSent && (
                              <button
                                type="button"
                                className="recipient-chip-remove"
                                onClick={() => removeRecipient(r)}
                                aria-label={`Remove ${r}`}
                                title={`Remove ${r}`}
                              >
                                <X size={12} />
                              </button>
                            )}
                          </span>
                        ))
                      )}
                    </div>
                  </div>
                </div>

                <div className="outlook-mail-row">
                  <span className="outlook-mail-label">Subject</span>
                  <input
                    type="text"
                    className="outlook-mail-subject-input"
                    disabled={isSent}
                    value={active.subject}
                    onChange={(e) => updateLocal({ subject: e.target.value })}
                    placeholder="Enter email subject..."
                  />
                </div>

                <div className="outlook-mail-row">
                  <span className="outlook-mail-label">Attachments</span>
                  <div className="header-actions">
                    {active.meetingTitle ? (
                      <span className="outlook-attachment-chip">
                        <Paperclip size={13} />
                        Meeting MOM Reference: {active.meetingTitle}
                      </span>
                    ) : (
                      <span className="muted">None attached</span>
                    )}
                  </div>
                </div>
              </div>

              <div className="outlook-mail-body-wrap">
                <textarea
                  rows={10}
                  className="outlook-mail-textarea"
                  disabled={isSent}
                  value={active.body}
                  onChange={(e) => updateLocal({ body: e.target.value })}
                  placeholder="Write your professional follow-up message..."
                />

                <div className="outlook-signature-box" aria-label="Employee email signature preview">
                  <strong>{user?.name || "Authenticated Employee"}</strong>
                  {user?.title && <div>{user.title}</div>}
                  {company?.name && <div>{company.name}</div>}
                  {fromEmail && <div>{fromEmail}</div>}
                </div>

                {quotedHistory && (
                  <div className="outlook-quoted-history">
                    <button
                      type="button"
                      className="outlook-quote-toggle"
                      onClick={() => setShowQuoted((s) => !s)}
                    >
                      {showQuoted ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                      Quoted Email History
                    </button>
                    {showQuoted && (
                      <pre className="outlook-quoted-pre">{quotedHistory}</pre>
                    )}
                  </div>
                )}
              </div>

              {!isSent && (
                <div className="outlook-mail-footer">
                  <span className="muted">
                    Explicit approval required before sending via Microsoft Outlook.
                  </span>
                  <button
                    type="button"
                    className="primary-button"
                    onClick={() => setConfirmSend(true)}
                  >
                    <Send size={14} /> Send via Outlook
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {confirmSend && active && (
        <div className="modal-backdrop" onClick={() => setConfirmSend(false)}>
          <div className="summary-modal small-modal" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h2>Confirm Send via Microsoft Outlook</h2>
            </div>
            <div className="modal-body">
              <p>
                Approve sending <strong>{active.subject}</strong> from{" "}
                <strong>{fromLabel}</strong> to{" "}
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
                onClick={() => setConfirmSend(false)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="primary-button"
                disabled={(active.recipients || []).length === 0}
                onClick={executeSend}
              >
                Approve &amp; Send
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
