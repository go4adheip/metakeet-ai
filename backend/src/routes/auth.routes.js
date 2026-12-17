import { Router } from "express";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { authenticate, signAuthToken } from "../middleware/auth.js";
import { HttpError } from "../middleware/errorHandler.js";
import { repository } from "../services/repository.js";

const router = Router();

const registerSchema = z.object({
  companyName: z.string().min(2).max(120),
  domain: z.string().min(3).max(100),
  adminName: z.string().min(2).max(100),
  email: z.string().email(),
  password: z.string().min(8).max(100),
});

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

router.post("/register", async (req, res, next) => {
  try {
    const parsed = registerSchema.parse(req.body);
    const { company, user } = await repository.registerCompanyAndAdmin(parsed);
    const token = signAuthToken(user);

    await repository.createAuditLog(company.id, {
      userId: user.id,
      actorName: user.name,
      actorRole: user.role,
      action: "COMPANY_REGISTERED",
      target: company.name,
      detail: `Registered workspace and admin ${user.email}`,
      ipAddress: req.ip,
    });

    res.status(201).json({ token, user, company });
  } catch (err) {
    next(err);
  }
});

router.post("/login", async (req, res, next) => {
  try {
    const { email, password } = loginSchema.parse(req.body);
    const userRecord = await repository.findUserByEmail(email);

    if (!userRecord || !userRecord.passwordHash) {
      throw new HttpError(401, "Invalid email or password");
    }

    const valid = await bcrypt.compare(password, userRecord.passwordHash);
    if (!valid) {
      throw new HttpError(401, "Invalid email or password");
    }

    const { passwordHash: _ph, ...safeUser } = userRecord;
    void _ph;
    const company = await repository.getCompany(safeUser.companyId);
    const token = signAuthToken(safeUser);

    await repository.createAuditLog(safeUser.companyId, {
      userId: safeUser.id,
      actorName: safeUser.name,
      actorRole: safeUser.role,
      action: "USER_LOGIN",
      target: safeUser.email,
      detail: "Authenticated via email & password",
      ipAddress: req.ip,
    });

    res.json({ token, user: safeUser, company });
  } catch (err) {
    next(err);
  }
});

router.post("/demo-login", async (req, res, next) => {
  try {
    const email = req.body?.email || "aarav.sharma@vervecloud.in";
    const userRecord = await repository.findUserByEmail(email);
    if (!userRecord) {
      throw new HttpError(404, "Demo account not found");
    }
    const { passwordHash: _ph, ...safeUser } = userRecord;
    void _ph;
    const company = await repository.getCompany(safeUser.companyId);
    const token = signAuthToken(safeUser);
    res.json({
      demoMode: true,
      token,
      user: safeUser,
      company,
    });
  } catch (err) {
    next(err);
  }
});

router.get("/me", authenticate, async (req, res, next) => {
  try {
    const user = await repository.findUserById(req.user.id, req.companyId);
    const company = await repository.getCompany(req.companyId);
    if (!user) throw new HttpError(404, "User not found");
    res.json({ user, company });
  } catch (err) {
    next(err);
  }
});

export default router;
