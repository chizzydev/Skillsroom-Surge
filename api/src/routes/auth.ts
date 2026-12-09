import { Router } from "express";
import { authController } from "../controllers/authController.js";
import { requireAuth } from "../middleware/requireAuth.js";
import { sensitiveMutationLimiter } from "../middleware/rateLimiter.js";
import { validateRequest } from "../middleware/validateRequest.js";
import {
  devTokenRequestSchema,
  emailVerificationCompleteSchema,
  emailVerificationRequestSchema,
  googleAuthRequestSchema,
  loginRequestSchema,
  ownerSetupRequestSchema,
  passwordResetCompleteSchema,
  passwordResetRequestSchema,
  refreshRequestSchema,
  registerRequestSchema,
  stepUpRequestSchema
} from "../validators/authValidator.js";
import { asyncHandler } from "../utils/asyncHandler.js";

export const authRouter = Router();

authRouter.get("/owner-setup", asyncHandler(authController.ownerSetupStatus));
authRouter.post(
  "/owner-setup",
  sensitiveMutationLimiter,
  validateRequest({ body: ownerSetupRequestSchema }),
  asyncHandler(authController.setupFirstOwner)
);
authRouter.post(
  "/register",
  sensitiveMutationLimiter,
  validateRequest({ body: registerRequestSchema }),
  asyncHandler(authController.register)
);
authRouter.post(
  "/email-verification/request",
  sensitiveMutationLimiter,
  validateRequest({ body: emailVerificationRequestSchema }),
  asyncHandler(authController.requestEmailVerification)
);
authRouter.post(
  "/email-verification/complete",
  sensitiveMutationLimiter,
  validateRequest({ body: emailVerificationCompleteSchema }),
  asyncHandler(authController.completeEmailVerification)
);
authRouter.post(
  "/login",
  sensitiveMutationLimiter,
  validateRequest({ body: loginRequestSchema }),
  asyncHandler(authController.login)
);
authRouter.post(
  "/step-up",
  requireAuth,
  sensitiveMutationLimiter,
  validateRequest({ body: stepUpRequestSchema }),
  asyncHandler(authController.stepUp)
);
authRouter.post(
  "/google",
  sensitiveMutationLimiter,
  validateRequest({ body: googleAuthRequestSchema }),
  asyncHandler(authController.google)
);
authRouter.get("/google-link", requireAuth, asyncHandler(authController.googleLinkStatus));
authRouter.post(
  "/google-link",
  requireAuth,
  sensitiveMutationLimiter,
  validateRequest({ body: googleAuthRequestSchema }),
  asyncHandler(authController.linkGoogle)
);
authRouter.post(
  "/refresh",
  sensitiveMutationLimiter,
  validateRequest({ body: refreshRequestSchema }),
  asyncHandler(authController.refresh)
);
authRouter.post("/logout", sensitiveMutationLimiter, asyncHandler(authController.logout));
authRouter.get("/me", requireAuth, asyncHandler(authController.me));
authRouter.get("/sessions", requireAuth, asyncHandler(authController.sessions));
authRouter.delete("/sessions/:id", requireAuth, sensitiveMutationLimiter, asyncHandler(authController.revokeSession));
authRouter.post(
  "/sessions/revoke-others",
  requireAuth,
  sensitiveMutationLimiter,
  asyncHandler(authController.revokeOtherSessions)
);
authRouter.post(
  "/password-reset/request",
  sensitiveMutationLimiter,
  validateRequest({ body: passwordResetRequestSchema }),
  asyncHandler(authController.requestPasswordReset)
);
authRouter.post(
  "/password-reset/complete",
  sensitiveMutationLimiter,
  validateRequest({ body: passwordResetCompleteSchema }),
  asyncHandler(authController.completePasswordReset)
);
authRouter.post(
  "/dev-token",
  sensitiveMutationLimiter,
  validateRequest({ body: devTokenRequestSchema }),
  asyncHandler(authController.createDevToken)
);
authRouter.post(
  "/dev-step-up",
  requireAuth,
  sensitiveMutationLimiter,
  asyncHandler(authController.createDevStepUp)
);
