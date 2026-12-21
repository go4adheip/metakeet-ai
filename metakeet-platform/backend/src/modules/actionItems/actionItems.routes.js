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

router.get("/", async (req, res, next) => {
  try {
    const { rows } = await pool.query(
      `SELECT ai.id, ai.meeting_id AS "meetingId", m.title AS "meetingTitle",
              ai.assignee_name AS "assigneeName", ai.department_name AS "departmentName",
              ai.title, ai.description, ai.deadline_at AS "deadlineAt",
              ai.priority, ai.status, ai.created_at AS "createdAt"
       FROM action_items ai
       LEFT JOIN meetings m ON m.id = ai.meeting_id
       WHERE ai.company_id = $1
       ORDER BY ai.created_at DESC`,
      [req.companyId]
    );
    res.json({ actionItems: rows });
  } catch (err) {
    next(err);
  }
});

router.post("/", async (req, res, next) => {
  try {
    const data = createSchema.parse(req.body);
    if (data.meetingId) {
      const mRes = await pool.query(
        `SELECT id FROM meetings WHERE id = $1 AND company_id = $2 LIMIT 1`,
        [data.meetingId, req.companyId]
      );
      if (!mRes.rows[0]) throw new HttpError(404, "Referenced meeting not found in this company.");
    }
    const { rows } = await pool.query(
      `INSERT INTO action_items (company_id, meeting_id, assignee_name, department_name, title, description, deadline_at, priority, status)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
       RETURNING id, meeting_id AS "meetingId", assignee_name AS "assigneeName", department_name AS "departmentName",
                 title, description, deadline_at AS "deadlineAt", priority, status, created_at AS "createdAt"`,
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

    res.status(201).json({ actionItem: rows[0] });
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
    if (patch.meetingId) {
      const mRes = await pool.query(
        `SELECT id FROM meetings WHERE id = $1 AND company_id = $2 LIMIT 1`,
        [patch.meetingId, req.companyId]
      );
      if (!mRes.rows[0]) throw new HttpError(404, "Referenced meeting not found in this company.");
    }

    const { rows } = await pool.query(
      `UPDATE action_items
       SET title = $3, description = $4, assignee_name = $5, department_name = $6,
           deadline_at = $7, priority = $8, status = $9, updated_at = NOW()
       WHERE id = $1 AND company_id = $2
       RETURNING id, meeting_id AS "meetingId", assignee_name AS "assigneeName", department_name AS "departmentName",
                 title, description, deadline_at AS "deadlineAt", priority, status, created_at AS "createdAt"`,
      [
        req.params.id,
        req.companyId,
        patch.title ?? cur.title,
        patch.description ?? cur.description,
        patch.assigneeName ?? cur.assignee_name,
        patch.departmentName ?? cur.department_name,
        patch.deadlineAt !== undefined ? patch.deadlineAt : cur.deadline_at,
        patch.priority ?? cur.priority,
        patch.status ?? cur.status,
      ]
    );
    res.json({ actionItem: rows[0] });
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
