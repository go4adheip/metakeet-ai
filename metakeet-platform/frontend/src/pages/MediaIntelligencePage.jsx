import { useEffect, useState } from "react";
import { Monitor, Trash2, Upload, Video } from "lucide-react";
import { platformApi } from "../services/api";
import { EmptyState, StatusBadge } from "../components/ui/Common";

export function MediaIntelligencePage() {
  const [recordings, setRecordings] = useState([]);
  const [consentConfirmed, setConsentConfirmed] = useState(false);
  const [ocrResult, setOcrResult] = useState(null);
  const [feedback, setFeedback] = useState("");
  const [error, setError] = useState("");

  const loadRecordings = () => {
    platformApi
      .listRecordings()
      .then((res) => setRecordings(res.recordings || []))
      .catch((err) => setError(err.message));
  };

  useEffect(() => {
    loadRecordings();
  }, []);

  const handleUploadMedia = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError("");
    setFeedback("");
    if (!consentConfirmed) {
      setError("Confirm participant consent before uploading media.");
      e.target.value = "";
      return;
    }

    try {
      const form = new FormData();
      form.append("media", file);
      form.append(
        "recordingType",
        file.type.startsWith("video/") ? "audio_video" : "audio_only"
      );
      form.append("consentConfirmed", "true");
      const res = await platformApi.uploadRecording(form);
      setRecordings((prev) => [res.recording, ...prev]);
      setFeedback(`Stored "${res.recording.fileName}" on managed storage.`);
    } catch (err) {
      setError(err.message);
    } finally {
      e.target.value = "";
    }
  };

  const handleScreenFrameUpload = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError("");
    try {
      const form = new FormData();
      form.append("frame", file);
      const res = await platformApi.extractScreenOcr(form);
      setOcrResult(res);
    } catch (err) {
      setError(err.message);
    } finally {
      e.target.value = "";
    }
  };

  const handleDelete = async (id) => {
    try {
      await platformApi.deleteRecording(id);
      setRecordings((prev) => prev.filter((r) => r.id !== id));
    } catch (err) {
      setError(err.message);
    }
  };

  return (
    <div>
      <div className="page-heading">
        <div>
          <p className="eyebrow">MANAGED STORAGE & SCREEN OCR</p>
          <h1>Audio & Video Intelligence</h1>
          <p>
            Store permitted recordings outside PostgreSQL (metadata in PostgreSQL)
            and analyze shared screen frames when OCR_API_URL is configured.
          </p>
        </div>

        <div className="header-actions">
          <label className="secondary-button">
            <Monitor size={15} /> Extract Screen Frame OCR
            <input type="file" accept="image/*" hidden onChange={handleScreenFrameUpload} />
          </label>
          <label className="primary-button">
            <Upload size={15} /> Upload Audio/Video
            <input type="file" accept="audio/*,video/*" hidden onChange={handleUploadMedia} />
          </label>
        </div>
      </div>

      <label className="consent-checkbox-row mb-16">
        <input
          type="checkbox"
          checked={consentConfirmed}
          onChange={(e) => setConsentConfirmed(e.target.checked)}
        />
        <span>Confirm participant consent before uploading media files.</span>
      </label>

      {error && <div className="error-banner">{error}</div>}
      {feedback && <div className="success-banner">{feedback}</div>}

      {ocrResult && (
        <div className="content-card mb-20">
          <h3>Extracted Screen Frame OCR</h3>
          <pre className="ocr-pre">{JSON.stringify(ocrResult, null, 2)}</pre>
        </div>
      )}

      <div className="content-card">
        <div className="card-heading">
          <div>
            <h3>Stored Recordings ({recordings.length})</h3>
            <p>Metadata stored in PostgreSQL; binaries stored on managed disk</p>
          </div>
        </div>

        {recordings.length === 0 ? (
          <EmptyState
            icon={Video}
            title="No recordings stored"
            description="Record in Live Meeting Intelligence or upload a media file above."
          />
        ) : (
          <div className="table-responsive">
            <table className="saas-table">
              <thead>
                <tr>
                  <th>File</th>
                  <th>Type</th>
                  <th>Size</th>
                  <th>Retention Expiry</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {recordings.map((r) => (
                  <tr key={r.id}>
                    <td>
                      <strong>{r.fileName}</strong>
                    </td>
                    <td>
                      <StatusBadge label={r.recordingType} variant="blue" />
                    </td>
                    <td>{Math.round(Number(r.sizeBytes || 0) / 1024)} KB</td>
                    <td>
                      {r.retentionExpiresAt
                        ? new Date(r.retentionExpiresAt).toLocaleDateString()
                        : "90 days"}
                    </td>
                    <td className="table-action-cell">
                      <button
                        type="button"
                        className="icon-btn danger"
                        onClick={() => handleDelete(r.id)}
                        title="Delete recording"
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
      </div>
    </div>
  );
}
