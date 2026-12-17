import { useMemo, useState } from "react";
import {
  Captions,
  Download,
  FileText,
  GitCompareArrows,
  History,
  RefreshCw,
  Search,
  Users,
} from "lucide-react";
import { useApp } from "../context/appContextStore";
import { apiClient } from "../services/api";
import { EmptyState, StatusBadge } from "../components/ui/Common";
import { formatMeetingDate } from "../utils/metrics";

export function MeetingHistoryPage() {
  const {
    meetings,
    actionItems,
    departments,
    openMeetingSummary,
    openMeetingTranscript,
  } = useApp();

  const pastMeetings = useMemo(
    () => meetings.filter((m) => m.status !== "Scheduled"),
    [meetings]
  );

  const [query, setQuery] = useState("");
  const [departmentFilter, setDepartmentFilter] = useState("All");
  const [dateFilter, setDateFilter] = useState("all"); // all | 7 | 30

  const [currentCompareId, setCurrentCompareId] = useState(
    "mtg_weekly_ops_current"
  );
  const [prevCompareId, setPrevCompareId] = useState("mtg_weekly_ops_prev");
  const [memoryApiComparison, setMemoryApiComparison] = useState(null);
  const [memorySourceLabel, setMemorySourceLabel] = useState("Local Continuity Store");
  const [syncingMemory, setSyncingMemory] = useState(false);

  const syncWithMeetingMemoryApi = async () => {
    setSyncingMemory(true);
    try {
      const auth = await apiClient.demoLogin("aarav.sharma@vervecloud.in");
      apiClient.setToken(auth.token);
      const res = await apiClient.compareMeetingMemory(
        currentCompareId,
        prevCompareId
      );
      setMemoryApiComparison(res.continuity);
      setMemorySourceLabel("Backend /api/meeting-memory/compare");
    } catch {
      setMemoryApiComparison(null);
      setMemorySourceLabel("Local Continuity Store (Backend Offline)");
    } finally {
      setSyncingMemory(false);
    }
  };

  const filteredMeetings = useMemo(() => {
    const q = query.trim().toLowerCase();
    const now = new Date();
    return pastMeetings.filter((m) => {
      if (departmentFilter !== "All" && m.department !== departmentFilter)
        return false;
      if (dateFilter !== "all") {
        const cutoff = new Date(now);
        cutoff.setDate(now.getDate() - Number(dateFilter));
        if (new Date(m.date) < cutoff) return false;
      }
      if (!q) return true;
      return (
        m.title.toLowerCase().includes(q) ||
        m.department.toLowerCase().includes(q) ||
        (m.summary?.overview || "").toLowerCase().includes(q) ||
        (m.decisions || []).some((d) => d.toLowerCase().includes(q)) ||
        (m.transcriptPreview || []).some((t) =>
          t.text.toLowerCase().includes(q)
        ) ||
        m.participants.some((p) => p.toLowerCase().includes(q))
      );
    });
  }, [pastMeetings, query, departmentFilter, dateFilter]);

  const currentMeeting =
    pastMeetings.find((m) => m.id === currentCompareId) || pastMeetings[0];
  const previousMeeting =
    pastMeetings.find((m) => m.id === prevCompareId) ||
    pastMeetings[pastMeetings.length - 1];

  const comparison = useMemo(() => {
    if (memoryApiComparison) {
      return {
        previouslyAgreed: memoryApiComparison.previouslyAgreedTasks || [],
        completed: memoryApiComparison.completedTasks || [],
        delayed: memoryApiComparison.delayedTasks || [],
        unresolved: memoryApiComparison.unresolvedIssues || [],
        changedDeadlines: memoryApiComparison.changedDeadlines || [],
        newDecisions: memoryApiComparison.newDecisions || [],
        repeated: memoryApiComparison.repeatedDiscussions || [],
      };
    }
    if (!currentMeeting || !previousMeeting) return null;
    if (currentMeeting.summary?.continuity && prevCompareId === "mtg_weekly_ops_prev") {
      return {
        previouslyAgreed: currentMeeting.summary.continuity.previouslyAgreedTasks || [],
        completed: currentMeeting.summary.continuity.completedSinceLast || [],
        delayed: currentMeeting.summary.continuity.delayedFromLast || [],
        unresolved: currentMeeting.summary.continuity.unresolvedFromLast || [],
        changedDeadlines: currentMeeting.summary.continuity.changedDeadlines || [],
        newDecisions: currentMeeting.decisions || [],
        repeated: currentMeeting.summary.continuity.repeatedTopics || [],
      };
    }

    const prevTasks = actionItems.filter(
      (t) => t.meetingId === previousMeeting.id
    );
    return {
      previouslyAgreed: prevTasks.map(
        (t) => `${t.title} (${t.assignee})`
      ),
      completed: prevTasks
        .filter((t) => t.status === "Completed")
        .map((t) => t.title),
        delayed: prevTasks
        .filter((t) => t.status === "Overdue")
        .map((t) => `${t.title} — ${t.deadlineLabel}`),
      unresolved: [
        ...(previousMeeting.unresolvedIssues || []),
        ...(currentMeeting.unresolvedIssues || []),
      ],
      changedDeadlines: currentMeeting.postponedItems || [],
      newDecisions: currentMeeting.decisions || [],
      repeated: (previousMeeting.unresolvedIssues || []).filter((issue) =>
        (currentMeeting.unresolvedIssues || []).some((cur) =>
          cur.toLowerCase().includes(issue.slice(0, 12).toLowerCase())
        )
      ),
    };
  }, [memoryApiComparison, currentMeeting, previousMeeting, actionItems, prevCompareId]);

  const downloadReport = (mtg) => {
    const content = [
      `METAKEET AI — MEETING ARCHIVE REPORT`,
      `Title: ${mtg.title}`,
      `Department: ${mtg.department}`,
      `Date: ${formatMeetingDate(mtg.date)} | Duration: ${mtg.durationMinutes} min`,
      `Participants: ${mtg.participants.join(", ")}`,
      "",
      `Overview: ${mtg.summary?.overview || "Not generated yet"}`,
      `Decisions: ${(mtg.decisions || ["None"]).join("; ")}`,
    ].join("\n");

    const blob = new Blob([content], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `${mtg.title.replace(/\s+/g, "-")}-Report.txt`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  return (
    <div className="history-page">
      <div className="page-heading">
        <div>
          <p className="eyebrow">SEARCHABLE ARCHIVE & CONTINUITY ENGINE</p>
          <h1>Meeting History</h1>
          <p>
            Browse past meetings, inspect transcripts/reports, and track
            Continuity from Previous Meetings.
          </p>
        </div>
      </div>

      {/* Signature Feature: Continuity from Previous Meetings */}
      {pastMeetings.length >= 2 && comparison && (
        <div className="content-card continuity-panel">
          <div className="card-heading">
            <div>
              <div className="demo-banner-inline">
                <GitCompareArrows size={13} />
                <span>SIGNATURE INTELLIGENCE</span>
              </div>
              <h3>Continuity from Previous Meetings</h3>
              <p>
                Compare commitments, delayed tasks, changed deadlines, and
                repeated discussions across sessions.
              </p>
            </div>

            <div className="compare-selectors">
              <label>
                <span>Baseline Meeting</span>
                <select
                  value={prevCompareId}
                  onChange={(e) => {
                    setPrevCompareId(e.target.value);
                    setMemoryApiComparison(null);
                  }}
                >
                  {pastMeetings.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.title}
                    </option>
                  ))}
                </select>
              </label>

              <label>
                <span>Current Meeting</span>
                <select
                  value={currentCompareId}
                  onChange={(e) => {
                    setCurrentCompareId(e.target.value);
                    setMemoryApiComparison(null);
                  }}
                >
                  {pastMeetings.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.title}
                    </option>
                  ))}
                </select>
              </label>

              <div className="header-actions">
                <StatusBadge label={memorySourceLabel} variant="blue" />
                <button
                  type="button"
                  className="secondary-button"
                  disabled={syncingMemory}
                  onClick={syncWithMeetingMemoryApi}
                >
                  <RefreshCw size={14} />
                  {syncingMemory ? "Syncing..." : "Sync Memory API"}
                </button>
              </div>
            </div>
          </div>

          <div className="continuity-grid">
            <div className="continuity-card">
              <h4>Previously Agreed Tasks</h4>
              <ul>
                {(comparison.previouslyAgreed.length
                  ? comparison.previouslyAgreed
                  : ["None recorded"]
                ).map((item, idx) => (
                  <li key={idx}>{item}</li>
                ))}
              </ul>
            </div>

            <div className="continuity-card success">
              <h4>Completed Tasks</h4>
              <ul>
                {(comparison.completed.length
                  ? comparison.completed
                  : ["None marked completed"]
                ).map((item, idx) => (
                  <li key={idx}>{item}</li>
                ))}
              </ul>
            </div>

            <div className="continuity-card danger">
              <h4>Delayed & Unresolved Issues</h4>
              <ul>
                {[...comparison.delayed, ...comparison.unresolved].length ? (
                  [...comparison.delayed, ...comparison.unresolved].map(
                    (item, idx) => <li key={idx}>{item}</li>
                  )
                ) : (
                  <li>No delays or unresolved issues</li>
                )}
              </ul>
            </div>

            <div className="continuity-card warning">
              <h4>Changed Deadlines & Repeated Topics</h4>
              <ul>
                {[...comparison.changedDeadlines, ...comparison.repeated].length ? (
                  [...comparison.changedDeadlines, ...comparison.repeated].map(
                    (item, idx) => <li key={idx}>{item}</li>
                  )
                ) : (
                  <li>No postponed deadlines</li>
                )}
              </ul>
            </div>

            <div className="continuity-card blue full-span">
              <h4>New Decisions Locked</h4>
              <ul>
                {(comparison.newDecisions.length
                  ? comparison.newDecisions
                  : ["No new decisions logged"]
                ).map((item, idx) => (
                  <li key={idx}>{item}</li>
                ))}
              </ul>
            </div>
          </div>
        </div>
      )}

      {/* Search & Filters */}
      <div className="content-card filters-bar">
        <div className="search-box">
          <Search size={15} />
          <input
            type="text"
            placeholder="Search meeting title, department, participant..."
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>

        <div className="filter-selects">
          <select
            value={departmentFilter}
            onChange={(e) => setDepartmentFilter(e.target.value)}
            aria-label="Filter by department"
          >
            <option value="All">All Departments</option>
            {departments.map((d) => (
              <option key={d.id} value={d.name}>
                {d.name}
              </option>
            ))}
          </select>

          <select
            value={dateFilter}
            onChange={(e) => setDateFilter(e.target.value)}
            aria-label="Filter by date"
          >
            <option value="all">All Dates</option>
            <option value="7">Last 7 Days</option>
            <option value="30">Last 30 Days</option>
          </select>
        </div>
      </div>

      {/* Archive Table */}
      <div className="content-card">
        {filteredMeetings.length === 0 ? (
          <EmptyState
            icon={History}
            title="No archived meetings match"
            description="Adjust your department or date filter."
          />
        ) : (
          <div className="table-responsive">
            <table className="saas-table">
              <thead>
                <tr>
                  <th>Meeting</th>
                  <th>Date & Duration</th>
                  <th>Participants</th>
                  <th>Intelligence</th>
                  <th>Action Items</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {filteredMeetings.map((mtg) => {
                  const taskCount = actionItems.filter(
                    (t) => t.meetingId === mtg.id
                  ).length;

                  return (
                    <tr key={mtg.id}>
                      <td>
                        <div className="table-primary-cell">
                          <strong>{mtg.title}</strong>
                          <span>
                            {mtg.department} ·{" "}
                            {mtg.summary?.overview?.slice(0, 70) ||
                              "Recording archived"}
                            ...
                          </span>
                        </div>
                      </td>
                      <td>
                        <div className="table-secondary-cell">
                          <span>{formatMeetingDate(mtg.date)}</span>
                          <small>{mtg.durationMinutes} min</small>
                        </div>
                      </td>
                      <td>
                        <div className="participants-pill">
                          <Users size={13} />
                          <span>{mtg.participants.length}</span>
                        </div>
                      </td>
                      <td>
                        <div className="header-actions">
                          <StatusBadge
                            label={mtg.hasSummary ? "Summary" : "No Summary"}
                            variant={mtg.hasSummary ? "success" : "neutral"}
                          />
                          <StatusBadge
                            label={
                              mtg.hasTranscript ? "Transcript" : "No Transcript"
                            }
                            variant={mtg.hasTranscript ? "blue" : "neutral"}
                          />
                        </div>
                      </td>
                      <td>
                        <strong>{taskCount}</strong>
                      </td>
                      <td>
                        <div className="row-icon-actions">
                          <button
                            type="button"
                            className="table-action-btn"
                            onClick={() => openMeetingSummary(mtg.id)}
                          >
                            <FileText size={13} /> Summary
                          </button>
                          <button
                            type="button"
                            className="table-action-btn"
                            onClick={() => openMeetingTranscript(mtg.id)}
                          >
                            <Captions size={13} /> Transcript
                          </button>
                          <button
                            type="button"
                            className="icon-btn"
                            onClick={() => downloadReport(mtg)}
                            title="Download report"
                          >
                            <Download size={14} />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
