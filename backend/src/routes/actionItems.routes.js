import { Router } from "express";
import { z } from "zod";
import { authenticate } from "../middleware/auth.js";
import { HttpError } from "../middleware/errorHandler.js";
import { repository } from "../services/repository.js";

const router = Router();
router.use(authenticate);

const createTaskSchema = z.object({
  title: z.string().min(2).max(240),
  description: z.string().max(1000).optional(),
  assignee: z.string().max(100).optional(),
  department: z.string().max(80).optional(),
  meetingId: z.string().optional().nullable(),
  meetingTitle: z.string().max(200).optional(),
  deadlineLabel: z.string().max(100).optional(),
  priority: z.enum(["High", "Medium", "Low"]).optional(),
  status: z.enum(["Pending", "In Progress", "Completed", "Overdue"]).optional(),
});

const patchTaskSchema = createTaskSchema.partial();

router.get("/", async (req, res, next) => {
  try {
    const actionItems = await repository.listActionItems(req.companyId);
    res.json({ actionItems });
  } catch (err) {
    next(err);
  }
});

router.post("/", async (req, res, next) => {
  try {
    const payload = createTaskSchema.parse(req.body);
    const actionItem = await repository.createActionItem(req.companyId, payload);
    res.status(201).json({ actionItem });
  } catch (err) {
    next(err);
  }
});

router.patch("/:id", async (req, res, next) => {
  try {
    const patch = patchTaskSchema.parse(req.body);
    const actionItem = await repository.updateActionItem(
      req.companyId,
      req.params.id,
      patch
    );
    if (!actionItem) throw new HttpError(404, "Action item not found");
    res.json({ actionItem });
  } catch (err) {
    next(err);
  }
});

router.delete("/:id", async (req, res, next) => {
  try {
    const deleted = await repository.deleteActionItem(
      req.companyId,
      req.params.id
    );
    if (!deleted) throw new HttpError(404, "Action item not found");
    res.json({ deleted: true });
  } catch (err) {
    next(err);
  }
});

export default router;
