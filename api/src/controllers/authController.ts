import type { Request, Response } from "express";
import { env } from "../config/env.js";
import { createStepUpToken } from "../services/adminStepUpService.js";
import { createDevAccessToken } from "../services/devAuthTokenService.js";
import { ownedAuthService } from "../services/ownedAuthService.js";
import { securityEventService } from "../services/securityEventService.js";
import { AppError } from "../utils/AppError.js";
import { ok } from "../utils/apiResponse.js";
import { buildRequestContext } from "../utils/requestMeta.js";
import type {
  EmailVerificationCompleteRequest,
  EmailVerificationRequest,
  GoogleAuthRequest,
  LoginRequest,
  OwnerSetupRequest,
  PasswordResetCompleteRequest,
  PasswordResetRequest,
  RefreshRequest,
  RegisterRequest,
  StepUpRequest
} from "../validators/authValidator.js";
export const authController = {
  ownerSetupStatus: async (_req: Request, res: Response) => {
    res.json(ok(await ownedAuthService.ownerSetupStatus()));
  },

  setupFirstOwner: async (req: Request, res: Response) => {
    const session = await ownedAuthService.setupFirstOwner(
      req.body as OwnerSetupRequest,
      buildRequestContext(req)
    );
    res.status(201).json(ok(session));
  },

  register: async (req: Request, res: Response) => {
    const result = await ownedAuthService.register(
      req.body as RegisterRequest,
      buildRequestContext(req)
    );
    res.status(201).json(ok(result));
  },

  requestEmailVerification: async (req: Request, res: Response) => {
    const result = await ownedAuthService.requestEmailVerification(
      req.body as EmailVerificationRequest,
      buildRequestContext(req)
    );
    res.json(ok(result));
  },

  completeEmailVerification: async (req: Request, res: Response) => {
    const result = await ownedAuthService.completeEmailVerification(
      req.body as EmailVerificationCompleteRequest,
      buildRequestContext(req)
    );
    res.json(ok(result));
  },

  login: async (req: Request, res: Response) => {
    const session = await ownedAuthService.login(req.body as LoginRequest, buildRequestContext(req));
    res.json(ok(session));
  },

  stepUp: async (req: Request, res: Response) => {
    if (!req.authUser) {
      throw new AppError("Authentication is required.", 401, "AUTH_REQUIRED");
    }

    res.json(
      ok(await ownedAuthService.confirmAdminStepUp(req.authUser, req.body as StepUpRequest, buildRequestContext(req)))
    );
  },

  google: async (req: Request, res: Response) => {
    const session = await ownedAuthService.google(req.body as GoogleAuthRequest, buildRequestContext(req));
    res.json(ok(session));
  },

  googleLinkStatus: async (req: Request, res: Response) => {
    if (!req.authUser) {
      throw new AppError("Authentication is required.", 401, "AUTH_REQUIRED");
    }

    res.json(ok(await ownedAuthService.googleLinkStatus(req.authUser)));
  },

  linkGoogle: async (req: Request, res: Response) => {
    if (!req.authUser) {
      throw new AppError("Authentication is required.", 401, "AUTH_REQUIRED");
    }

    res.json(ok(await ownedAuthService.linkGoogle(
      req.authUser,
      req.body as GoogleAuthRequest,
      buildRequestContext(req)
    )));
  },

  refresh: async (req: Request, res: Response) => {
    const session = await ownedAuthService.refresh(
      (req.body as RefreshRequest).refresh_token,
      buildRequestContext(req)
    );
    res.json(ok(session));
  },

  logout: async (req: Request, res: Response) => {
    await ownedAuthService.logout(
      typeof req.body?.refresh_token === "string" ? req.body.refresh_token : undefined,
      buildRequestContext(req)
    );
    res.json(ok({ logged_out: true }));
  },

  me: async (req: Request, res: Response) => {
    if (!req.authUser) {
      throw new AppError("Authentication is required.", 401, "AUTH_REQUIRED");
    }

    res.json(ok({ user: req.authUser }));
  },

  sessions: async (req: Request, res: Response) => {
    if (!req.authUser) {
      throw new AppError("Authentication is required.", 401, "AUTH_REQUIRED");
    }

    res.json(ok({ sessions: await ownedAuthService.listSessions(req.authUser, req.authUser.sessionId) }));
  },

  revokeSession: async (req: Request, res: Response) => {
    if (!req.authUser) {
      throw new AppError("Authentication is required.", 401, "AUTH_REQUIRED");
    }

    const sessionId = String(req.params.id || "");
    if (!sessionId) throw new AppError("Session id is required.", 400, "SESSION_ID_REQUIRED");

    res.json(ok(await ownedAuthService.revokeSession(req.authUser, sessionId)));
  },

  revokeOtherSessions: async (req: Request, res: Response) => {
    if (!req.authUser) {
      throw new AppError("Authentication is required.", 401, "AUTH_REQUIRED");
    }

    res.json(ok(await ownedAuthService.revokeOtherSessions(req.authUser)));
  },

  requestPasswordReset: async (req: Request, res: Response) => {
    const result = await ownedAuthService.requestPasswordReset(
      req.body as PasswordResetRequest,
      buildRequestContext(req)
    );
    res.json(ok(result));
  },

  completePasswordReset: async (req: Request, res: Response) => {
    await ownedAuthService.completePasswordReset(
      req.body as PasswordResetCompleteRequest,
      buildRequestContext(req)
    );
    res.json(ok({ password_reset: true }));
  },

  createDevToken: async (req: Request, res: Response) => {
    if (env.NODE_ENV === "production" || env.AUTH_PROVIDER !== "dev") {
      throw new AppError("Development auth is disabled.", 403, "DEV_AUTH_DISABLED");
    }

    const token = createDevAccessToken({
      id: req.body.id as string,
      email: req.body.email as string | undefined,
      role: req.body.role,
      status: req.body.status,
      ttlSeconds: req.body.ttl_seconds as number | undefined
    });

    await securityEventService.record({
      event: "auth.dev_token.issued",
      severity: req.body.role === "admin" || req.body.role === "owner" ? "warning" : "info",
      message: "Development access token issued.",
      context: buildRequestContext(req),
      metadata: { user_id: req.body.id, role: req.body.role }
    });

    res.json(ok({ access_token: token, token_type: "Bearer" }));
  },

  createDevStepUp: async (req: Request, res: Response) => {
    if (!req.authUser) {
      throw new AppError("Authentication is required.", 401, "AUTH_REQUIRED");
    }

    if (env.NODE_ENV === "production") {
      throw new AppError("Development step-up is disabled.", 403, "STEP_UP_DISABLED");
    }

    const token = createStepUpToken(req.authUser);
    await securityEventService.record({
      event: "auth.dev_step_up.issued",
      severity: "warning",
      message: "Development admin step-up token issued.",
      actor: req.authUser,
      context: buildRequestContext(req)
    });

    res.json(ok({ step_up_token: token }));
  }
};
