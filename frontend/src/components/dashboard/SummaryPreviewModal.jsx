import {
  Calendar,
  CheckCircle2,
  Clock,
  Eye,
  GitCompareArrows,
  Sparkles,
  Users,
  X,
} from "lucide-react";
import { formatMeetingDate } from "../../utils/metrics";
import { StatusBadge } from "../ui/Common";

export function SummaryPreviewModal({ meeting, onClose, onOpenFullSummaries }) {
  if (!meeting) return null;

  const summary = meeting.summary;

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className="summary-modal"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label={`Meeting Summary: ${meeting.title}`}
      >
        <div className="modal-header">
          <div>
            <div className="modal-badges">
              <StatusBadge label={meeting.department} variant="blue" />
              <StatusBadge label={meeting.source} variant="neutral" />
            </div>
            <h2>{meeting.title}</h2>
            <div className="modal-meta">
              <span>
                <Calendar size={13} /> {formatMeetingDate(meeting.date)}
              </span>
              <span>
                <Clock size={13} /> {meeting.durationMinutes} min
              </span>
              <span>
                <Users size={13} /> {meeting.participants.length} participants
              </span>
            </div>
          </div>

          <button
            type="button"
            className="modal-close-btn"
            onClick={onClose}
            aria-label="Close summary modal"
          >
            <X size={18} />
          </button>
        </div>

        <div className="modal-body">
          {!summary ? (
            <div className="modal-empty">
              <Sparkles size={24} />
              <h4>Summary not generated yet</h4>
              <p>
                This meeting was captured locally or is scheduled. Generate an AI
                summary once transcription is processed.
              </p>
            </div>
          ) : (
            <div className="modal-sections">
              <section className="modal-section">
                <h4>
                  <Sparkles size={14} /> Meeting Overview
                </h4>
                <p>{summary.overview}</p>
              </section>

              <section className="modal-section">
                <h4>
                  <CheckCircle2 size={14} /> Important Decisions
                </h4>
                <ul>
                  {summary.decisions.map((decision, idx) => (
                    <li key={idx}>{decision}</li>
                  ))}
                </ul>
              </section>

              {summary.visualObservations?.length > 0 && (
                <section className="modal-section highlight-blue">
                  <h4>
                    <Eye size={14} /> Visual & Screen-Sharing Intelligence
                  </h4>
                  <ul>
                    {summary.visualObservations.map((obs, idx) => (
                      <li key={idx}>{obs}</li>
                    ))}
                  </ul>
                </section>
              )}

              {summary.continuity && (
                <section className="modal-section highlight-amber">
                  <h4>
                    <GitCompareArrows size={14} /> Continuity from Previous Meetings
                  </h4>
                  <p className="continuity-ref">
                    Compared with: <strong>{summary.continuity.previousMeetingTitle}</strong>
                  </p>
                  <ul>
                    {summary.continuity.completedSinceLast.map((item, idx) => (
                      <li key={`c-${idx}`}>
                        <strong>Completed:</strong> {item}
                      </li>
                    ))}
                    {summary.continuity.delayedFromLast.map((item, idx) => (
                      <li key={`d-${idx}`}>
                        <strong>Delayed:</strong> {item}
                      </li>
                    ))}
                    {summary.continuity.repeatedTopics.map((item, idx) => (
                      <li key={`r-${idx}`}>
                        <strong>Repeated:</strong> {item}
                      </li>
                    ))}
                  </ul>
                </section>
              )}

              <section className="modal-section">
                <h4>Next Steps</h4>
                <ul>
                  {summary.nextSteps.map((step, idx) => (
                    <li key={idx}>{step}</li>
                  ))}
                </ul>
              </section>
            </div>
          )}
        </div>

        <div className="modal-footer">
          <button type="button" className="secondary-button" onClick={onClose}>
            Close
          </button>
          <button
            type="button"
            className="primary-button"
            onClick={() => {
              onClose();
              onOpenFullSummaries();
            }}
          >
            Open in AI Summaries
          </button>
        </div>
      </div>
    </div>
  );
}
