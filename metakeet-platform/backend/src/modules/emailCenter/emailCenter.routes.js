import { Router } from "express";
import { z } from "zod";
import { pool } from "../../db/pool.js";
import { authenticate } from "../../middleware/auth.js";
import { HttpError } from "../../middleware/errorHandler.js";
import { writeAuditLog } from "../../services/audit.js";
import { decryptToken } from "../../services/tokenCrypto.js";

const router = Router();
router.use(authenticate);

const draftSchema = z.object({
  meetingId: z.string().uuid().optional().nullable(),
  subject: z.string().min(2).max(240),
  body: z.string().min(5),
  recipients: z.array(z.string().email()).default([]),
});

const sendSchema = z.object({
  provider: z.enum(["Gmail", "Outlook"]),
  explicitApproval: z.literal(true),
});

router.get("/drafts", async (req, res, next) => {
  try {
    const { rows } = await pool.query(
      `SELECT ed.id, ed.meeting_id AS "meetingId", m.title AS "meetingTitle",
              ed.subject, ed.body, ed.recipients_json AS recipients,
              ed.status, ed.provider, ed.sent_at AS "sentAt", ed.updated_at AS "updatedAt"
       FROM email_drafts ed
       LEFT JOIN meetings m ON m.id = ed.meeting_id
       WHERE ed.company_id = $1
       ORDER BY ed.updated_at DESC`,
      [req.companyId]
    );
    res.json({ drafts: rows });
  } catch (err) {
    next(err);
  }
});

router.post("/drafts", async (req, res, next) => {
  try {
    const data = draftSchema.parse(req.body);
    const { rows } = await pool.query(
      `INSERT INTO email_drafts (company_id, meeting_id, created_by_user_id, subject, body, recipients_json)
       VALUES ($1,$2,$3,$4,$5,$6)
       RETURNING id, meeting_id AS "meetingId", subject, body, recipients_json AS recipients, status, provider, updated_at AS "updatedAt"`,
      [
        req.companyId,
        data.meetingId || null,
        req.user.id,
        data.subject,
        data.body,
        JSON.stringify(data.recipients),
      ]
    );
    res.status(201).json({ draft: rows[0] });
  } catch (err) {
    next(err);
  }
});

router.patch("/drafts/:id", async (req, res, next) => {
  try {
    const data = draftSchema.partial().parse(req.body);
    const curRes = await pool.query(
      `SELECT * FROM email_drafts WHERE id = $1 AND company_id = $2 LIMIT 1`,
      [req.params.id, req.companyId]
    );
    const cur = curRes.rows[0];
    if (!cur) throw new HttpError(404, "Email draft not found.");

    const { rows } = await pool.query(
      `UPDATE email_drafts
       SET subject = $3, body = $4, recipients_json = $5, updated_at = NOW()
       WHERE id = $1 AND company_id = $2
       RETURNING id, meeting_id AS "meetingId", subject, body, recipients_json AS recipients, status, provider, updated_at AS "updatedAt"`,
      [
        req.params.id,
        req.companyId,
        data.subject ?? cur.subject,
        data.body ?? cur.body,
        JSON.stringify(data.recipients ?? cur.recipients_json),
      ]
    );
    res.json({ draft: rows[0] });
  } catch (err) {
    next(err);
  }
});

router.post("/drafts/:id/send", async (req, res, next) => {
  try {
    const { provider } = sendSchema.parse(req.body);
    const draftRes = await pool.query(
      `SELECT id, subject, body, recipients_json AS recipients
       FROM email_drafts WHERE id = $1 AND company_id = $2 LIMIT 1`,
      [req.params.id, req.companyId]
    );
    const draft = draftRes.rows[0];
    if (!draft) throw new HttpError(404, "Email draft not found.");
    if (!draft.recipients?.length) {
      throw new HttpError(400, "Add at least one recipient before sending.");
    }

    const providerKey = provider === "Gmail" ? "int_gmail" : "int_outlook";
    const intRes = await pool.query(
      `SELECT status, token_encrypted AS "tokenEncrypted"
       FROM integrations WHERE company_id = $1 AND provider_key = $2 LIMIT 1`,
      [req.companyId, providerKey]
    );
    const integ = intRes.rows[0];
    if (!integ || integ.status !== "Connected" || !integ.tokenEncrypted) {
      throw new HttpError(
        412,
        `${provider} OAuth is not connected. Complete OAuth authentication under Integrations first.`
      );
    }

    const tokenData = decryptToken(integ.tokenEncrypted);
    if (!tokenData?.access_token) {
      throw new HttpError(412, `Stored OAuth token for ${provider} is invalid.`);
    }

    if (provider === "Outlook") {
      const mailRes = await fetch("https://graph.microsoft.com/v1.0/me/sendMail", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${tokenData.access_token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          message: {
            subject: draft.subject,
            body: { contentType: "Text", content: draft.body },
            toRecipients: draft.recipients.map((address) => ({
              emailAddress: { address },
            })),
          },
          saveToSentItems: true,
        }),
      });
      if (!mailRes.ok) {
        throw new HttpError(502, `Microsoft Graph sendMail failed (${mailRes.status})`);
      }
    } else {
      const rawMime = [
        `To: ${draft.recipients.join(", ")}`,
        `Subject: ${draft.subject}`,
        "Content-Type: text/plain; charset=utf-8",
        "",
        draft.body,
      ].join("\r\n");
      const raw = Buffer.from(rawMime, "utf8").toString("base64url");
      const gmailRes = await fetch(
        "https://gmail.googleapis.com/gmail/v1/users/me/messages/send",
        {
          method: "POST",
          headers: {
            Authorization: `Bearer ${tokenData.access_token}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ raw }),
        }
      );
      if (!gmailRes.ok) {
        throw new HttpError(502, `Gmail API send failed (${gmailRes.status})`);
      }
    }

    const updated = await pool.query(
      `UPDATE email_drafts
       SET status = $3, provider = $4, approved_by_user_id = $5, sent_at = NOW(), updated_at = NOW()
       WHERE id = $1 AND company_id = $2
       RETURNING id, status, provider, sent_at AS "sentAt"`,
      [req.params.id, req.companyId, `Sent via ${provider}`, provider, req.user.id]
    );

    await writeAuditLog({
      companyId: req.companyId,
      userId: req.user.id,
      actorName: req.user.name,
      actorRole: req.user.role,
      action: "EMAIL_SENT",
      target: draft.subject,
      detail: `Delivered via ${provider} to ${draft.recipients.length} recipient(s)`,
      ipAddress: req.ip,
    });

    res.json({ delivered: true, draft: updated.rows[0] });
  } catch (err) {
    next(err);
  }
});

export default router;
