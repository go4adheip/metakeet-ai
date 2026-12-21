import { Router } from "express";
import { z } from "zod";
import { env } from "../../config/env.js";
import { pool } from "../../db/pool.js";
import { authenticate } from "../../middleware/auth.js";
import { HttpError } from "../../middleware/errorHandler.js";
import { resolveMeetingSenderIdentity } from "../../services/meetingProcessing.service.js";

const router = Router();
router.use(authenticate);

const composeSchema = z.object({
  mode: z.enum(["follow_up_email", "executive_brief", "meeting_minutes"]),
  meetingId: z.string().uuid(),
});

router.post("/compose", async (req, res, next) => {
  try {
    const { mode, meetingId } = composeSchema.parse(req.body);

    const [mtgRes, sumRes, taskRes] = await Promise.all([
      pool.query(
        `SELECT id, title, meeting_date AS date FROM meetings WHERE id = $1 AND company_id = $2 LIMIT 1`,
        [meetingId, req.companyId]
      ),
      pool.query(
        `SELECT summary_json AS summary FROM meeting_summaries WHERE meeting_id = $1 AND company_id = $2 LIMIT 1`,
        [meetingId, req.companyId]
      ),
      pool.query(
        `SELECT title, assignee_name AS assignee, deadline_at AS "deadlineAt", status
         FROM action_items WHERE meeting_id = $1 AND company_id = $2`,
        [meetingId, req.companyId]
      ),
    ]);

    const meeting = mtgRes.rows[0];
    if (!meeting) throw new HttpError(404, "Meeting not found.");

    const summary = sumRes.rows[0]?.summary || {};
    const tasks = taskRes.rows;

    const sender = await resolveMeetingSenderIdentity({
      companyId: req.companyId,
      userId: req.user?.id || null,
      meetingId: meeting.id,
      senderName: req.user?.name || "",
    });

    if (env.llmApiUrl) {
      const llmEndpoint =
        env.llmProvider === "ollama" && !/\/v1$/i.test(env.llmApiUrl)
          ? `${env.llmApiUrl}/v1/chat/completions`
          : `${env.llmApiUrl}/chat/completions`;
      const llmRes = await fetch(llmEndpoint, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(env.llmApiKey ? { Authorization: `Bearer ${env.llmApiKey}` } : {}),
        },
        body: JSON.stringify({
          model: env.llmModel,
          temperature: 0.2,
          messages: [
            {
              role: "user",
              content: `Draft a professional ${mode} using ONLY these verified database records (do not invent details). Sign off as:\nRegards,\n${sender.name}\n\nMeeting: ${meeting.title}\nSummary: ${JSON.stringify(summary)}\nAction Items: ${JSON.stringify(tasks)}`,
            },
          ],
        }),
        signal: AbortSignal.timeout(env.llmTimeoutMs),
      });
      if (llmRes.ok) {
        const data = await llmRes.json();
        const text = data?.choices?.[0]?.message?.content;
        if (text) {
          return res.json({
            provider: env.llmProvider,
            subject: `${meeting.title} — ${mode.replace(/_/g, " ")}`,
            content: text,
          });
        }
      }
    }

    // Factual database-backed formatting when LLM_API_URL is unconfigured
    const keyPoints = (summary.keyPoints || []).length
      ? summary.keyPoints.map((p) => `- ${p}`).join("\n")
      : "- No summary points recorded yet.";

    const actionLines = tasks.length
      ? tasks
          .map(
            (t) =>
              `${t.assignee}:\n- ${t.title}\n- Deadline: ${
                t.deadlineAt ? new Date(t.deadlineAt).toLocaleDateString() : "Needs confirmation"
              }`
          )
          .join("\n\n")
      : "- No action items recorded for this meeting.";

    const subject =
      mode === "executive_brief"
        ? `Executive Brief: ${meeting.title}`
        : mode === "meeting_minutes"
        ? `Meeting Minutes: ${meeting.title}`
        : `Meeting Summary and Agreed Action Items — ${meeting.title}`;

    const content = `Dear Team,\n\nSummary for ${meeting.title}:\n\nKey Discussion Points:\n${keyPoints}\n\nAgreed Action Items:\n\n${actionLines}\n\nRegards,\n${sender.name}`;

    res.json({
      provider: "database-template",
      subject,
      content,
    });
  } catch (err) {
    next(err);
  }
});

export default router;
