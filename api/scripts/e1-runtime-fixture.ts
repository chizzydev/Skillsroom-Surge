import { dbPool } from "../src/config/db.js";
import { hashPassword } from "../src/services/passwordService.js";

const PASSWORD = "Surge-E1-Only!2026";
const players = [
  { id:"e1-player-a", email:"e1-player-a@skillsroom.local", username:"surge_player_a", displayName:"Surge Player A", handle:"SurgeA" },
  { id:"e1-player-b", email:"e1-player-b@skillsroom.local", username:"surge_player_b", displayName:"Surge Player B", handle:"SurgeB" }
];

async function main() {
  const gameResult = await dbPool.query<{ id: string }>("SELECT id FROM games WHERE slug='free-fire' LIMIT 1");
  const gameId = gameResult.rows[0]?.id;
  if (!gameId) throw new Error("Seeded free-fire game not found. Run db:seed first.");

  for (const player of players) {
    const passwordHash = await hashPassword(PASSWORD);

    await dbPool.query(
      `INSERT INTO app_users (id,email,display_name,role,status)
       VALUES ($1,$2,$3,'player','active')
       ON CONFLICT (id) DO UPDATE SET
         email=EXCLUDED.email, display_name=EXCLUDED.display_name,
         role='player', status='active', updated_at=NOW()`,
      [player.id, player.email, player.displayName]
    );

    await dbPool.query(
      `INSERT INTO auth_password_credentials (user_id,password_hash)
       VALUES ($1,$2)
       ON CONFLICT (user_id) DO UPDATE SET
         password_hash=EXCLUDED.password_hash,
         password_updated_at=NOW(), updated_at=NOW()`,
      [player.id, passwordHash]
    );

    await dbPool.query(
      `INSERT INTO player_profiles (
         user_id,username,username_normalized,display_name,region,city,timezone,
         visibility,age_confirmed_at,profile_completed_at,metadata
       )
       VALUES ($1,$2,$3,$4,'NG','Nnewi','Africa/Lagos','public',NOW(),NOW(),'{"e1_fixture":true}'::jsonb)
       ON CONFLICT (user_id) DO UPDATE SET
         username=EXCLUDED.username,
         username_normalized=EXCLUDED.username_normalized,
         display_name=EXCLUDED.display_name,
         region=EXCLUDED.region,
         city=EXCLUDED.city,
         timezone=EXCLUDED.timezone,
         visibility=EXCLUDED.visibility,
         age_confirmed_at=COALESCE(player_profiles.age_confirmed_at,NOW()),
         profile_completed_at=COALESCE(player_profiles.profile_completed_at,NOW()),
         metadata=player_profiles.metadata||'{"e1_fixture":true}'::jsonb,
         updated_at=NOW()`,
      [player.id, player.username, player.username.toLowerCase(), player.displayName]
    );

    await dbPool.query(
      `INSERT INTO user_game_accounts (
         user_id,game_id,handle,handle_normalized,external_uid,platform,region,
         status,is_primary,verified_at,metadata
       )
       VALUES ($1,$2,$3,$4,$5,'mobile','NG','verified',true,NOW(),'{"e1_fixture":true}'::jsonb)
       ON CONFLICT (user_id,game_id,handle_normalized) DO UPDATE SET
         status='verified',
         is_primary=true,
         verified_at=COALESCE(user_game_accounts.verified_at,NOW()),
         metadata=user_game_accounts.metadata||'{"e1_fixture":true}'::jsonb,
         updated_at=NOW()`,
      [player.id, gameId, player.handle, player.handle.toLowerCase(), `${player.handle}-uid`]
    );
  }

  const summary = await dbPool.query(
    `SELECT au.id,au.email,pp.username,uga.handle,uga.status AS game_account_status,uga.is_primary
     FROM app_users au
     JOIN player_profiles pp ON pp.user_id=au.id
     JOIN user_game_accounts uga ON uga.user_id=au.id
     WHERE au.id IN ('e1-player-a','e1-player-b')
     ORDER BY au.id`
  );

  console.log("E1_RUNTIME_FIXTURE=PASS");
  console.log(JSON.stringify(summary.rows, null, 2));
  console.log(`E1_PLAYER_PASSWORD=${PASSWORD}`);
}

main()
  .catch((error) => {
    console.error("E1_RUNTIME_FIXTURE=FAIL");
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await dbPool.end();
  });
