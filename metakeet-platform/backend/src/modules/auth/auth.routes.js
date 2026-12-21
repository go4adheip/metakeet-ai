import { Router } from "express";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { pool } from "../../db/pool.js";
import { authenticate, signToken } from "../../middleware/auth.js";
import { HttpError } from "../../middleware/errorHandler.js";
import { writeAuditLog } from "../../services/audit.js";
import { withCompanySubscription } from "../../services/subscription.js";

const router = Router();

const registerSchema = z.object({
  companyName: z.string().min(2).max(120),
  domain: z.string().min(3).max(100),
  industry: z.string().max(100).optional(),
  adminName: z.string().min(2).max(100),
  email: z.string().email(),
  password: z.string().min(8).max(128),
});

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

const DEFAULT_INTEGRATIONS = [
  ["int_teams", "Microsoft Teams (M365)", "Meetings & Side Panel", "Configuration Required"],
  ["int_m365", "Microsoft Entra ID (SSO)", "Tenant Identity", "Not Connected"],
  ["int_outlook", "Microsoft Outlook", "Email Delivery", "Not Connected"],
  ["int_gmail", "Gmail (Google Workspace)", "Email Delivery", "Not Connected"],
  ["int_gcal", "Google Calendar", "Calendar Sync", "Not Connected"],
];

router.post("/register", async (req, res, next) => {
  try {
    const input = registerSchema.parse(req.body);
    const passwordHash = await bcrypt.hash(input.password, 12);

    const client = await pool.connect();
    let company;
    let user;
    try {
      await client.query("BEGIN");
      const compRes = await client.query(
        `INSERT INTO companies (name, domain, industry)
         VALUES ($1,$2,$3)
         RETURNING id, name, domain, industry, microsoft_tenant_id AS "microsoftTenantId", retention_days AS "retentionDays", settings_json AS settings`,
        [input.companyName.trim(), input.domain.trim().toLowerCase(), input.industry || ""]
      );
      company = compRes.rows[0];

      const deptRes = await client.query(
        `INSERT INTO departments (company_id, name, lead_name)
         VALUES ($1, 'General', $2)
         RETURNING id`,
        [company.id, input.adminName.trim()]
      );

      const userRes = await client.query(
        `INSERT INTO users (company_id, department_id, name, email, password_hash, role, title)
         VALUES ($1,$2,$3,$4,$5,'Company Admin','Workspace Administrator')
         RETURNING id, company_id AS "companyId", name, email, role, title, status`,
        [
          company.id,
          deptRes.rows[0].id,
          input.adminName.trim(),
          input.email.trim().toLowerCase(),
          passwordHash,
        ]
      );
      user = userRes.rows[0];

      for (const [providerKey, name, category, status] of DEFAULT_INTEGRATIONS) {
        await client.query(
          `INSERT INTO integrations (company_id, provider_key, name, category, status)
           VALUES ($1,$2,$3,$4,$5)`,
          [company.id, providerKey, name, category, status]
        );
      }

      await client.query("COMMIT");
    } catch (err) {
      await client.query("ROLLBACK");
      throw err;
    } finally {
      client.release();
    }

    const token = signToken(user);
    await writeAuditLog({
      companyId: company.id,
      userId: user.id,
      actorName: user.name,
      actorRole: user.role,
      action: "WORKSPACE_REGISTERED",
      target: company.name,
      detail: `Created company workspace and Company Admin ${user.email}`,
      ipAddress: req.ip,
    });

    res.status(201).json({ token, user, company: withCompanySubscription(company) });
  } catch (err) {
    next(err);
  }
});

router.post("/login", async (req, res, next) => {
  try {
    const { email, password } = loginSchema.parse(req.body);
    const { rows } = await pool.query(
      `SELECT id, company_id AS "companyId", name, email, password_hash AS "passwordHash", role, title, status
       FROM users WHERE LOWER(email) = LOWER($1) LIMIT 1`,
      [email.trim()]
    );

    const record = rows[0];
    if (!record) throw new HttpError(401, "Invalid email or password.");
    if (record.status && record.status !== "Active") {
      throw new HttpError(403, "This account is inactive or suspended. Contact your workspace administrator.");
    }

    const match = await bcrypt.compare(password, record.passwordHash);
    if (!match) throw new HttpError(401, "Invalid email or password.");

    const { passwordHash: _ph, ...user } = record;
    void _ph;

    const compRes = await pool.query(
      `SELECT id, name, domain, industry, microsoft_tenant_id AS "microsoftTenantId", retention_days AS "retentionDays", settings_json AS settings
       FROM companies WHERE id = $1 LIMIT 1`,
      [user.companyId]
    );
    const company = compRes.rows[0];
    const token = signToken(user);

    await writeAuditLog({
      companyId: company.id,
      userId: user.id,
      actorName: user.name,
      actorRole: user.role,
      action: "USER_LOGIN",
      target: user.email,
      detail: "Authenticated via PostgreSQL credentials",
      ipAddress: req.ip,
    });

    res.json({ token, user, company: withCompanySubscription(company) });
  } catch (err) {
    next(err);
  }
});

router.get("/me", authenticate, async (req, res, next) => {
  try {
    const userRes = await pool.query(
      `SELECT id, company_id AS "companyId", name, email, role, title, status
       FROM users WHERE id = $1 AND company_id = $2 LIMIT 1`,
      [req.user.id, req.companyId]
    );
    if (!userRes.rows[0]) throw new HttpError(404, "User not found.");
    if (userRes.rows[0].status && userRes.rows[0].status !== "Active") {
      throw new HttpError(403, "This account is inactive or suspended.");
    }

    const compRes = await pool.query(
      `SELECT id, name, domain, industry, microsoft_tenant_id AS "microsoftTenantId", retention_days AS "retentionDays", settings_json AS settings
       FROM companies WHERE id = $1 LIMIT 1`,
      [req.companyId]
    );

    res.json({ user: userRes.rows[0], company: withCompanySubscription(compRes.rows[0]) });
  } catch (err) {
    next(err);
  }
});

export default router;
