import { Router } from "express";
import { authenticate, requireRole } from "../../middleware/auth.js";
import { HttpError } from "../../middleware/errorHandler.js";
import { repository } from "../../services/repository.js";
import {
  encryptTokenPayload,
  exchangeGoogleCode,
  exchangeMicrosoftCode,
  getOAuthReadiness,
} from "./oauth.service.js";

const router = Router();

router.get("/oauth/:providerKey/authorize-url", authenticate, async (req, res, next) => {
  try {
    const integrations = await repository.listIntegrations(req.companyId);
    const existing = integrations.find((i) => i.id === req.params.providerKey);
    if (!existing) throw new HttpError(404, "Integration provider not found");

    const readiness = getOAuthReadiness(req.params.providerKey, {
      ...(existing.config || {}),
      companyId: req.companyId,
    });

    res.json(readiness);
  } catch (err) {
    next(err);
  }
});

router.get("/microsoft/callback", async (req, res, next) => {
  try {
    const { code, state, error, error_description: errorDesc } = req.query;
    if (error) {
      throw new HttpError(400, errorDesc || String(error));
    }
    if (!code || !state) {
      throw new HttpError(400, "Missing OAuth authorization code or state.");
    }

    const parsedState = JSON.parse(
      Buffer.from(String(state), "base64url").toString("utf8")
    );
    const tokens = await exchangeMicrosoftCode({ code: String(code) });
    const encrypted = encryptTokenPayload(tokens);

    await repository.markIntegrationConnected(
      parsedState.companyId,
      parsedState.providerKey,
      encrypted
    );

    await repository.createAuditLog(parsedState.companyId, {
      actorName: "OAuth Callback",
      actorRole: "System",
      action: "INTEGRATION_CONNECTED",
      target: parsedState.providerKey,
      detail: "Completed Microsoft Entra ID OAuth handshake",
    });

    res.json({ connected: true, providerKey: parsedState.providerKey });
  } catch (err) {
    next(err);
  }
});

router.get("/google/callback", async (req, res, next) => {
  try {
    const { code, state, error } = req.query;
    if (error) throw new HttpError(400, String(error));
    if (!code || !state) {
      throw new HttpError(400, "Missing Google authorization code or state.");
    }

    const parsedState = JSON.parse(
      Buffer.from(String(state), "base64url").toString("utf8")
    );
    const tokens = await exchangeGoogleCode({ code: String(code) });
    const encrypted = encryptTokenPayload(tokens);

    await repository.markIntegrationConnected(
      parsedState.companyId,
      parsedState.providerKey,
      encrypted
    );

    await repository.createAuditLog(parsedState.companyId, {
      actorName: "OAuth Callback",
      actorRole: "System",
      action: "INTEGRATION_CONNECTED",
      target: parsedState.providerKey,
      detail: "Completed Google Workspace OAuth handshake",
    });

    res.json({ connected: true, providerKey: parsedState.providerKey });
  } catch (err) {
    next(err);
  }
});

router.post(
  "/:providerKey/disconnect",
  authenticate,
  requireRole(["Super Admin", "Company Admin"]),
  async (req, res, next) => {
    try {
      const updated = await repository.disconnectIntegration(
        req.companyId,
        req.params.providerKey
      );
      if (!updated) throw new HttpError(404, "Integration not found");

      await repository.createAuditLog(req.companyId, {
        userId: req.user.id,
        actorName: req.user.name,
        actorRole: req.user.role,
        action: "INTEGRATION_DISCONNECTED",
        target: updated.name,
        detail: "Cleared encrypted OAuth token and reset status",
        ipAddress: req.ip,
      });

      res.json({ integration: updated });
    } catch (err) {
      next(err);
    }
  }
);

export default router;
