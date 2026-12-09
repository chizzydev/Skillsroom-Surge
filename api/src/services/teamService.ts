import { dbPool } from "../config/db.js";
import { authQueries } from "../db/queries/authQueries.js";
import { appUserQueries } from "../db/queries/appUserQueries.js";
import { teamQueries } from "../db/queries/teamQueries.js";
import type { AuthAttemptContext, AuthenticatedUser, UserRole } from "../types/auth.js";
import { isSyntheticTestEmail } from "../utils/accountEmail.js";
import { AppError } from "../utils/AppError.js";

type AssignableRole = Exclude<UserRole, "owner">;
const opsRoles = new Set<UserRole>(["support", "moderator", "admin"]);

function requireOwner(actor: AuthenticatedUser) {
  if (actor.role !== "owner") {
    throw new AppError("Only the platform owner can change team roles.", 403, "OWNER_ROLE_REQUIRED");
  }
}

export const teamService = {
  listMembers: async (actor: AuthenticatedUser) => {
    requireOwner(actor);
    return teamQueries.listRoleAssignments();
  },

  updateRole: async (input: {
    actor: AuthenticatedUser;
    userId: string;
    role: AssignableRole;
    note?: string;
    context?: AuthAttemptContext;
  }) => {
    requireOwner(input.actor);

    const client = await dbPool.connect();
    try {
      await client.query("BEGIN");
      const target = await appUserQueries.findById(input.userId, client);
      if (!target) {
        throw new AppError("Target user was not found.", 404, "TEAM_USER_NOT_FOUND");
      }
      const targetMembership = await teamQueries.findActiveByUserId(target.id, client);
      if (target.role === "owner" || targetMembership?.is_platform_owner || target.id === input.actor.id) {
        throw new AppError("The platform owner role cannot be changed from this page.", 409, "OWNER_ROLE_PROTECTED");
      }
      if (target.status === "disabled") {
        throw new AppError("This account is retired and cannot be assigned a team role.", 409, "TEAM_ACCOUNT_RETIRED");
      }
      if (isSyntheticTestEmail(target.email)) {
        throw new AppError("Test accounts cannot be assigned a team role.", 409, "TEAM_TEST_ACCOUNT_ROLE_PROTECTED");
      }
      if (await teamQueries.isAnalyticsExcluded(target.id, client)) {
        throw new AppError("This account is excluded from production analytics. Restore it before assigning team access.", 409, "TEAM_ACCOUNT_EXCLUDED");
      }

      await teamQueries.setAppUserRole(target.id, input.role, client);
      if (opsRoles.has(input.role)) {
        await teamQueries.activateOpsMembership(
          { userId: target.id, role: input.role as Exclude<UserRole, "player" | "owner">, invitedByUserId: input.actor.id },
          client
        );
      } else {
        await teamQueries.removeOpsMembership(target.id, client);
      }

      await authQueries.recordAuditEvent(
        {
          eventName: "team.role_updated",
          userId: input.actor.id,
          sessionId: input.actor.sessionId,
          email: input.actor.email,
          userAgent: input.context?.userAgent,
          metadata: {
            target_user_id: target.id,
            previous_role: target.role,
            new_role: input.role,
            note: input.note || undefined
          }
        },
        client
      );

      await client.query("COMMIT");
      return teamQueries.listRoleAssignments();
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  },

  retireTestAccount: async (input: {
    actor: AuthenticatedUser;
    userId: string;
    reason: string;
    context?: AuthAttemptContext;
  }) => {
    requireOwner(input.actor);
    if (input.userId === input.actor.id) {
      throw new AppError("You cannot retire your own account.", 409, "TEAM_SELF_RETIRE_PROTECTED");
    }

    const client = await dbPool.connect();
    try {
      await client.query("BEGIN");
      const target = await appUserQueries.findById(input.userId, client);
      if (!target) {
        throw new AppError("Target user was not found.", 404, "TEAM_USER_NOT_FOUND");
      }

      const targetMembership = await teamQueries.findActiveByUserId(target.id, client);
      if (targetMembership?.is_platform_owner) {
        const otherOwners = await teamQueries.countActivePlatformOwnersExcept(target.id, client);
        if (otherOwners < 1) {
          throw new AppError("Set another active platform owner before retiring this owner account.", 409, "TEAM_LAST_OWNER_PROTECTED");
        }
      }

      await teamQueries.retireTestAccount(
        {
          userId: target.id,
          actorUserId: input.actor.id,
          reason: input.reason
        },
        client
      );
      const revokedSessions = await authQueries.revokeOtherSessions(target.id, undefined, client);

      await authQueries.recordAuditEvent(
        {
          eventName: "team.test_account_retired",
          userId: input.actor.id,
          sessionId: input.actor.sessionId,
          email: input.actor.email,
          userAgent: input.context?.userAgent,
          metadata: {
            target_user_id: target.id,
            previous_role: target.role,
            previous_status: target.status,
            removed_team_role: targetMembership?.role,
            was_platform_owner: Boolean(targetMembership?.is_platform_owner),
            revoked_sessions: revokedSessions,
            reason: input.reason
          }
        },
        client
      );

      await client.query("COMMIT");
      return teamQueries.listRoleAssignments();
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }
};
