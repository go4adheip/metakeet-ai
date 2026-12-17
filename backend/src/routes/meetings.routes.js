import { Router } from "express";
import { z } from "zod";
import { authenticate, requireRole } from "../middleware/auth.js";
import { HttpError } from "../middleware/errorHandler.js";
import { repository } from "../services/repository.js";

const router = Router();
router.use(authenticate);

const createMeetingSchema = z.object({
  title: z.string().min(2).max(200),
  department: z.string().max(80).optional(),
  project: z.string().max(120).optional(),
  date: z.string().optional(),
  durationMinutes: z.number().int().min(0).max(1440).optional(),
  status: z.string().max(50).optional(),
  source: z.string().max(80).optional(),
  participants: z.array(z.string()).optional(),
  decisions: z.array(z.string()).optional(),
});

router.get("/", async (req, res, next) => {
  try {
    const meetings = await repository.listMeetings(req.companyId);
    res.json({ meetings });
  } catch (err) {
    next(err);
  }
});

router.get("/:id", async (req, res, next) => {
  try {
    const meeting = await repository.getMeetingById(req.companyId, req.params.id);
    if (!meeting) throw new HttpError(404, "Meeting not found");
    res.json({ meeting });
  } catch (err) {
    next(err);
  }
});

router.post("/", async (req, res, next) => {
  try {
    const payload = createMeetingSchema.parse(req.body);
    const meeting = await repository.createMeeting(
      req.companyId,
      req.user.id,
      payload
    );

    await repository.createAuditLog(req.companyId, {
      userId: req.user.id,
      actorName: req.user.name,
      actorRole: req.user.role,
      action: "MEETING_CREATED",
      target: meeting.title,
      detail: `Duration: ${meeting.durationMinutes} min`,
      ipAddress: req.ip,
    });

    res.status(201).json({ meeting });
  } catch (err) {
    next(err);
  }
});

router.put("/:id/summary", async (req, res, next) => {
  try {
    const summarySchema = z.record(z.any());
    const summaryJson = summarySchema.parse(req.body);
    const summary = await repository.upsertSummary(
      req.companyId,
      req.params.id,
      summaryJson
    );
    if (!summary) throw new HttpError(404, "Meeting not found");

    await repository.createAuditLog(req.companyId, {
      userId: req.user.id,
      actorName: req.user.name,
      actorRole: req.user.role,
      action: "SUMMARY_SAVED",
      target: req.params.id,
      detail: "Updated structured AI summary",
      ipAddress: req.ip,
    });

    res.json({ summary });
  } catch (err) {
    next(err);
  }
});

router.delete(
  "/:id",
  requireRole(["Super Admin", "Company Admin", "Manager"]),
  async (req, res, next) => {
    try {
      const deleted = await repository.deleteMeeting(req.companyId, req.params.id);
      if (!deleted) throw new HttpError(404, "Meeting not found");

      await repository.createAuditLog(req.companyId, {
        userId: req.user.id,
        actorName: req.user.name,
        actorRole: req.user.role,
        action: "MEETING_DELETED",
        target: req.params.id,
        detail: "Removed meeting record",
        ipAddress: req.ip,
      });

      res.json({ deleted: true });
    } catch (err) {
      next(err);
    }
  }
);

export default router;
