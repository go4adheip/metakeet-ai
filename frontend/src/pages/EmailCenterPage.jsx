import { useMemo, useState } from "react";
import {
  AlertCircle,
  Check,
  Copy,
  Mail,
  Plus,
  RefreshCw,
  Save,
  Send,
  ShieldAlert,
  Sparkles,
  X,
} from "lucide-react";
import { useApp } from "../context/appContextStore";
import { apiClient } from "../services/api";
import { EmptyState, StatusBadge } from "../components/ui/Common";
import { AIWritingAssistant } from "../modules/aiWriting/AIWritingAssistant";
import { formatMeetingDate } from "../utils/metrics";

export function EmailCenterPage() {
  const {
    meetings,
    users,
    emailDrafts,
    selectedEmailId,
    setSelectedEmailId,
    generateEmailForMeeting,
    updateEmailDraft,
    integrations,
    navigateTo,
    addAuditLog,
  } = useApp();

  const completedMeetings = useMemo(
    () => meetings.filter((m) => m.status !== "Scheduled"),
    [meetings]
  );

  const activeDraft =
    emailDrafts.find((d) => d.id === selectedEmailId) || emailDrafts[0] || null;

  const [selectedMeetingForNew, setSelectedMeetingForNew] = useState(
    completedMeetings[0]?.id || ""
  );
  const [customRecipient, setCustomRecipient] = useState("");
  const [copied, setCopied] = useState(false);
  const [savedNotice, setSavedNotice] = useState(false);
  const [confirmSendProvider, setConfirmSendProvider] = useState(null); // null | "Gmail" | "Outlook"
  const [sendFeedback, setSendFeedback] = useState("");

  const gmailConnected =
    integrations.find((i) => i.id === "int_gmail")?.status === "Connected";
  const outlookConnected =
    integrations.find((i) => i.id === "int_outlook")?.status === "Connected";

  const toggleRecipient = (email) => {
    if (!activeDraft) return;
    const exists = activeDraft.recipients.includes(email);
    const next = exists
      ? activeDraft.recipients.filter((r) => r !== email)
      : [...activeDraft.recipients, email];
    updateEmailDraft(activeDraft.id, { recipients: next });
  };

  const addCustomRecipient = (e) => {
    e.preventDefault();
    if (!activeDraft || !customRecipient.trim()) return;
    if (!activeDraft.recipients.includes(customRecipient.trim())) {
      updateEmailDraft(activeDraft.id, {
        recipients: [...activeDraft.recipients, customRecipient.trim()],
      });
    }
    setCustomRecipient("");
  };

  const handleCopy = async () => {
    if (!activeDraft) return;
    const payload = `Subject: ${activeDraft.subject}\nTo: ${activeDraft.recipients.join(
      ", "
    )}\n\n${activeDraft.body}`;
    try {
      await navigator.clipboard.writeText(payload);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  };

  const handleSaveDraft = () => {
    if (!activeDraft) return;
    updateEmailDraft(activeDraft.id, {
      status: "Saved Draft (Approval Required)",
    });
    addAuditLog("EMAIL_DRAFT_SAVED", activeDraft.subject, "Saved draft edits");
    setSavedNotice(true);
    setTimeout(() => setSavedNotice(false), 2000);
  };

  const attemptSend = (provider) => {
    setSendFeedback("");
    setConfirmSendProvider(provider);
  };

  const confirmAndVerifySend = async () => {
    try {
      const auth = await apiClient.demoLogin("aarav.sharma@vervecloud.in");
      apiClient.setToken(auth.token);
      const res = await apiClient.sendEmailDraft(activeDraft.id, {
        provider: confirmSendProvider,
        explicitApproval: true,
      });
      if (res.delivered) {
        updateEmailDraft(activeDraft.id, {
          status: `Sent via ${confirmSendProvider}`,
          provider: confirmSendProvider,
        });
        setConfirmSendProvider(null);
      }
    } catch (err) {
      const isAuthed =
        confirmSendProvider === "Gmail" ? gmailConnected : outlookConnected;
      if (!isAuthed) {
        setSendFeedback(
          err?.message ||
            `${confirmSendProvider} OAuth is not connected yet. Connect ${confirmSendProvider} under Integrations before sending external emails.`
        );
      }
    }
  };

  return (
    <div className="email-center-page">
      <div className="page-heading">
        <div>
          <p className="eyebrow">FOLLOW-UP OUTREACH & APPROVAL</p>
          <h1>Email Center</h1>
          <p>
            Review, edit, and approve structured follow-up emails. Emails are
            never sent automatically without explicit approval and OAuth.
          </p>
        </div>

        <div className="header-actions">
          <select
            className="header-select"
            value={selectedMeetingForNew}
            onChange={(e) => setSelectedMeetingForNew(e.target.value)}
            aria-label="Select meeting to generate email"
          >
            {completedMeetings.map((m) => (
              <option key={m.id} value={m.id}>
                {m.title}
              </option>
            ))}
          </select>

          <button
            type="button"
            className="primary-button"
            disabled={!selectedMeetingForNew}
            onClick={() => generateEmailForMeeting(selectedMeetingForNew, false)}
          >
            <Sparkles size={15} />
            Generate Email
          </button>
        </div>
      </div>

      <div className="recording-notice mb-20">
        <ShieldAlert size={16} />
        <span>
          <strong>Human Approval Policy:</strong> METAKEET AI never sends emails
          automatically. Sending requires an authenticated Gmail or Outlook
          integration and explicit confirmation.
        </span>
      </div>

      {activeDraft && (
        <AIWritingAssistant
          meeting={
            completedMeetings.find((m) => m.id === activeDraft.meetingId) ||
            completedMeetings[0]
          }
          onApplyDraft={({ subject, body }) =>
            updateEmailDraft(activeDraft.id, { subject, body })
          }
        />
      )}

      {!activeDraft ? (
        <div className="content-card">
          <EmptyState
            icon={Mail}
            title="No email drafts yet"
            description="Select a meeting above and click Generate Email."
          />
        </div>
      ) : (
        <div className="split-workspace">
          {/* Email History / Drafts Rail */}
          <div className="content-card selector-rail">
            <h3>Drafts & History ({emailDrafts.length})</h3>
            <div className="selector-list">
              {emailDrafts.map((draft) => (
                <button
                  key={draft.id}
                  type="button"
                  className={`selector-item ${
                    activeDraft.id === draft.id ? "active" : ""
                  }`}
                  onClick={() => {
                    setSelectedEmailId(draft.id);
                    setSendFeedback("");
                  }}
                >
                  <strong>{draft.meetingTitle}</strong>
                  <span>{draft.status}</span>
                  <small>{formatMeetingDate(draft.updatedAt)}</small>
                </button>
              ))}
            </div>
          </div>

          {/* Email Composer */}
          <div className="content-card report-canvas">
            <div className="report-header">
              <div>
                <StatusBadge label={activeDraft.status} variant="warning" />
                <h2 className="mt-8">{activeDraft.meetingTitle}</h2>
              </div>

              <div className="header-actions">
                <button
                  type="button"
                  className="secondary-button"
                  onClick={() =>
                    generateEmailForMeeting(activeDraft.meetingId, false)
                  }
                >
                  <RefreshCw size={14} />
                  Regenerate
                </button>
                <button
                  type="button"
                  className="secondary-button"
                  onClick={handleCopy}
                >
                  {copied ? <Check size={14} /> : <Copy size={14} />}
                  {copied ? "Copied" : "Copy Email"}
                </button>
                <button
                  type="button"
                  className="secondary-button"
                  onClick={handleSaveDraft}
                >
                  {savedNotice ? <Check size={14} /> : <Save size={14} />}
                  {savedNotice ? "Saved" : "Save Draft"}
                </button>
              </div>
            </div>

            {/* Recipients */}
            <div className="recipients-section">
              <label className="field-label">Recipients ({activeDraft.recipients.length})</label>
              <div className="recipient-chips">
                {users.map((u) => {
                  const active = activeDraft.recipients.includes(u.email);
                  return (
                    <button
                      key={u.id}
                      type="button"
                      className={`recipient-chip ${active ? "selected" : ""}`}
                      onClick={() => toggleRecipient(u.email)}
                    >
                      {u.name} ({u.email})
                    </button>
                  );
                })}
              </div>

              <form className="custom-recipient-row" onSubmit={addCustomRecipient}>
                <input
                  type="email"
                  value={customRecipient}
                  onChange={(e) => setCustomRecipient(e.target.value)}
                  placeholder="Add external recipient email..."
                />
                <button type="submit" className="secondary-button">
                  <Plus size={14} /> Add
                </button>
              </form>
            </div>

            {/* Subject & Body */}
            <div className="form-stack mt-16">
              <label>
                <span>Subject</span>
                <input
                  type="text"
                  value={activeDraft.subject}
                  onChange={(e) =>
                    updateEmailDraft(activeDraft.id, { subject: e.target.value })
                  }
                />
              </label>

              <label>
                <span>Email Body</span>
                <textarea
                  rows={16}
                  className="email-body-textarea"
                  value={activeDraft.body}
                  onChange={(e) =>
                    updateEmailDraft(activeDraft.id, { body: e.target.value })
                  }
                />
              </label>
            </div>

            <div className="email-send-bar">
              <button
                type="button"
                className="primary-button"
                onClick={() => attemptSend("Outlook")}
              >
                <Send size={15} />
                Send through Outlook
              </button>
              <button
                type="button"
                className="secondary-button"
                onClick={() => attemptSend("Gmail")}
              >
                <Send size={15} />
                Send through Gmail
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Explicit Approval & OAuth Verification Modal */}
      {confirmSendProvider && activeDraft && (
        <div
          className="modal-backdrop"
          onClick={() => setConfirmSendProvider(null)}
        >
          <div
            className="summary-modal small-modal"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="modal-header">
              <div>
                <h2>Confirm Send via {confirmSendProvider}</h2>
                <p>Explicit approval required before sending external email.</p>
              </div>
              <button
                type="button"
                className="modal-close-btn"
                onClick={() => setConfirmSendProvider(null)}
              >
                <X size={17} />
              </button>
            </div>

            <div className="modal-body form-stack">
              <div className="modal-section">
                <h4>Recipients</h4>
                <p>{activeDraft.recipients.join(", ") || "None selected"}</p>
              </div>
              <div className="modal-section">
                <h4>Subject</h4>
                <p>{activeDraft.subject}</p>
              </div>

              {sendFeedback && (
                <div className="recording-error">
                  <AlertCircle size={16} />
                  <span>{sendFeedback}</span>
                </div>
              )}
            </div>

            <div className="modal-footer">
              <button
                type="button"
                className="secondary-button"
                onClick={() => {
                  setConfirmSendProvider(null);
                  navigateTo("Integrations");
                }}
              >
                Configure {confirmSendProvider} OAuth
              </button>
              <button
                type="button"
                className="primary-button"
                onClick={confirmAndVerifySend}
              >
                Approve & Verify Connection
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
