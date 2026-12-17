import { Router } from "express";
import { authenticate } from "../../middleware/auth.js";
import { HttpError } from "../../middleware/errorHandler.js";
import { repository } from "../../services/repository.js";

/**
 * Meeting Memory Module.
 * Connects directly to existing meetings, summaries, and action items
 * to power Continuity from Previous Meetings and cross-meeting search.
 */
const router = Router();
router.use(authenticate);

router.get("/compare", async (req, res, next) => {
  try {
    const { currentId, baselineId } = req.query;
    if (!currentId || !baselineId) {
      throw new HttpError(
        400,
        "Both currentId and baselineId query parameters are required."
      );
    }

    const current = await repository.getMeetingById(req.companyId, String(currentId));
    const baseline = await repository.getMeetingById(req.companyId, String(baselineId));

    if (!current || !baseline) {
      throw new HttpError(404, "One or both meetings were not found in your workspace.");
    }

    const tasks = await repository.listActionItems(req.companyId);
    const baselineTasks = tasks.filter((t) => t.meetingId === baseline.id);

    const continuity = {
      currentMeeting: { id: current.id, title: current.title, date: current.date },
      baselineMeeting: { id: baseline.id, title: baseline.title, date: baseline.date },
      previouslyAgreedTasks: baselineTasks.map((t) => `${t.title} (${t.assignee})`),
      completedTasks:
        current.summary?.continuity?.completedSinceLast ||
        baselineTasks.filter((t) => t.status === "Completed").map((t) => t.title),
      delayedTasks:
        current.summary?.continuity?.delayedFromLast ||
        baselineTasks.filter((t) => t.status === "Overdue").map((t) => t.title),
      unresolvedIssues: [
        ...(baseline.unresolvedIssues || []),
        ...(current.unresolvedIssues || []),
      ],
      changedDeadlines: current.postponedItems || [],
      newDecisions: current.decisions || [],
      repeatedDiscussions: current.summary?.continuity?.repeatedTopics || [],
    };

    res.json({ continuity });
  } catch (err) {
    next(err);
  }
});

router.get("/search", async (req, res, next) => {
  try {
    const q = String(req.query.q || "").trim().toLowerCase();
    const meetings = await repository.listMeetings(req.companyId);

    const matches = q
      ? meetings.filter(
          (m) =>
            m.title.toLowerCase().includes(q) ||
            (m.summary?.overview || "").toLowerCase().includes(q) ||
            (m.decisions || []).some((d) => d.toLowerCase().includes(q)) ||
            (m.transcriptPreview || []).some((t) =>
              t.text.toLowerCase().includes(q)
            )
        )
      : meetings;

    res.json({
      query: q,
      count: matches.length,
      results: matches.map((m) => ({
        id: m.id,
        title: m.title,
        department: m.department,
        date: m.date,
        decisionsCount: (m.decisions || []).length,
      })),
    });
  } catch (err) {
    next(err);
  }
});

export default router;
