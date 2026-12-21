import { Router } from "express";
import { z } from "zod";
import { pool } from "../../db/pool.js";
import { authenticate } from "../../middleware/auth.js";
import { HttpError } from "../../middleware/errorHandler.js";
import { writeAuditLog } from "../../services/audit.js";

const router = Router();
router.use(authenticate);

const createSchema = z.object({
  title: z.string().min(2).max(240),
  description: z.string().max(1000).optional(),
  assigneeName: z.string().max(100).default("Not specified"),
  departmentName: z.string().max(80).default(""),
  meetingId: z.string().uuid().optional().nullable(),
  deadlineAt: z.string().optional().nullable(),
  priority: z.enum(["High", "Medium", "Low"]).default("Medium"),
  status: z.enum(["Pending", "In Progress", "Completed", "Overdue", "Cancelled"]).default("Pending"),
});

const patchSchema = createSchema.partial();

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const VALID_STATUSES = new Set(["Pending", "In Progress", "Completed", "Overdue", "Cancelled"]);
const VALID_PRIORITIES = new Set(["High", "Medium", "Low"]);

router.get("/", async (req, res, next) => {
  try {
    const conditions = ["ai.company_id = $1"];
    const params = [req.companyId];

    const statusParam = String(req.query.status || "").trim();
    if (statusParam && VALID_STATUSES.has(statusParam)) {
      params.push(statusParam);
      conditions.push(`ai.status = $${params.length}`);
    }

    const priorityParam = String(req.query.priority || "").trim();
    if (priorityParam && VALID_PRIORITIES.has(priorityParam)) {
      params.push(priorityParam);
      conditions.push(`ai.priority = $${params.length}`);
    }

    const assigneeParam = String(req.query.assignee || "").trim();
    if (assigneeParam) {
      params.push(`%${assigneeParam}%`);
      conditions.push(`LOWER(ai.assignee_name) LIKE LOWER($${params.length})`);
    }

    const meetingIdParam = String(req.query.meetingId || "").trim();
    if (meetingIdParam) {
      if (!UUID_RE.test(meetingIdParam)) {
        throw new HttpError(400, "Invalid meetingId filter.");
      }
      params.push(meetingIdParam);
      conditions.push(`ai.meeting_id = $${params.length}`);
    }

    const qParam = String(req.query.q || "").trim();
    if (qParam) {
      params.push(`%${qParam}%`);
      conditions.push(
        `(LOWER(ai.title) LIKE LOWER($${params.length}) OR LOWER(COALESCE(ai.description, '')) LIKE LOWER($${params.length}) OR LOWER(ai.assignee_name) LIKE LOWER($${params.length}))`
      );
    }

    if (String(req.query.overdue || "") === "1" || String(req.query.overdue || "") === "true") {
      conditions.push(
        `(ai.status = 'Overdue' OR (ai.deadline_at IS NOT NULL AND ai.deadline_at < NOW() AND ai.status NOT IN ('Completed', 'Cancelled')))`
      );
    }

    const { rows } = await pool.query(
      `SELECT ai.id, ai.meeting_id AS "meetingId", m.title AS "meetingTitle",
              ai.assignee_name AS "assigneeName", ai.department_name AS "departmentName",
              ai.title, ai.description, ai.deadline_at AS "deadlineAt",
              ai.priority, ai.status, ai.created_at AS "createdAt",
              (ai.status = 'Overdue' OR (ai.deadline_at IS NOT NULL AND ai.deadline_at < NOW() AND ai.status NOT IN ('Completed', 'Cancelled'))) AS "isOverdue"
       FROM action_items ai
       LEFT JOIN meetings m ON m.id = ai.meeting_id
       WHERE ${conditions.join(" AND ")}
       ORDER BY ai.created_at DESC`,
      params
    );
    res.json({ actionItems: rows });
  } catch (err) {
    next(err);
  }
});

router.post("/", async (req, res, next) => {
  try {
    const data = createSchema.parse(req.body);
    let meetingTitle = null;
    if (data.meetingId) {
      const mRes = await pool.query(
        `SELECT id, title FROM meetings WHERE id = $1 AND company_id = $2 LIMIT 1`,
        [data.meetingId, req.companyId]
      );
      if (!mRes.rows[0]) throw new HttpError(404, "Referenced meeting not found in this company.");
      meetingTitle = mRes.rows[0].title;
    }
    const { rows } = await pool.query(
      `INSERT INTO action_items (company_id, meeting_id, assignee_name, department_name, title, description, deadline_at, priority, status)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
       RETURNING id, meeting_id AS "meetingId", assignee_name AS "assigneeName", department_name AS "departmentName",
                 title, description, deadline_at AS "deadlineAt", priority, status, created_at AS "createdAt",
                 (status = 'Overdue' OR (deadline_at IS NOT NULL AND deadline_at < NOW() AND status NOT IN ('Completed', 'Cancelled'))) AS "isOverdue"`,
      [
        req.companyId,
        data.meetingId || null,
        data.assigneeName,
        data.departmentName,
        data.title.trim(),
        data.description || "",
        data.deadlineAt || null,
        data.priority,
        data.status,
      ]
    );

    await writeAuditLog({
      companyId: req.companyId,
      userId: req.user.id,
      actorName: req.user.name,
      actorRole: req.user.role,
      action: "ACTION_ITEM_CREATED",
      target: data.title,
      detail: `Owner: ${data.assigneeName}`,
      ipAddress: req.ip,
    });

    res.status(201).json({ actionItem: { ...rows[0], meetingTitle } });
  } catch (err) {
    next(err);
  }
});

router.patch("/:id", async (req, res, next) => {
  try {
    const patch = patchSchema.parse(req.body);
    const existingRes = await pool.query(
      `SELECT * FROM action_items WHERE id = $1 AND company_id = $2 LIMIT 1`,
      [req.params.id, req.companyId]
    );
    const cur = existingRes.rows[0];
    if (!cur) throw new HttpError(404, "Action item not found.");
    const nextMeetingId = patch.meetingId !== undefined ? patch.meetingId : cur.meeting_id;
    let meetingTitle = null;
    if (nextMeetingId) {
      const mRes = await pool.query(
        `SELECT id, title FROM meetings WHERE id = $1 AND company_id = $2 LIMIT 1`,
        [nextMeetingId, req.companyId]
      );
      if (!mRes.rows[0]) throw new HttpError(404, "Referenced meeting not found in this company.");
      meetingTitle = mRes.rows[0].title;
    }

    const { rows } = await pool.query(
      `UPDATE action_items
       SET title = $3, description = $4, assignee_name = $5, department_name = $6,
           meeting_id = $7, deadline_at = $8, priority = $9, status = $10, updated_at = NOW()
       WHERE id = $1 AND company_id = $2
       RETURNING id, meeting_id AS "meetingId", assignee_name AS "assigneeName", department_name AS "departmentName",
                 title, description, deadline_at AS "deadlineAt", priority, status, created_at AS "createdAt",
                 (status = 'Overdue' OR (deadline_at IS NOT NULL AND deadline_at < NOW() AND status NOT IN ('Completed', 'Cancelled'))) AS "isOverdue"`,
      [
        req.params.id,
        req.companyId,
        patch.title ?? cur.title,
        patch.description ?? cur.description,
        patch.assigneeName ?? cur.assignee_name,
        patch.departmentName ?? cur.department_name,
        nextMeetingId || null,
        patch.deadlineAt !== undefined ? patch.deadlineAt : cur.deadline_at,
        patch.priority ?? cur.priority,
        patch.status ?? cur.status,
      ]
    );
    res.json({ actionItem: { ...rows[0], meetingTitle } });
  } catch (err) {
    next(err);
  }
});

router.delete("/:id", async (req, res, next) => {
  try {
    const { rowCount } = await pool.query(
      `DELETE FROM action_items WHERE id = $1 AND company_id = $2`,
      [req.params.id, req.companyId]
    );
    if (rowCount === 0) throw new HttpError(404, "Action item not found.");
    res.json({ deleted: true });
  } catch (err) {
    next(err);
  }
});

// Commitment Tracker aggregation connected directly to PostgreSQL action_items
router.get("/commitments/summary", async (req, res, next) => {
  try {
    const [totalsRes, byEmployeeRes] = await Promise.all([
      pool.query(
        `SELECT
           COUNT(*)::int AS total,
           COUNT(*) FILTER (WHERE status = 'Completed')::int AS completed,
           COUNT(*) FILTER (WHERE status IN ('Pending', 'In Progress'))::int AS pending,
           COUNT(*) FILTER (WHERE status = 'Overdue')::int AS overdue
         FROM action_items
         WHERE company_id = $1`,
        [req.companyId]
      ),
      pool.query(
        `SELECT assignee_name AS assignee,
                COUNT(*)::int AS total,
                COUNT(*) FILTER (WHERE status = 'Completed')::int AS completed,
                COUNT(*) FILTER (WHERE status = 'Overdue')::int AS overdue
         FROM action_items
         WHERE company_id = $1
         GROUP BY assignee_name
         ORDER BY total DESC`,
        [req.companyId]
      ),
    ]);

    const t = totalsRes.rows[0];
    res.json({
      totals: {
        ...t,
        completionRatePct: t.total > 0 ? Math.round((t.completed / t.total) * 100) : 0,
      },
      byEmployee: byEmployeeRes.rows,
    });
  } catch (err) {
    next(err);
  }
});

export default router;
