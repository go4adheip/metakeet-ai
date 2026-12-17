import { Router } from "express";
import { z } from "zod";
import { authenticate, requireRole } from "../middleware/auth.js";
import { HttpError } from "../middleware/errorHandler.js";
import { repository } from "../services/repository.js";

const router = Router();
router.use(authenticate);

const companyPatchSchema = z.object({
  name: z.string().min(2).max(120).optional(),
  domain: z.string().min(3).max(100).optional(),
  industry: z.string().max(120).optional(),
  settings: z.record(z.any()).optional(),
});

const departmentSchema = z.object({
  name: z.string().min(2).max(80),
  lead: z.string().max(100).optional(),
});

const inviteUserSchema = z.object({
  name: z.string().min(2).max(100),
  email: z.string().email(),
  role: z.enum(["Super Admin", "Company Admin", "Manager", "Employee"]),
  title: z.string().max(100).optional(),
  department: z.string().max(80).optional(),
  password: z.string().min(8).optional(),
});

const rolePatchSchema = z.object({
  role: z.enum(["Super Admin", "Company Admin", "Manager", "Employee"]),
});

router.get("/", async (req, res, next) => {
  try {
    const company = await repository.getCompany(req.companyId);
    const departments = await repository.listDepartments(req.companyId);
    const users = await repository.listUsers(req.companyId);
    res.json({ company, departments, users });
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
      const updated = await repository.updateCompany(req.companyId, patch);
      if (!updated) throw new HttpError(404, "Company not found");

      await repository.createAuditLog(req.companyId, {
        userId: req.user.id,
        actorName: req.user.name,
        actorRole: req.user.role,
        action: "COMPANY_UPDATED",
        target: updated.name,
        detail: "Updated company settings",
        ipAddress: req.ip,
      });

      res.json({ company: updated });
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
      const department = await repository.createDepartment(req.companyId, data);
      res.status(201).json({ department });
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
      const data = inviteUserSchema.parse(req.body);
      const user = await repository.createUser(req.companyId, data);

      await repository.createAuditLog(req.companyId, {
        userId: req.user.id,
        actorName: req.user.name,
        actorRole: req.user.role,
        action: "EMPLOYEE_CREATED",
        target: user.email,
        detail: `Role: ${user.role}`,
        ipAddress: req.ip,
      });

      res.status(201).json({ user });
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
      const { role } = rolePatchSchema.parse(req.body);
      const user = await repository.updateUserRole(
        req.companyId,
        req.params.userId,
        role
      );
      if (!user) throw new HttpError(404, "User not found in your company");
      res.json({ user });
    } catch (err) {
      next(err);
    }
  }
);

router.get(
  "/audit-logs",
  requireRole(["Super Admin", "Company Admin", "Manager"]),
  async (req, res, next) => {
    try {
      const logs = await repository.listAuditLogs(req.companyId);
      res.json({ auditLogs: logs });
    } catch (err) {
      next(err);
    }
  }
);

router.get(
  "/security-overview",
  requireRole(["Super Admin", "Company Admin", "Manager"]),
  async (req, res, next) => {
    try {
      const company = await repository.getCompany(req.companyId);
      const logs = await repository.listAuditLogs(req.companyId);
      const integrations = await repository.listIntegrations(req.companyId);
      const recordings = await repository.listRecordings(req.companyId);

      res.json({
        companyId: req.companyId,
        tenantIsolation: "strict-company-id-scoping",
        passwordHashing: "bcrypt",
        oauthTokenEncryption: "AES-256-GCM",
        retentionDays: company?.settings?.retentionDays || 90,
        connectedIntegrations: integrations.filter((i) => i.status === "Connected").length,
        storedRecordings: recordings.length,
        auditLogCount: logs.length,
      });
    } catch (err) {
      next(err);
    }
  }
);

export default router;
