import { beforeEach, describe, expect, it, vi } from "vitest";
import { dbPool } from "../config/db.js";
import { appUserQueries } from "../db/queries/appUserQueries.js";
import { authQueries } from "../db/queries/authQueries.js";
import { teamQueries } from "../db/queries/teamQueries.js";
import { teamService } from "./teamService.js";

vi.mock("../config/db.js", () => ({
  dbPool: {
    connect: vi.fn()
  }
}));

vi.mock("../db/queries/appUserQueries.js", () => ({
  appUserQueries: {
    findById: vi.fn()
  }
}));

vi.mock("../db/queries/authQueries.js", () => ({
  authQueries: {
    recordAuditEvent: vi.fn(),
    revokeOtherSessions: vi.fn()
  }
}));

vi.mock("../db/queries/teamQueries.js", () => ({
  teamQueries: {
    activateOpsMembership: vi.fn(),
    countActivePlatformOwnersExcept: vi.fn(),
    findActiveByUserId: vi.fn(),
    isAnalyticsExcluded: vi.fn(),
    listRoleAssignments: vi.fn(),
    removeOpsMembership: vi.fn(),
    retireTestAccount: vi.fn(),
    setAppUserRole: vi.fn()
  }
}));

const actor = {
  id: "owner-real",
  email: "owner@example.test",
  role: "owner" as const,
  status: "active" as const,
  sessionId: "session-1"
};

const target = {
  id: "test-user-1",
  email: "test@example.com",
  email_verified: true,
  email_verified_at: "2026-07-30T00:00:00.000Z",
  display_name: "Test User",
  role: "player" as const,
  status: "active" as const,
  moderation_status: "clear" as const,
  created_at: "2026-07-30T00:00:00.000Z",
  updated_at: "2026-07-30T00:00:00.000Z"
};

function mockClient() {
  return {
    query: vi.fn().mockResolvedValue({ rows: [], rowCount: 0 }),
    release: vi.fn()
  };
}

describe("teamService", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(teamQueries.listRoleAssignments).mockResolvedValue([]);
    vi.mocked(teamQueries.findActiveByUserId).mockResolvedValue(null);
    vi.mocked(teamQueries.isAnalyticsExcluded).mockResolvedValue(false);
    vi.mocked(teamQueries.countActivePlatformOwnersExcept).mockResolvedValue(1);
    vi.mocked(authQueries.recordAuditEvent).mockResolvedValue(undefined as never);
    vi.mocked(authQueries.revokeOtherSessions).mockResolvedValue(2);
  });

  it("does not assign team roles to analytics-excluded accounts", async () => {
    const client = mockClient();
    vi.mocked(dbPool.connect).mockResolvedValue(client as never);
    vi.mocked(appUserQueries.findById).mockResolvedValue({ ...target, email: "excluded-player@example.test" });
    vi.mocked(teamQueries.isAnalyticsExcluded).mockResolvedValue(true);

    await expect(
      teamService.updateRole({
        actor,
        userId: target.id,
        role: "support",
        note: "Support coverage"
      })
    ).rejects.toMatchObject({ code: "TEAM_ACCOUNT_EXCLUDED" });

    expect(teamQueries.setAppUserRole).not.toHaveBeenCalled();
    expect(client.query).toHaveBeenCalledWith("ROLLBACK");
    expect(client.release).toHaveBeenCalled();
  });

  it("does not assign team roles to synthetic-domain accounts", async () => {
    const client = mockClient();
    vi.mocked(dbPool.connect).mockResolvedValue(client as never);
    vi.mocked(appUserQueries.findById).mockResolvedValue(target);

    await expect(
      teamService.updateRole({
        actor,
        userId: target.id,
        role: "support",
        note: "Support coverage"
      })
    ).rejects.toMatchObject({ code: "TEAM_TEST_ACCOUNT_ROLE_PROTECTED" });

    expect(teamQueries.setAppUserRole).not.toHaveBeenCalled();
    expect(client.query).toHaveBeenCalledWith("ROLLBACK");
    expect(client.release).toHaveBeenCalled();
  });

  it("does not retire the current owner's own account", async () => {
    await expect(
      teamService.retireTestAccount({
        actor,
        userId: actor.id,
        reason: "Test account cleanup"
      })
    ).rejects.toMatchObject({ code: "TEAM_SELF_RETIRE_PROTECTED" });

    expect(dbPool.connect).not.toHaveBeenCalled();
  });

  it("does not retire the last active platform owner", async () => {
    const client = mockClient();
    vi.mocked(dbPool.connect).mockResolvedValue(client as never);
    vi.mocked(appUserQueries.findById).mockResolvedValue({ ...target, role: "owner" });
    vi.mocked(teamQueries.findActiveByUserId).mockResolvedValue({
      id: "team-member-1",
      user_id: target.id,
      role: "owner",
      status: "active",
      is_platform_owner: true,
      ownership_percentage: "100",
      invited_by_user_id: null,
      activated_at: "2026-07-30T00:00:00.000Z",
      suspended_at: null,
      removed_at: null,
      created_at: "2026-07-30T00:00:00.000Z",
      updated_at: "2026-07-30T00:00:00.000Z"
    });
    vi.mocked(teamQueries.countActivePlatformOwnersExcept).mockResolvedValue(0);

    await expect(
      teamService.retireTestAccount({
        actor,
        userId: target.id,
        reason: "Retire old owner test account"
      })
    ).rejects.toMatchObject({ code: "TEAM_LAST_OWNER_PROTECTED" });

    expect(teamQueries.retireTestAccount).not.toHaveBeenCalled();
    expect(client.query).toHaveBeenCalledWith("ROLLBACK");
    expect(client.release).toHaveBeenCalled();
  });

  it("retires a test account by disabling access and recording an audit event", async () => {
    const client = mockClient();
    vi.mocked(dbPool.connect).mockResolvedValue(client as never);
    vi.mocked(appUserQueries.findById).mockResolvedValue(target);

    await expect(
      teamService.retireTestAccount({
        actor,
        userId: target.id,
        reason: "Pre-launch test account cleanup"
      })
    ).resolves.toEqual([]);

    expect(teamQueries.retireTestAccount).toHaveBeenCalledWith(
      {
        userId: target.id,
        actorUserId: actor.id,
        reason: "Pre-launch test account cleanup"
      },
      client
    );
    expect(authQueries.recordAuditEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        eventName: "team.test_account_retired",
        userId: actor.id,
        metadata: expect.objectContaining({
          target_user_id: target.id,
          previous_role: "player",
          previous_status: "active",
          revoked_sessions: 2
        })
      }),
      client
    );
    expect(client.query).toHaveBeenCalledWith("COMMIT");
  });
});
