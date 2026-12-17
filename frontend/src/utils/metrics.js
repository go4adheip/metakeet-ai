// Utility functions that dynamically compute all Dashboard KPIs, chart data,
// and AI Insights directly from application state (no hardcoded metrics).

export function computeDashboardMetrics(meetings = [], actionItems = []) {
  const completedOrRecordedMeetings = meetings.filter(
    (m) => m.status !== "Scheduled"
  );

  const now = new Date();
  const sevenDaysAgo = new Date(now);
  sevenDaysAgo.setDate(now.getDate() - 6);
  sevenDaysAgo.setHours(0, 0, 0, 0);

  const meetingsThisWeek = completedOrRecordedMeetings.filter((m) => {
    const meetingDate = new Date(m.date);
    return meetingDate >= sevenDaysAgo;
  });

  const totalMinutes = completedOrRecordedMeetings.reduce(
    (sum, m) => sum + (Number(m.durationMinutes) || 0),
    0
  );

  const totalMeetingHours = Number((totalMinutes / 60).toFixed(1));

  const aiSummariesGenerated = completedOrRecordedMeetings.filter(
    (m) => m.hasSummary || Boolean(m.summary)
  ).length;

  const avgDurationMinutes =
    completedOrRecordedMeetings.length > 0
      ? Math.round(totalMinutes / completedOrRecordedMeetings.length)
      : 0;

  const pendingItems = actionItems.filter(
    (t) => t.status === "Pending" || t.status === "In Progress"
  ).length;

  const completedItems = actionItems.filter(
    (t) => t.status === "Completed"
  ).length;

  const overdueItems = actionItems.filter(
    (t) => t.status === "Overdue"
  ).length;

  return {
    totalMeetings: completedOrRecordedMeetings.length,
    meetingsThisWeek: meetingsThisWeek.length,
    totalMeetingHours,
    aiSummariesGenerated,
    pendingActionItems: pendingItems,
    completedActionItems: completedItems,
    overdueTasks: overdueItems,
    averageMeetingDuration: avgDurationMinutes,
  };
}

export function computeWeeklyActivitySeries(meetings = []) {
  const days = [];
  const today = new Date();

  for (let offset = 6; offset >= 0; offset -= 1) {
    const dayDate = new Date(today);
    dayDate.setDate(today.getDate() - offset);
    dayDate.setHours(0, 0, 0, 0);

    const nextDay = new Date(dayDate);
    nextDay.setDate(dayDate.getDate() + 1);

    const dayMeetings = meetings.filter((m) => {
      if (m.status === "Scheduled") return false;
      const d = new Date(m.date);
      return d >= dayDate && d < nextDay;
    });

    const totalMinutes = dayMeetings.reduce(
      (sum, m) => sum + (Number(m.durationMinutes) || 0),
      0
    );

    days.push({
      day: dayDate.toLocaleDateString("en-US", { weekday: "short" }),
      fullDate: dayDate.toLocaleDateString("en-US", {
        month: "short",
        day: "numeric",
      }),
      meetings: dayMeetings.length,
      hours: Number((totalMinutes / 60).toFixed(2)),
      minutes: totalMinutes,
    });
  }

  return days;
}

export function computeActionProgressSeries(actionItems = []) {
  const counts = {
    Completed: 0,
    "In Progress": 0,
    Pending: 0,
    Overdue: 0,
  };

  actionItems.forEach((item) => {
    if (Object.prototype.hasOwnProperty.call(counts, item.status)) {
      counts[item.status] += 1;
    } else {
      counts.Pending += 1;
    }
  });

  return [
    { name: "Completed", value: counts.Completed, color: "#10b981" },
    { name: "In Progress", value: counts["In Progress"], color: "#2563eb" },
    { name: "Pending", value: counts.Pending, color: "#f59e0b" },
    { name: "Overdue", value: counts.Overdue, color: "#ef4444" },
  ];
}

export function computeAIInsights(meetings = [], actionItems = []) {
  const insights = [];
  const overdueTasks = actionItems.filter((t) => t.status === "Overdue");

  if (overdueTasks.length > 0) {
    insights.push({
      id: "ins_overdue",
      severity: "danger",
      title: `${overdueTasks.length} action ${
        overdueTasks.length === 1 ? "item is" : "items are"
      } overdue`,
      description: `Requires immediate follow-up across ${[
        ...new Set(overdueTasks.map((t) => t.department)),
      ].join(", ")}.`,
      targetPage: "Action Items",
    });
  }

  const now = new Date();
  const sevenDaysAgo = new Date(now);
  sevenDaysAgo.setDate(now.getDate() - 7);

  const decisionsThisWeek = meetings
    .filter((m) => m.status !== "Scheduled" && new Date(m.date) >= sevenDaysAgo)
    .reduce((sum, m) => sum + (m.decisions?.length || 0), 0);

  if (decisionsThisWeek > 0) {
    insights.push({
      id: "ins_decisions",
      severity: "info",
      title: `${decisionsThisWeek} key business decisions recorded this week`,
      description:
        "Decisions are linked to assigned owners and tracked in AI Summaries.",
      targetPage: "AI Summaries",
    });
  }

  const unresolvedCount = meetings.reduce(
    (sum, m) => sum + (m.unresolvedIssues?.length || 0),
    0
  );
  if (unresolvedCount > 0) {
    const firstMeetingWithIssue = meetings.find(
      (m) => (m.unresolvedIssues?.length || 0) > 0
    );
    insights.push({
      id: "ins_unresolved",
      severity: "warning",
      title: `${unresolvedCount} unresolved ${
        unresolvedCount === 1 ? "requirement" : "requirements"
      } flagged`,
      description:
        firstMeetingWithIssue?.unresolvedIssues?.[0] ||
        "Open technical or client items carried across meetings.",
      targetPage: "Meeting History",
    });
  }

  const postponedCount = meetings.reduce(
    (sum, m) => sum + (m.postponedItems?.length || 0),
    0
  );
  if (postponedCount > 0) {
    const firstPostponed = meetings.find(
      (m) => (m.postponedItems?.length || 0) > 0
    );
    insights.push({
      id: "ins_postponed",
      severity: "neutral",
      title: `${postponedCount} deadline ${
        postponedCount === 1 ? "was" : "were"
      } postponed`,
      description:
        firstPostponed?.postponedItems?.[0] ||
        "Detected via Previous-Meeting Continuity comparison.",
      targetPage: "Meeting History",
    });
  }

  if (insights.length === 0) {
    insights.push({
      id: "ins_clean",
      severity: "info",
      title: "Workspace ready for live intelligence",
      description:
        "Start a live recording or load Demonstration Mode data to generate insights.",
      targetPage: "Live Meetings",
    });
  }

  return insights;
}

export function formatMeetingDate(isoString) {
  if (!isoString) return "Not scheduled";
  const date = new Date(isoString);
  const today = new Date();
  const isSameDay =
    date.getFullYear() === today.getFullYear() &&
    date.getMonth() === today.getMonth() &&
    date.getDate() === today.getDate();

  const timeStr = date.toLocaleTimeString("en-US", {
    hour: "numeric",
    minute: "2-digit",
  });

  if (isSameDay) {
    return `Today, ${timeStr}`;
  }

  return date.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}
