import { Router } from "express";
import { authenticate } from "../../middleware/auth.js";
import { repository } from "../../services/repository.js";

/**
 * Commitment Tracking Module.
 * Connects directly to the existing action_items repository to surface
 * accountability metrics, overdue tasks, and employee completion health.
 */
const router = Router();
router.use(authenticate);

router.get("/summary", async (req, res, next) => {
  try {
    const actionItems = await repository.listActionItems(req.companyId);
    const total = actionItems.length;
    const completed = actionItems.filter((t) => t.status === "Completed").length;
    const overdue = actionItems.filter((t) => t.status === "Overdue").length;
    const pending = actionItems.filter(
      (t) => t.status === "Pending" || t.status === "In Progress"
    ).length;

    const byEmployee = {};
    const byDepartment = {};

    for (const item of actionItems) {
      const owner = item.assignee || "Not specified";
      if (!byEmployee[owner]) {
        byEmployee[owner] = { assignee: owner, total: 0, completed: 0, overdue: 0 };
      }
      byEmployee[owner].total += 1;
      if (item.status === "Completed") byEmployee[owner].completed += 1;
      if (item.status === "Overdue") byEmployee[owner].overdue += 1;

      const dept = item.department || "Operations";
      if (!byDepartment[dept]) {
        byDepartment[dept] = { department: dept, total: 0, completed: 0, overdue: 0 };
      }
      byDepartment[dept].total += 1;
      if (item.status === "Completed") byDepartment[dept].completed += 1;
      if (item.status === "Overdue") byDepartment[dept].overdue += 1;
    }

    res.json({
      totals: {
        total,
        completed,
        pending,
        overdue,
        completionRatePct: total > 0 ? Math.round((completed / total) * 100) : 0,
      },
      byEmployee: Object.values(byEmployee),
      byDepartment: Object.values(byDepartment),
    });
  } catch (err) {
    next(err);
  }
});

export default router;
