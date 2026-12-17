import { Router } from "express";
import { pool } from "../../db/pool.js";
import { authenticate } from "../../middleware/auth.js";
import { HttpError } from "../../middleware/errorHandler.js";

const router = Router();
router.use(authenticate);

router.get("/compare", async (req, res, next) => {
  try {
    const { currentId, baselineId } = req.query;
    if (!currentId || !baselineId) {
      throw new HttpError(400, "currentId and baselineId query parameters are required.");
    }

    const [curRes, baseRes, baseTasksRes] = await Promise.all([
      pool.query(
        `SELECT id, title, meeting_date AS date, decisions_json AS decisions,
                unresolved_issues_json AS "unresolvedIssues", postponed_items_json AS "postponedItems"
         FROM meetings WHERE id = $1 AND company_id = $2 LIMIT 1`,
        [String(currentId), req.companyId]
      ),
      pool.query(
        `SELECT id, title, meeting_date AS date, decisions_json AS decisions,
                unresolved_issues_json AS "unresolvedIssues", postponed_items_json AS "postponedItems"
         FROM meetings WHERE id = $1 AND company_id = $2 LIMIT 1`,
        [String(baselineId), req.companyId]
      ),
      pool.query(
        `SELECT title, assignee_name AS assignee, status, deadline_at AS "deadlineAt"
         FROM action_items WHERE meeting_id = $1 AND company_id = $2`,
        [String(baselineId), req.companyId]
      ),
    ]);

    const current = curRes.rows[0];
    const baseline = baseRes.rows[0];
    if (!current || !baseline) {
      throw new HttpError(404, "One or both meetings were not found.");
    }

    const baseTasks = baseTasksRes.rows;
    const baseIssues = baseline.unresolvedIssues || [];
    const curIssues = current.unresolvedIssues || [];
    const repeatedDiscussions = baseIssues.filter((issue) =>
      curIssues.some((cur) => cur.toLowerCase().includes(issue.slice(0, 12).toLowerCase()))
    );

    res.json({
      continuity: {
        currentMeeting: { id: current.id, title: current.title, date: current.date },
        baselineMeeting: { id: baseline.id, title: baseline.title, date: baseline.date },
        previouslyAgreedTasks: baseTasks.map((t) => `${t.title} (${t.assignee})`),
        completedTasks: baseTasks
          .filter((t) => t.status === "Completed")
          .map((t) => `${t.title} (${t.assignee})`),
        delayedTasks: baseTasks
          .filter((t) => t.status === "Overdue")
          .map((t) => `${t.title} (${t.assignee})`),
        unresolvedIssues: [...new Set([...baseIssues, ...curIssues])],
        changedDeadlines: current.postponedItems || [],
        newDecisions: current.decisions || [],
        repeatedDiscussions,
      },
    });
  } catch (err) {
    next(err);
  }
});

router.get("/search", async (req, res, next) => {
  try {
    const q = `%${String(req.query.q || "").trim()}%`;
    const { rows } = await pool.query(
      `SELECT m.id, m.title, m.project, m.meeting_date AS date,
              m.duration_minutes AS "durationMinutes",
              d.name AS department
       FROM meetings m
       LEFT JOIN departments d ON d.id = m.department_id
       LEFT JOIN transcripts tr ON tr.meeting_id = m.id
       LEFT JOIN meeting_summaries ms ON ms.meeting_id = m.id
       WHERE m.company_id = $1
         AND (
           m.title ILIKE $2
           OR m.project ILIKE $2
           OR COALESCE(tr.full_text, '') ILIKE $2
           OR COALESCE(ms.summary_json::text, '') ILIKE $2
         )
       ORDER BY m.meeting_date DESC
       LIMIT 30`,
      [req.companyId, q]
    );
    res.json({ results: rows });
  } catch (err) {
    next(err);
  }
});

export default router;
