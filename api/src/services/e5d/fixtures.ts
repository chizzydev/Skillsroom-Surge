import { randomUUID } from "node:crypto";
import { dbPool } from "../../config/db.js";
import { authQueries } from "../../db/queries/authQueries.js";
import type { AuthenticatedUser } from "../../types/auth.js";
export const fixtureManifest: Array<{
  id: string;
  roomId: string;
  offerId: string;
  entry: number;
  paid: boolean;
}> = [];

export async function assertE5dDatabase() {
  const url = new URL(process.env.E5D_TEST_DATABASE_URL ?? "http://unconfigured");
  if (
    url.hostname !== "127.0.0.1" ||
    url.port !== "55433" ||
    !/^\/skillsroom_surge_e5d_test_[a-z0-9_]+$/.test(url.pathname) ||
    process.env.DATABASE_URL !== url.href
  ) {
    throw new Error("E5D tests require an explicitly allowlisted fresh test database on the isolated E5 cluster");
  }
  const identity = (await dbPool.query("SELECT current_database() AS name,current_setting('data_directory') AS root"))
    .rows[0];
  if (
    identity.name !== url.pathname.slice(1) ||
    identity.root.replaceAll("\\", "/").toLowerCase() !== "c:/users/hp/skillsroom-surge/infra/postgres-e5/data"
  )
    throw new Error("E5D database/cluster identity mismatch");
}

export async function economicFixture(entry = 0, paid = true) {
  const id = randomUUID();
  const actor = (suffix: string, role: AuthenticatedUser["role"] = "player"): AuthenticatedUser => ({
    id: `e5d-${id}-${suffix}`,
    role,
    status: "active",
    provider: "dev",
    emailVerified: true,
  });
  const a = actor("a"),
    b = actor("b"),
    reviewer = actor("reviewer", "owner");
  for (const user of [a, b, reviewer]) {
    await dbPool.query("INSERT INTO app_users(id,role,status) VALUES($1,$2,'active')", [user.id, user.role]);
    user.sessionId = (await authQueries.createSession({userId:user.id,refreshTokenHash:randomUUID(),expiresAt:new Date(Date.now()+86400000)})).id;
  }
  const game = (
    await dbPool.query("INSERT INTO games(slug,name,platform) VALUES($1,'E5D synthetic game','Mobile') RETURNING *", [
      `e5d-${id}`,
    ])
  ).rows[0];
  const ruleset = (
    await dbPool.query(
      "INSERT INTO match_rulesets(game_id,slug,title,summary) VALUES($1,'e5d','E5D test rules','Synthetic settlement fixture') RETURNING *",
      [game.id],
    )
  ).rows[0];
  const room = (
    await dbPool.query(
      "INSERT INTO match_rooms(room_code,game_id,ruleset_id,created_by_user_id,entry_amount_minor,status) VALUES($1,$2,$3,$4,$5,'active') RETURNING *",
      [("E5D" + id.slice(0, 8)).toUpperCase(), game.id, ruleset.id, a.id, entry],
    )
  ).rows[0];
  const participants = [];
  for (const [user, slot] of [
    [a, "player_a"],
    [b, "player_b"],
  ] as const)
    participants.push(
      (
        await dbPool.query(
          "INSERT INTO match_participants(match_room_id,user_id,slot,funding_status) VALUES($1,$2,$3,'approved') RETURNING *",
          [room.id, user.id, slot],
        )
      ).rows[0],
    );
  const challenge = (
    await dbPool.query(
      "INSERT INTO match_challenges(match_room_id,creator_user_id,platform,region,skill_level,status) VALUES($1,$2,'Mobile','Nigeria','competitive','accepted') RETURNING *",
      [room.id, a.id],
    )
  ).rows[0];
  const demand = (
    await dbPool.query(
      "INSERT INTO surge_demands(match_challenge_id,match_room_id,creator_user_id,game_id,platform,region,skill_level,status,dispatch_count) VALUES($1,$2,$3,$4,'Mobile','Nigeria','competitive','matched',2) RETURNING *",
      [challenge.id, room.id, a.id, game.id],
    )
  ).rows[0];
  const offer = (
    await dbPool.query(
      "INSERT INTO surge_offers(demand_id,recipient_user_id,status,incentive_tier,incentive_reference_usd,expires_at,accepted_at) VALUES($1,$2,'accepted',$3,$4,NOW()+INTERVAL '1 hour',NOW()) RETURNING *",
      [demand.id, b.id, paid ? "match_boost" : "normal", paid ? "0.500000" : null],
    )
  ).rows[0];
  fixtureManifest.push({ id, roomId: room.id, offerId: offer.id, entry, paid });
  return {
    id,
    a,
    b,
    reviewer,
    game,
    ruleset,
    room,
    participants,
    challenge,
    demand,
    offer,
  };
}

export async function readyActor(user: AuthenticatedUser, gameId: string) {
  const name = `lab${randomUUID().replaceAll("-", "").slice(0, 20)}`;
  await dbPool.query(
    "INSERT INTO player_profiles(user_id,username,username_normalized,age_confirmed_at) VALUES($1,$2,$2,NOW()) ON CONFLICT(user_id) DO NOTHING",
    [user.id, name],
  );
  await dbPool.query(
    "INSERT INTO user_game_accounts(user_id,game_id,handle,handle_normalized,is_primary) VALUES($1,$2,$3,$3,TRUE) ON CONFLICT DO NOTHING",
    [user.id, gameId, name],
  );
}
export async function openFixture() {
  const f = await economicFixture();
  await readyActor(f.b, f.game.id);
  await dbPool.query("DELETE FROM match_participants WHERE id=$1", [f.participants[1].id]);
  await dbPool.query("UPDATE match_rooms SET status='open' WHERE id=$1", [f.room.id]);
  await dbPool.query("UPDATE match_challenges SET status='open' WHERE id=$1", [f.challenge.id]);
  await dbPool.query("UPDATE surge_demands SET status='open' WHERE id=$1", [f.demand.id]);
  const rw = (
    await dbPool.query(
      "INSERT INTO surge_ready_windows(user_id,game_id,platform,region,skill_level,expires_at) VALUES($1,$2,'Mobile','Nigeria','competitive',NOW()+INTERVAL '1 hour') RETURNING *",
      [f.b.id, f.game.id],
    )
  ).rows[0];
  await dbPool.query("UPDATE surge_offers SET status='delivered',accepted_at=NULL,ready_window_id=$2 WHERE id=$1", [
    f.offer.id,
    rw.id,
  ]);
  return { ...f, rw };
}
