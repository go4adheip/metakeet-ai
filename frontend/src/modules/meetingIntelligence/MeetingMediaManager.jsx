import { useState } from "react";
import {
  HardDrive,
  Monitor,
  ShieldCheck,
  Sparkles,
  Trash2,
  Upload,
} from "lucide-react";
import { apiClient } from "../../services/api";
import { StatusBadge } from "../../components/ui/Common";
import "../modules.css";

/**
 * Independent Phase 4 Meeting Media & Screen-Share OCR Manager.
 * Stores media files on managed backend storage (metadata in PostgreSQL)
 * and exercises screen-share OCR extraction without altering core layout.
 */
export function MeetingMediaManager({ consentConfirmed }) {
  const [recordings, setRecordings] = useState([]);
  const [statusMessage, setStatusMessage] = useState("");
  const [ocrResult, setOcrResult] = useState(null);
  const [busy, setBusy] = useState(false);

  const ensureDemoAuth = async () => {
    const auth = await apiClient.demoLogin("aarav.sharma@vervecloud.in");
    apiClient.setToken(auth.token);
  };

  const refreshRecordings = async () => {
    setBusy(true);
    try {
      await ensureDemoAuth();
      const res = await apiClient.getRecordings();
      setRecordings(res.recordings || []);
      setStatusMessage("Synced recording metadata from backend repository.");
    } catch {
      setStatusMessage(
        "Backend API offline — start backend server to store/retrieve persistent media files."
      );
    } finally {
      setBusy(false);
    }
  };

  const handleFileUpload = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!consentConfirmed) {
      setStatusMessage("Confirm participant recording consent before uploading.");
      return;
    }

    setBusy(true);
    try {
      await ensureDemoAuth();
      const res = await apiClient.uploadRecording(file, {
        recordingType: file.type.startsWith("video/")
          ? "audio_video"
          : "audio_only",
        durationSeconds: 45,
        consentGiven: true,
      });
      setRecordings((prev) => [res.recording, ...prev]);
      setStatusMessage(`Uploaded "${file.name}" to managed backend storage.`);
    } catch (err) {
      setStatusMessage(err.message || "Unable to upload recording.");
    } finally {
      setBusy(false);
      e.target.value = "";
    }
  };

  const handleDelete = async (id) => {
    setBusy(true);
    try {
      await ensureDemoAuth();
      await apiClient.deleteRecording(id);
      setRecordings((prev) => prev.filter((r) => r.id !== id));
      setStatusMessage("Recording securely deleted from storage & metadata.");
    } catch (err) {
      setStatusMessage(err.message || "Delete failed.");
    } finally {
      setBusy(false);
    }
  };

  const runScreenOcrCheck = async () => {
    if (!consentConfirmed) {
      setStatusMessage("Confirm participant consent before running screen OCR.");
      return;
    }
    setBusy(true);
    try {
      await ensureDemoAuth();
      const res = await apiClient.extractScreenFrame({
        timestampLabel: new Date().toLocaleTimeString([], {
          hour: "2-digit",
          minute: "2-digit",
        }),
        consentGiven: true,
        demoMode: true,
      });
      setOcrResult(res);
      setStatusMessage("Screen-share OCR pipeline executed.");
    } catch {
      setOcrResult({
        provider: "local-demo-fallback",
        isSimulatedFallback: true,
        extractedText:
          "Jira Sprint Tracker: 72% Completion (13/18 stories done).",
        observations: [
          "Backend offline — showing local Demo Mode screen observation.",
        ],
      });
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="vtt-module-card mt-20" aria-label="Managed Media Storage and Screen OCR">
      <div className="vtt-module-header">
        <div>
          <h3>Managed Media Storage & Screen-Share OCR (Phase 4 Module)</h3>
          <p>
            Uploads audio/video files to managed object/disk storage (metadata
            stored in PostgreSQL) and extracts screen-share visual findings.
          </p>
        </div>
        <StatusBadge label="Storage Decoupled from DB" variant="blue" />
      </div>

      <div className="vtt-controls-row">
        <label className="secondary-button">
          <Upload size={15} />
          Upload Audio/Video Recording
          <input
            type="file"
            accept="audio/*,video/*"
            hidden
            disabled={busy}
            onChange={handleFileUpload}
          />
        </label>

        <button
          type="button"
          className="secondary-button"
          disabled={busy}
          onClick={refreshRecordings}
        >
          <HardDrive size={15} />
          Refresh Stored Recordings ({recordings.length})
        </button>

        <button
          type="button"
          className="primary-button"
          disabled={busy}
          onClick={runScreenOcrCheck}
        >
          <Monitor size={15} />
          Test Screen-Share OCR Pipeline
        </button>
      </div>

      {statusMessage && (
        <div className="vtt-output-box">
          <div className="vtt-output-meta">
            <span>
              <ShieldCheck size={13} /> Storage & Consent Status
            </span>
          </div>
          <p>{statusMessage}</p>
        </div>
      )}

      {ocrResult && (
        <div className="vtt-output-box">
          <div className="vtt-output-meta">
            <span>
              <Sparkles size={13} /> Screen-Share OCR Result ({ocrResult.provider})
            </span>
            {ocrResult.isSimulatedFallback && (
              <StatusBadge label="DEMO FALLBACK" variant="warning" />
            )}
          </div>
          <p>{ocrResult.extractedText}</p>
        </div>
      )}

      {recordings.length > 0 && (
        <div className="table-responsive mt-16">
          <table className="saas-table">
            <thead>
              <tr>
                <th>Recording ID</th>
                <th>Type</th>
                <th>Status</th>
                <th>Retention Expiry</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {recordings.map((rec) => (
                <tr key={rec.id}>
                  <td>
                    <strong>{rec.fileName || rec.id}</strong>
                  </td>
                  <td>{rec.recordingType}</td>
                  <td>
                    <StatusBadge label={rec.processingStatus} variant="success" />
                  </td>
                  <td>
                    {rec.retentionExpiresAt
                      ? new Date(rec.retentionExpiresAt).toLocaleDateString()
                      : "90 days"}
                  </td>
                  <td className="table-action-cell">
                    <button
                      type="button"
                      className="icon-btn danger"
                      onClick={() => handleDelete(rec.id)}
                      title="Delete stored recording"
                    >
                      <Trash2 size={14} />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
