import { Router } from "express";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { pool } from "../../db/pool.js";
import { authenticate, requireRole } from "../../middleware/auth.js";
import { HttpError } from "../../middleware/errorHandler.js";
import { writeAuditLog } from "../../services/audit.js";
import { scheduleFifoCleanup } from "../../services/recordingCleanup.service.js";
import {
  buildFreeUnlimitedSubscription,
  withCompanySubscription,
} from "../../services/subscription.js";

const router = Router();
router.use(authenticate);

const companyPatchSchema = z.object({
  name: z.string().min(2).max(120).optional(),
  domain: z.string().min(3).max(100).optional(),
  industry: z.string().max(100).optional(),
  microsoftTenantId: z.string().max(120).optional(),
  retentionDays: z.number().int().min(7).max(3650).optional(),
  maxStoredRecordings: z.number().int().min(1).max(1000).optional(),
  settings: z.record(z.any()).optional(),
});

const departmentSchema = z.object({
  name: z.string().min(2).max(80),
  leadName: z.string().max(100).optional(),
});

const createUserSchema = z.object({
  name: z.string().min(2).max(100),
  email: z.string().email(),
  password: z.string().min(8).max(128),
  role: z.enum(["Super Admin", "Company Admin", "Manager", "Employee"]),
  title: z.string().max(100).optional(),
  departmentId: z.string().uuid().optional().nullable(),
});

router.get("/", async (req, res, next) => {
  try {
    const [compRes, deptRes, usersRes] = await Promise.all([
      pool.query(
        `SELECT id, name, domain, industry, microsoft_tenant_id AS "microsoftTenantId",
                retention_days AS "retentionDays", settings_json AS settings
         FROM companies WHERE id = $1 LIMIT 1`,
        [req.companyId]
      ),
      pool.query(
        `SELECT id, name, lead_name AS "leadName", created_at AS "createdAt"
         FROM departments WHERE company_id = $1 ORDER BY name ASC`,
        [req.companyId]
      ),
      pool.query(
        `SELECT u.id, u.name, u.email, u.role, u.title, u.status,
                u.department_id AS "departmentId", d.name AS "departmentName"
         FROM users u
         LEFT JOIN departments d ON d.id = u.department_id
         WHERE u.company_id = $1
         ORDER BY u.created_at ASC`,
        [req.companyId]
      ),
    ]);

    res.json({
      company: withCompanySubscription(compRes.rows[0]),
      subscription: buildFreeUnlimitedSubscription(compRes.rows[0]),
      departments: deptRes.rows,
      users: usersRes.rows,
    });
  } catch (err) {
    next(err);
  }
});

router.patch(
  "/",
  requireRole(["Super Admin", "Company Admin"]),
  async (req, res, next) => {
    try {
      const patch = companyPatchSchema.parse(req.body);
      const curRes = await pool.query(
        `SELECT * FROM companies WHERE id = $1 LIMIT 1`,
        [req.companyId]
      );
      const cur = curRes.rows[0];
      if (!cur) throw new HttpError(404, "Company not found.");

      const nextSettings = {
        ...(cur.settings_json || {}),
        ...(patch.settings || {}),
      };
      if (patch.maxStoredRecordings != null) {
        nextSettings.maxStoredRecordings = patch.maxStoredRecordings;
      } else if (nextSettings.maxStoredRecordings != null) {
        const parsedLimit = Number(nextSettings.maxStoredRecordings);
        if (!Number.isFinite(parsedLimit) || parsedLimit < 1) {
          throw new HttpError(400, "maxStoredRecordings must be at least 1.");
        }
        nextSettings.maxStoredRecordings = Math.min(1000, Math.floor(parsedLimit));
      }

      const { rows } = await pool.query(
        `UPDATE companies
         SET name = $2, domain = $3, industry = $4, microsoft_tenant_id = $5,
             retention_days = $6, settings_json = $7, updated_at = NOW()
         WHERE id = $1
         RETURNING id, name, domain, industry, microsoft_tenant_id AS "microsoftTenantId",
                   retention_days AS "retentionDays", settings_json AS settings`,
        [
          req.companyId,
          patch.name ?? cur.name,
          patch.domain ?? cur.domain,
          patch.industry ?? cur.industry,
          patch.microsoftTenantId ?? cur.microsoft_tenant_id,
          patch.retentionDays ?? cur.retention_days,
          JSON.stringify(nextSettings),
        ]
      );

      scheduleFifoCleanup(req.companyId);

      await writeAuditLog({
        companyId: req.companyId,
        userId: req.user.id,
        actorName: req.user.name,
        actorRole: req.user.role,
        action: "COMPANY_SETTINGS_UPDATED",
        target: rows[0].name,
        ipAddress: req.ip,
      });

      res.json({ company: withCompanySubscription(rows[0]) });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  "/departments",
  requireRole(["Super Admin", "Company Admin", "Manager"]),
  async (req, res, next) => {
    try {
      const data = departmentSchema.parse(req.body);
      const { rows } = await pool.query(
        `INSERT INTO departments (company_id, name, lead_name)
         VALUES ($1,$2,$3)
         RETURNING id, name, lead_name AS "leadName", created_at AS "createdAt"`,
        [req.companyId, data.name.trim(), data.leadName || ""]
      );
      res.status(201).json({ department: rows[0] });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  "/users",
  requireRole(["Super Admin", "Company Admin"]),
  async (req, res, next) => {
    try {
      const data = createUserSchema.parse(req.body);
      const passwordHash = await bcrypt.hash(data.password, 12);
      const { rows } = await pool.query(
        `INSERT INTO users (company_id, department_id, name, email, password_hash, role, title)
         VALUES ($1,$2,$3,$4,$5,$6,$7)
         RETURNING id, name, email, role, title, status, department_id AS "departmentId"`,
        [
          req.companyId,
          data.departmentId || null,
          data.name.trim(),
          data.email.trim().toLowerCase(),
          passwordHash,
          data.role,
          data.title || "",
        ]
      );

      await writeAuditLog({
        companyId: req.companyId,
        userId: req.user.id,
        actorName: req.user.name,
        actorRole: req.user.role,
        action: "USER_CREATED",
        target: rows[0].email,
        detail: `Role: ${rows[0].role}`,
        ipAddress: req.ip,
      });

      res.status(201).json({ user: rows[0] });
    } catch (err) {
      next(err);
    }
  }
);

router.patch(
  "/users/:userId/role",
  requireRole(["Super Admin", "Company Admin"]),
  async (req, res, next) => {
    try {
      const { role } = z
        .object({
          role: z.enum(["Super Admin", "Company Admin", "Manager", "Employee"]),
        })
        .parse(req.body);

      const { rows } = await pool.query(
        `UPDATE users SET role = $3, updated_at = NOW()
         WHERE id = $1 AND company_id = $2
         RETURNING id, name, email, role, title, status`,
        [req.params.userId, req.companyId, role]
      );
      if (!rows[0]) throw new HttpError(404, "User not found in your company.");
      res.json({ user: rows[0] });
    } catch (err) {
      next(err);
    }
  }
);

router.get("/subscription", async (req, res, next) => {
  try {
    const { rows } = await pool.query(
      `SELECT id, name, domain FROM companies WHERE id = $1 LIMIT 1`,
      [req.companyId]
    );
    if (!rows[0]) throw new HttpError(404, "Company not found.");
    res.json({
      companyId: rows[0].id,
      companyName: rows[0].name,
      subscription: buildFreeUnlimitedSubscription(rows[0]),
    });
  } catch (err) {
    next(err);
  }
});

router.get(
  "/audit-logs",
  requireRole(["Super Admin", "Company Admin", "Manager"]),
  async (req, res, next) => {
    try {
      const { rows } = await pool.query(
        `SELECT id, actor_name AS actor, actor_role AS role, action, target, detail, created_at AS timestamp
         FROM audit_logs
         WHERE company_id = $1
         ORDER BY created_at DESC
         LIMIT 100`,
        [req.companyId]
      );
      res.json({ auditLogs: rows });
    } catch (err) {
      next(err);
    }
  }
);

export default router;
