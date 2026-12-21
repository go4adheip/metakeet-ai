import { useEffect, useState } from "react";
import { ArrowUpRight, GitCompareArrows, History, Search } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { platformApi } from "../services/api";
import { EmptyState, StatusBadge } from "../components/ui/Common";

export function MeetingMemoryPage() {
  const navigate = useNavigate();
  const [meetings, setMeetings] = useState([]);
  const [query, setQuery] = useState("");
  const [results, setResults] = useState([]);
  const [currentId, setCurrentId] = useState("");
  const [baselineId, setBaselineId] = useState("");
  const [continuity, setContinuity] = useState(null);
  const [error, setError] = useState("");

  useEffect(() => {
    platformApi
      .listMeetings()
      .then((res) => {
        const list = res.meetings || [];
        setMeetings(list);
        setResults(list);
        if (list[0]) setCurrentId(list[0].id);
        if (list[1]) setBaselineId(list[1].id);
      })
      .catch((err) => setError(err.message));
  }, []);

  const handleSearch = async (e) => {
    e.preventDefault();
    setError("");
    try {
      const res = await platformApi.searchMemory(query);
      setResults(res.results || []);
    } catch (err) {
      setError(err.message);
    }
  };

  const handleCompare = async () => {
    if (!currentId || !baselineId) return;
    setError("");
    try {
      const res = await platformApi.compareMeetings(currentId, baselineId);
      setContinuity(res.continuity);
    } catch (err) {
      setError(err.message);
    }
  };

  return (
    <div>
      <div className="page-heading">
        <div>
          <p className="eyebrow">CONTINUITY & CROSS-MEETING SEARCH</p>
          <h1>Meeting Memory</h1>
          <p>
            Search across past meeting transcripts and summaries, and compare
            progress across sessions.
          </p>
        </div>
      </div>

      {error && <div className="error-banner">{error}</div>}

      <div className="content-card mb-20">
        <div className="card-heading">
          <div>
            <h3>Continuity from Previous Meetings</h3>
            <p>Select two meetings to compare agreed tasks, progress, and decisions</p>
          </div>
          <GitCompareArrows size={18} />
        </div>

        {meetings.length < 2 ? (
          <EmptyState
            icon={GitCompareArrows}
            title="At least two meetings required"
            description="Record or create two meetings to compare continuity across sessions."
          />
        ) : (
          <>
            <div className="vtt-toolbar">
              <select
                className="select-input"
                value={baselineId}
                onChange={(e) => setBaselineId(e.target.value)}
              >
                {meetings.map((m) => (
                  <option key={m.id} value={m.id}>
                    Baseline: {m.title}
                  </option>
                ))}
              </select>

              <select
                className="select-input"
                value={currentId}
                onChange={(e) => setCurrentId(e.target.value)}
              >
                {meetings.map((m) => (
                  <option key={m.id} value={m.id}>
                    Current: {m.title}
                  </option>
                ))}
              </select>

              <button type="button" className="primary-button" onClick={handleCompare}>
                Compare Continuity
              </button>
            </div>

            {continuity && (
              <div className="summary-sections-grid mt-16">
                <div className="summary-block">
                  <h4>Previously Agreed Tasks</h4>
                  <ul>
                    {(continuity.previouslyAgreedTasks.length
                      ? continuity.previouslyAgreedTasks
                      : ["None recorded"]
                    ).map((x, i) => (
                      <li key={i}>{x}</li>
                    ))}
                  </ul>
                </div>
                <div className="summary-block">
                  <h4>Completed Tasks</h4>
                  <ul>
                    {(continuity.completedTasks.length
                      ? continuity.completedTasks
                      : ["None marked completed"]
                    ).map((x, i) => (
                      <li key={i}>{x}</li>
                    ))}
                  </ul>
                </div>
                <div className="summary-block">
                  <h4>Delayed Tasks & Unresolved Issues</h4>
                  <ul>
                    {[...continuity.delayedTasks, ...continuity.unresolvedIssues].length ? (
                      [...continuity.delayedTasks, ...continuity.unresolvedIssues].map(
                        (x, i) => <li key={i}>{x}</li>
                      )
                    ) : (
                      <li>None reported</li>
                    )}
                  </ul>
                </div>
                <div className="summary-block">
                  <h4>New Decisions</h4>
                  <ul>
                    {(continuity.newDecisions.length
                      ? continuity.newDecisions
                      : ["None logged"]
                    ).map((x, i) => (
                      <li key={i}>{x}</li>
                    ))}
                  </ul>
                </div>
              </div>
            )}
          </>
        )}
      </div>

      <div className="content-card">
        <form className="vtt-toolbar" onSubmit={handleSearch}>
          <div className="search-box">
            <Search size={14} />
            <input
              type="text"
              placeholder="Search meeting titles, transcripts, and summaries..."
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </div>
          <button type="submit" className="secondary-button">
            Search Memory
          </button>
        </form>

        {results.length === 0 ? (
          <EmptyState
            icon={History}
            title="No matching meetings"
            description="No meeting records match your search query."
          />
        ) : (
          <div className="table-responsive">
            <table className="saas-table">
              <thead>
                <tr>
                  <th>Title</th>
                  <th>Project</th>
                  <th>Date</th>
                  <th>Duration</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {results.map((r) => (
                  <tr
                    key={r.id}
                    className="clickable-row"
                    onClick={() => navigate(`/meetings/${r.id}`)}
                  >
                    <td>
                      <strong>{r.title}</strong>
                    </td>
                    <td>{r.project || "—"}</td>
                    <td>{new Date(r.date).toLocaleDateString()}</td>
                    <td>
                      <StatusBadge label={`${r.durationMinutes} min`} variant="blue" />
                    </td>
                    <td className="table-action-cell">
                      <span className="text-button">
                        Open <ArrowUpRight size={13} />
                      </span>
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
