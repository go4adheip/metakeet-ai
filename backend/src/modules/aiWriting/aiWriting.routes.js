import { Router } from "express";
import { z } from "zod";
import { authenticate } from "../../middleware/auth.js";

/**
 * Independent AI Writing Module.
 * Generates follow-up emails, executive briefs, and meeting minutes drafts
 * without coupling directly to email transport or meeting storage.
 */
const router = Router();
router.use(authenticate);

const composeSchema = z.object({
  mode: z.enum(["follow_up_email", "executive_brief", "meeting_minutes"]),
  meetingTitle: z.string().min(2).max(200),
  keyPoints: z.array(z.string()).default([]),
  actionItems: z
    .array(
      z.object({
        task: z.string(),
        owner: z.string().optional(),
        deadline: z.string().optional(),
      })
    )
    .default([]),
  nextSteps: z.array(z.string()).default([]),
  signature: z.string().default("Regards,\nMETAKEET AI"),
});

router.post("/compose", (req, res, next) => {
  try {
    const data = composeSchema.parse(req.body);

    const pointsBlock = data.keyPoints.length
      ? data.keyPoints.map((p) => `- ${p}`).join("\n")
      : "- Discussion summary pending confirmation.";

    const actionsBlock = data.actionItems.length
      ? data.actionItems
          .map(
            (a) =>
              `${a.owner || "Not specified"}:\n- ${a.task}\n- Deadline: ${
                a.deadline || "Needs confirmation"
              }`
          )
          .join("\n\n")
      : "- No action items specified.";

    const nextStepsBlock = data.nextSteps.length
      ? data.nextSteps.map((n) => `- ${n}`).join("\n")
      : "- Confirm next review schedule.";

    if (data.mode === "executive_brief") {
      return res.json({
        mode: data.mode,
        subject: `Executive Brief: ${data.meetingTitle}`,
        content: `EXECUTIVE BRIEF — ${data.meetingTitle}\n\nHighlights:\n${pointsBlock}\n\nKey Commitments:\n${actionsBlock}\n\nNext Steps:\n${nextStepsBlock}`,
      });
    }

    if (data.mode === "meeting_minutes") {
      return res.json({
        mode: data.mode,
        subject: `Minutes of Meeting: ${data.meetingTitle}`,
        content: `MINUTES OF MEETING: ${data.meetingTitle}\n\n1. Key Discussions\n${pointsBlock}\n\n2. Assigned Action Items\n${actionsBlock}\n\n3. Next Steps\n${nextStepsBlock}`,
      });
    }

    return res.json({
      mode: data.mode,
      subject: `Meeting Summary and Agreed Action Items — ${data.meetingTitle}`,
      content: `Dear Team,\n\nThank you for attending today's ${data.meetingTitle}.\n\nKey Discussion Points:\n${pointsBlock}\n\nAgreed Action Items:\n\n${actionsBlock}\n\nNext Steps:\n${nextStepsBlock}\n\n${data.signature}`,
    });
  } catch (err) {
    next(err);
  }
});

export default router;
