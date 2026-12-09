import { dbPool } from "../config/db.js";
import {
  engagementQueries,
  type LadderWindow,
  type LadderEntryReviewStatus,
  type LadderPeriod,
  type LadderSnapshotStatus
} from "../db/queries/engagementQueries.js";
import type { AuthenticatedUser } from "../types/auth.js";
import { AppError } from "../utils/AppError.js";

function entryStatusForDecision(decision: "show" | "hold" | "hide"): LadderEntryReviewStatus {
  if (decision === "show") return "visible";
  if (decision === "hold") return "held";
  return "hidden";
}

function assertSnapshotCanPublish(status: LadderSnapshotStatus) {
  if (status === "reset") {
    throw new AppError("This ladder was reset and cannot be published again. Refresh it to create a new reviewed version.", 409, "LADDER_SNAPSHOT_RESET");
  }
}

async function refreshSnapshotForWindow(input: {
  actorUserId?: string | null;
  period: LadderPeriod;
  gameSlug?: string;
  city?: string;
  note?: string | null;
  window: LadderWindow;
}) {
  const client = await dbPool.connect();
  try {
    await client.query("BEGIN");
    const gameId = input.gameSlug ? await engagementQueries.findGameIdBySlug(input.gameSlug, client) : null;
    if (input.gameSlug && !gameId) {
      throw new AppError("Choose a valid game before refreshing this ladder.", 400, "LADDER_GAME_NOT_FOUND");
    }

    const rows = await engagementQueries.listLiveLadder(
      {
        period: input.period,
        gameSlug: input.gameSlug,
        city: input.city,
        periodStart: input.window.period_start,
        periodEnd: input.window.period_end,
        limit: 50
      },
      client
    );
    const snapshot = await engagementQueries.upsertSnapshot(
      {
        period: input.period,
        gameId,
        city: input.city ?? null,
        periodStart: input.window.period_start,
        periodEnd: input.window.period_end,
        actorUserId: input.actorUserId ?? null,
        adminNote: input.note ?? null,
        status: "published"
      },
      client
    );
    const entries = await engagementQueries.replaceSnapshotEntries(snapshot.id, rows, client);
    await client.query("COMMIT");
    const refreshed = await engagementQueries.findSnapshotById(snapshot.id);
    return { snapshot: refreshed ?? snapshot, entries };
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

export const ladderService = {
  listSnapshots: async (input: { period?: LadderPeriod; status?: LadderSnapshotStatus; limit?: number }) => {
    return engagementQueries.listSnapshots(input);
  },

  snapshotDetail: async (snapshotId: string) => {
    const snapshot = await engagementQueries.findSnapshotById(snapshotId);
    if (!snapshot) throw new AppError("Ladder snapshot was not found.", 404, "LADDER_SNAPSHOT_NOT_FOUND");
    const entries = await engagementQueries.listSnapshotEntries(snapshotId, { includeHidden: true });
    return { snapshot, entries };
  },

  refreshSnapshot: async (input: {
    actor: AuthenticatedUser;
    period: LadderPeriod;
    gameSlug?: string;
    city?: string;
    note?: string | null;
  }) => {
    const window = await engagementQueries.currentWindow(input.period);
    return refreshSnapshotForWindow({
      actorUserId: input.actor.id,
      period: input.period,
      gameSlug: input.gameSlug,
      city: input.city,
      note: input.note,
      window
    });
  },

  refreshSnapshotForClosedWindow: refreshSnapshotForWindow,

  refreshClosedWindowScopes: async (input: { period: LadderPeriod; window: LadderWindow }) => {
    const scopes = await engagementQueries.listActiveLadderScopes({
      periodStart: input.window.period_start,
      periodEnd: input.window.period_end,
      limit: 120
    });
    const refreshed = [];
    refreshed.push(await refreshSnapshotForWindow({
      period: input.period,
      window: input.window,
      note: "Automatic refresh after the ladder period closed."
    }));

    for (const scope of scopes) {
      refreshed.push(await refreshSnapshotForWindow({
        period: input.period,
        gameSlug: scope.game_slug ?? undefined,
        city: scope.city ?? undefined,
        window: input.window,
        note: "Automatic refresh after the ladder period closed."
      }));
    }

    return { refreshed, scope_count: scopes.length };
  },

  publishSnapshot: async (input: { actor: AuthenticatedUser; snapshotId: string; note?: string | null }) => {
    const snapshot = await engagementQueries.findSnapshotById(input.snapshotId);
    if (!snapshot) throw new AppError("Ladder snapshot was not found.", 404, "LADDER_SNAPSHOT_NOT_FOUND");
    assertSnapshotCanPublish(snapshot.status);
    return engagementQueries.updateSnapshotStatus({
      snapshotId: input.snapshotId,
      status: "published",
      actorUserId: input.actor.id,
      note: input.note
    });
  },

  resetSnapshot: async (input: { actor: AuthenticatedUser; snapshotId: string; reason: string }) => {
    const client = await dbPool.connect();
    try {
      await client.query("BEGIN");
      const snapshot = await engagementQueries.findSnapshotById(input.snapshotId, client);
      if (!snapshot) throw new AppError("Ladder snapshot was not found.", 404, "LADDER_SNAPSHOT_NOT_FOUND");
      if (snapshot.status === "reset") {
        await client.query("COMMIT");
        return snapshot;
      }

      const updated = await engagementQueries.updateSnapshotStatus(
        {
          snapshotId: input.snapshotId,
          status: "reset",
          actorUserId: input.actor.id,
          note: input.reason
        },
        client
      );
      const entries = await engagementQueries.listSnapshotEntries(input.snapshotId, { includeHidden: true }, client);
      for (const entry of entries) {
        if (entry.review_status !== "hidden") {
          await engagementQueries.updateEntryReviewStatus(
            {
              entryId: entry.id,
              reviewStatus: "hidden",
              actorUserId: input.actor.id,
              note: input.reason
            },
            client
          );
        }
      }
      await client.query("COMMIT");
      return updated;
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  },

  reviewEntry: async (input: {
    actor: AuthenticatedUser;
    entryId: string;
    decision: "show" | "hold" | "hide";
    note?: string | null;
  }) => {
    return engagementQueries.updateEntryReviewStatus({
      entryId: input.entryId,
      reviewStatus: entryStatusForDecision(input.decision),
      actorUserId: input.actor.id,
      note: input.note ?? null
    });
  }
};
