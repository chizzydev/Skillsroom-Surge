import { Router } from "express";
import { teamController } from "../controllers/teamController.js";
import { requireAuth } from "../middleware/requireAuth.js";
import { requireAdminStepUp } from "../middleware/requireAdminStepUp.js";
import { requireRole } from "../middleware/requireRole.js";
import { validateRequest } from "../middleware/validateRequest.js";
import { asyncHandler } from "../utils/asyncHandler.js";
import { retireTestAccountSchema, teamRoleParamsSchema, updateTeamRoleSchema } from "../validators/teamValidator.js";

export const adminTeamRouter = Router();

adminTeamRouter.get("/members", requireAuth, requireRole("owner"), asyncHandler(teamController.members));

adminTeamRouter.patch(
  "/members/:userId/role",
  requireAuth,
  requireRole("owner"),
  requireAdminStepUp,
  validateRequest({ params: teamRoleParamsSchema, body: updateTeamRoleSchema }),
  asyncHandler(teamController.updateRole)
);

adminTeamRouter.post(
  "/members/:userId/retire-test-account",
  requireAuth,
  requireRole("owner"),
  requireAdminStepUp,
  validateRequest({ params: teamRoleParamsSchema, body: retireTestAccountSchema }),
  asyncHandler(teamController.retireTestAccount)
);
