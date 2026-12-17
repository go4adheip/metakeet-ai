import { Router } from "express";
import { z } from "zod";
import { authenticate, requireRole } from "../middleware/auth.js";
import { HttpError } from "../middleware/errorHandler.js";
import { repository } from "../services/repository.js";

const router = Router();
router.use(authenticate);

const createEmailSchema = z.object({
  meetingId: z.string().optional().nullable(),
  meetingTitle: z.string().max(200).optional(),
  subject: z.string().min(2).max(240),
  body: z.string().min(5),
  recipients: z.array(z.string().email()).min(1),
});

const sendEmailSchema = z.object({
  provider: z.enum(["Gmail", "Outlook"]),
  explicitApproval: z.literal(true, {
    errorMap: () => ({
      message: "Explicit user approval is required before sending email.",
    }),
  }),
});

router.get("/emails", async (req, res, next) => {
  try {
    const emailDrafts = await repository.listEmailDrafts(req.companyId);
    res.json({ emailDrafts });
  } catch (err) {
    next(err);
  }
});

router.post("/emails", async (req, res, next) => {
  try {
    const payload = createEmailSchema.parse(req.body);
    const emailDraft = await repository.createEmailDraft(req.companyId, payload);
    res.status(201).json({ emailDraft });
  } catch (err) {
    next(err);
  }
});

// Enforces explicit approval + checks real OAuth connection before sending
router.post("/emails/:id/send", async (req, res, next) => {
  try {
    const { provider } = sendEmailSchema.parse(req.body);
    const integrations = await repository.listIntegrations(req.companyId);
    const providerKey = provider === "Gmail" ? "int_gmail" : "int_outlook";
    const integ = integrations.find((i) => i.id === providerKey);

    if (!integ || integ.status !== "Connected") {
      throw new HttpError(
        412,
        `${provider} OAuth integration is not connected. Complete authentication in Integrations first.`
      );
    }

    res.json({
      queued: true,
      provider,
      message: `Email approved for delivery via ${provider}.`,
    });
  } catch (err) {
    next(err);
  }
});

router.get("/integrations", async (req, res, next) => {
  try {
    const integrations = await repository.listIntegrations(req.companyId);
    res.json({ integrations });
  } catch (err) {
    next(err);
  }
});

router.put(
  "/integrations/:providerKey",
  requireRole(["Super Admin", "Company Admin"]),
  async (req, res, next) => {
    try {
      const configSchema = z.object({
        clientId: z.string().max(200).optional(),
        tenantId: z.string().max(200).optional(),
        redirectUri: z.string().max(300).optional(),
      });
      const config = configSchema.parse(req.body);
      const updated = await repository.updateIntegrationConfig(
        req.companyId,
        req.params.providerKey,
        config
      );
      if (!updated) throw new HttpError(404, "Integration provider not found");

      await repository.createAuditLog(req.companyId, {
        userId: req.user.id,
        actorName: req.user.name,
        actorRole: req.user.role,
        action: "INTEGRATION_CONFIGURED",
        target: updated.name,
        detail: "Saved OAuth client configuration (OAuth handshake pending)",
        ipAddress: req.ip,
      });

      res.json({ integration: updated });
    } catch (err) {
      next(err);
    }
  }
);

export default router;
