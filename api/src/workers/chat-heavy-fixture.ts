import { dbPool } from "../config/db.js";
import { hashPassword } from "../services/passwordService.js";

const fixtureSlug = process.env.CHAT_HEAVY_FIXTURE_SLUG ?? "chat_load_lab";
const messageCount = Number(process.env.CHAT_HEAVY_MESSAGE_COUNT ?? 5000);
const userCount = Number(process.env.CHAT_HEAVY_USER_COUNT ?? 40);
const realtimeCount = Number(process.env.CHAT_HEAVY_REALTIME_COUNT ?? 2000);
const fixturePassword = process.env.CHAT_HEAVY_USER_PASSWORD ?? "SkillsroomLoadTest!2026";

function userId(index: number) {
  return `chat-load-user-${String(index).padStart(3, "0")}`;
}

async function main() {
  if (!Number.isInteger(messageCount) || messageCount < 1000) throw new Error("CHAT_HEAVY_MESSAGE_COUNT must be at least 1000.");
  if (!Number.isInteger(userCount) || userCount < 2) throw new Error("CHAT_HEAVY_USER_COUNT must be at least 2.");

  const client = await dbPool.connect();
  try {
    await client.query("BEGIN");

    const ownerId = userId(1);
    const users = Array.from({ length: userCount }, (_, index) => ({
      id: userId(index + 1),
      email: `chat-load-${index + 1}@skillsroom.local`,
      displayName: `Chat Load User ${index + 1}`,
      username: `chatload${String(index + 1).padStart(3, "0")}`
    }));

    await client.query(
      `INSERT INTO app_users (id, email, display_name, role, status, moderation_status, email_verified, email_verified_at, created_at, updated_at)
       SELECT u.id, u.email, u.display_name, CASE WHEN u.ordinal = 1 THEN 'owner'::user_role ELSE 'player'::user_role END, 'active'::account_status, 'clear', true, NOW(), NOW(), NOW()
       FROM jsonb_to_recordset($1::jsonb) AS u(id text, email text, display_name text, ordinal int)
       ON CONFLICT (id) DO UPDATE
         SET email = EXCLUDED.email,
             display_name = EXCLUDED.display_name,
             status = 'active'::account_status,
             moderation_status = 'clear',
             updated_at = NOW()`,
      [JSON.stringify(users.map((user, index) => ({ id: user.id, email: user.email, display_name: user.displayName, ordinal: index + 1 })))]
    );

    await client.query(
      `INSERT INTO player_profiles (user_id, username, username_normalized, display_name, region, timezone, profile_completed_at, age_confirmed_at, metadata, created_at, updated_at)
       SELECT u.id, u.username, LOWER(u.username), u.display_name, 'NG', 'Africa/Lagos', NOW(), NOW(), '{"fixture":"chat-heavy"}'::jsonb, NOW(), NOW()
       FROM jsonb_to_recordset($1::jsonb) AS u(id text, username text, display_name text)
       ON CONFLICT (user_id) DO UPDATE
         SET username = EXCLUDED.username,
             username_normalized = EXCLUDED.username_normalized,
             display_name = EXCLUDED.display_name,
             profile_completed_at = COALESCE(player_profiles.profile_completed_at, NOW()),
             age_confirmed_at = COALESCE(player_profiles.age_confirmed_at, NOW()),
             metadata = player_profiles.metadata || EXCLUDED.metadata,
             updated_at = NOW()`,
      [JSON.stringify(users.map((user) => ({ id: user.id, username: user.username, display_name: user.displayName })))]
    );

    const fixturePasswordHash = await hashPassword(fixturePassword);
    await client.query(
      `INSERT INTO auth_password_credentials (user_id, password_hash)
       SELECT u.id, $2
       FROM jsonb_to_recordset($1::jsonb) AS u(id text)
       ON CONFLICT (user_id) DO UPDATE
         SET password_hash = EXCLUDED.password_hash,
             updated_at = NOW()`,
      [JSON.stringify(users.map((user) => ({ id: user.id }))), fixturePasswordHash]
    );

    const channelResult = await client.query<{ id: string }>(
      `INSERT INTO chat_channels (slug, channel_type, visibility, status, title, description, created_by_user_id, metadata, created_at, updated_at)
       VALUES ($1, 'group', 'members', 'active', 'Chat Load Lab', 'Heavy chat fixture for profiling mobile and web chat hot paths.', $2, '{"fixture":"chat-heavy"}'::jsonb, NOW(), NOW())
       ON CONFLICT (slug) DO UPDATE
         SET status = 'active'::chat_channel_status,
             title = EXCLUDED.title,
             description = EXCLUDED.description,
             metadata = chat_channels.metadata || EXCLUDED.metadata,
             updated_at = NOW()
       RETURNING id`,
      [fixtureSlug, ownerId]
    );
    const channelId = channelResult.rows[0]?.id;
    if (!channelId) throw new Error("Failed to create/load heavy chat fixture channel.");

    await client.query(
      `INSERT INTO chat_memberships (channel_id, user_id, role, status, last_read_at, last_seen_at, notification_level, dm_notification_level, push_enabled, metadata, joined_at, updated_at)
       SELECT $1::uuid, u.id, CASE WHEN u.ordinal = 1 THEN 'owner'::chat_membership_role WHEN u.ordinal <= 4 THEN 'moderator'::chat_membership_role ELSE 'member'::chat_membership_role END, 'active'::chat_membership_status,
              NOW() - INTERVAL '2 minutes', NOW() - ((u.ordinal % 180) || ' seconds')::interval, 'all', 'all', true, '{"fixture":"chat-heavy"}'::jsonb, NOW() - INTERVAL '14 days', NOW()
       FROM jsonb_to_recordset($2::jsonb) AS u(id text, ordinal int)
       ON CONFLICT (channel_id, user_id) DO UPDATE
         SET status = 'active'::chat_membership_status,
             role = EXCLUDED.role,
             last_read_at = EXCLUDED.last_read_at,
             last_seen_at = EXCLUDED.last_seen_at,
             notification_level = 'all',
             push_enabled = true,
             metadata = chat_memberships.metadata || EXCLUDED.metadata,
             updated_at = NOW()`,
      [channelId, JSON.stringify(users.map((user, index) => ({ id: user.id, ordinal: index + 1 })))]
    );

    const seedBodies = [
      "GG. Rotating through ranked room pressure with clean evidence.",
      "Can someone review this result before payout?",
      "The champions are coming and this channel should stay fast.",
      "Uploading proof, checking reactions, mentions, and thread counts.",
      "Search performance should survive real chat traffic.",
      "This is a poll marker and attachment-heavy mobile render test.",
      "Reply flow, bookmarks, pins, and realtime updates all need scale.",
      "Skillsroom load fixture message for profiling list and search queries."
    ];

    await client.query(
      `WITH fixture_users AS (
         SELECT user_id, ROW_NUMBER() OVER (ORDER BY user_id) AS rn FROM chat_memberships WHERE channel_id = $1 AND status = 'active'
       ), generated AS (
         SELECT gs AS seq,
                (SELECT user_id FROM fixture_users WHERE rn = ((gs - 1) % $3) + 1) AS sender_user_id,
                $2 || '-' || gs::text AS client_message_id,
                ($4::text[])[((gs - 1) % array_length($4::text[], 1)) + 1] || ' #' || gs::text AS body,
                NOW() - (($5 - gs) || ' seconds')::interval AS created_at
         FROM generate_series(1, $5) gs
       )
       INSERT INTO chat_messages (channel_id, sender_user_id, message_kind, status, body, body_hash, client_message_id, metadata, mentions, link_preview, created_at, updated_at)
       SELECT $1, sender_user_id, 'user', CASE WHEN seq % 97 = 0 THEN 'deleted'::chat_message_status ELSE 'visible'::chat_message_status END,
              body, md5(body), client_message_id, jsonb_build_object('fixture', 'chat-heavy', 'seq', seq),
              CASE WHEN seq % 11 = 0 THEN jsonb_build_array(jsonb_build_object('user_id', (SELECT user_id FROM fixture_users WHERE rn = ((seq + 3) % $3) + 1))) ELSE '[]'::jsonb END,
              CASE WHEN seq % 37 = 0 THEN jsonb_build_object('url', 'https://skillsroom.xyz/chat-load/' || seq::text, 'title', 'Chat load link ' || seq::text) ELSE '{}'::jsonb END,
              created_at, created_at
       FROM generated
       ON CONFLICT (channel_id, sender_user_id, client_message_id) WHERE client_message_id IS NOT NULL DO UPDATE
         SET body = EXCLUDED.body,
             body_hash = EXCLUDED.body_hash,
             status = EXCLUDED.status,
             metadata = EXCLUDED.metadata,
             mentions = EXCLUDED.mentions,
             link_preview = EXCLUDED.link_preview,
             updated_at = EXCLUDED.updated_at`,
      [channelId, "chat-heavy", userCount, seedBodies, messageCount]
    );

    await client.query(
      `WITH ordered AS (
         SELECT id, ROW_NUMBER() OVER (ORDER BY created_at ASC, id ASC) AS seq
         FROM chat_messages
         WHERE channel_id = $1 AND metadata->>'fixture' = 'chat-heavy'
       ), targets AS (
         SELECT child.id,
                reply.id AS reply_to_message_id,
                root.id AS thread_root_message_id
         FROM ordered child
         LEFT JOIN ordered reply ON reply.seq = child.seq - 1 AND child.seq % 9 = 0
         LEFT JOIN ordered root ON root.seq = GREATEST(1, child.seq - (child.seq % 25)) AND child.seq % 9 = 0
       )
       UPDATE chat_messages msg
       SET reply_to_message_id = targets.reply_to_message_id,
           thread_root_message_id = targets.thread_root_message_id,
           updated_at = NOW()
       FROM targets
       WHERE msg.id = targets.id`,
      [channelId]
    );

    await client.query(
      `WITH latest AS (
         SELECT id, created_at FROM chat_messages WHERE channel_id = $1 AND status = 'visible' ORDER BY created_at DESC, id DESC LIMIT 1
       )
       UPDATE chat_channels c
       SET last_message_id = latest.id,
           last_message_at = latest.created_at,
           updated_at = NOW()
       FROM latest
       WHERE c.id = $1`,
      [channelId]
    );

    await client.query(
      `INSERT INTO chat_presence (channel_id, user_id, last_seen_at, typing_until, metadata, updated_at)
       SELECT $1, user_id, NOW() - ((ROW_NUMBER() OVER (ORDER BY user_id) % 240) || ' seconds')::interval,
              CASE WHEN ROW_NUMBER() OVER (ORDER BY user_id) <= 8 THEN NOW() + INTERVAL '30 seconds' ELSE NULL END,
              '{"fixture":"chat-heavy"}'::jsonb, NOW()
       FROM chat_memberships WHERE channel_id = $1 AND status = 'active'
       ON CONFLICT (channel_id, user_id) DO UPDATE
         SET last_seen_at = EXCLUDED.last_seen_at,
             typing_until = EXCLUDED.typing_until,
             metadata = chat_presence.metadata || EXCLUDED.metadata,
             updated_at = NOW()`,
      [channelId]
    );

    await client.query(
      `WITH messages AS (
         SELECT id, ROW_NUMBER() OVER (ORDER BY created_at DESC, id DESC) AS rn
         FROM chat_messages
         WHERE channel_id = $1 AND status = 'visible' AND metadata->>'fixture' = 'chat-heavy'
         LIMIT 2000
       ), users AS (
         SELECT user_id, ROW_NUMBER() OVER (ORDER BY user_id) AS rn FROM chat_memberships WHERE channel_id = $1 AND status = 'active' LIMIT 12
       ), reactions AS (
         SELECT m.id AS message_id, u.user_id, (ARRAY['thumbs_up','gg','fire','trophy','heart','gamepad'])[((m.rn + u.rn) % 6) + 1] AS reaction
         FROM messages m
         JOIN users u ON u.rn <= CASE WHEN m.rn % 3 = 0 THEN 8 ELSE 2 END
       )
       INSERT INTO chat_message_reactions (message_id, user_id, reaction, metadata, created_at)
       SELECT message_id, user_id, reaction, '{"fixture":"chat-heavy"}'::jsonb, NOW()
       FROM reactions
       ON CONFLICT DO NOTHING`,
      [channelId]
    );

    await client.query(
      `WITH messages AS (
         SELECT id, sender_user_id, ROW_NUMBER() OVER (ORDER BY created_at DESC, id DESC) AS rn
         FROM chat_messages
         WHERE channel_id = $1 AND status = 'visible' AND metadata->>'fixture' = 'chat-heavy'
         LIMIT 800
       )
       INSERT INTO chat_attachments (channel_id, message_id, uploader_user_id, attachment_type, status, storage_key, mime_type, byte_size, width, height, sha256, original_name, alt_text, metadata, ready_at, attached_at, expires_at, created_at, updated_at)
       SELECT $1, id, sender_user_id,
              CASE WHEN rn % 5 = 0 THEN 'document' ELSE 'image' END,
              'ready',
              'chat-heavy/' || $1::text || '/' || rn::text,
              CASE WHEN rn % 5 = 0 THEN 'application/pdf' ELSE 'image/jpeg' END,
              CASE WHEN rn % 5 = 0 THEN 293000 ELSE 180000 + rn END,
              CASE WHEN rn % 5 = 0 THEN NULL ELSE 1280 END,
              CASE WHEN rn % 5 = 0 THEN NULL ELSE 720 END,
              substring(md5($1::text || ':' || rn::text) || md5(rn::text || ':' || $1::text) from 1 for 64),
              CASE WHEN rn % 5 = 0 THEN 'load-proof-' || rn::text || '.pdf' ELSE 'load-proof-' || rn::text || '.jpg' END,
              'Heavy chat fixture attachment ' || rn::text,
              jsonb_build_object('fixture', 'chat-heavy', 'rn', rn), NOW(), NOW(), NOW() + INTERVAL '30 days', NOW(), NOW()
       FROM messages
       WHERE rn % 20 = 0 OR rn % 37 = 0
       ON CONFLICT (storage_key) WHERE storage_key IS NOT NULL DO UPDATE
         SET message_id = EXCLUDED.message_id,
             status = 'ready'::chat_attachment_status,
             metadata = EXCLUDED.metadata,
             updated_at = NOW()`,
      [channelId]
    );

    await client.query(
      `WITH poll_messages AS (
         SELECT id, sender_user_id, ROW_NUMBER() OVER (ORDER BY created_at DESC, id DESC) AS rn
         FROM chat_messages
         WHERE channel_id = $1 AND status = 'visible' AND metadata->>'fixture' = 'chat-heavy'
         LIMIT 1000
       )
       INSERT INTO chat_polls (channel_id, message_id, created_by_user_id, question, allow_multiple, status, closes_at, metadata, created_at, updated_at)
       SELECT $1, id, sender_user_id, 'Which result flow should be tested for batch ' || rn::text || '?', false, 'open', NOW() + INTERVAL '7 days', jsonb_build_object('fixture', 'chat-heavy', 'rn', rn), NOW(), NOW()
       FROM poll_messages
       WHERE rn % 100 = 0
       ON CONFLICT (message_id) DO UPDATE
         SET question = EXCLUDED.question,
             status = 'open'::chat_poll_status,
             metadata = EXCLUDED.metadata,
             updated_at = NOW()`,
      [channelId]
    );

    await client.query(
      `WITH labels AS (
         SELECT * FROM (VALUES (0, 'Result proof'), (1, 'Thread review'), (2, 'Wallet settlement'), (3, 'Live update')) AS v(option_order, label)
       ), polls AS (
         SELECT id FROM chat_polls WHERE channel_id = $1 AND metadata->>'fixture' = 'chat-heavy'
       )
       INSERT INTO chat_poll_options (poll_id, option_order, label, created_at)
       SELECT p.id, l.option_order, l.label, NOW()
       FROM polls p CROSS JOIN labels l
       WHERE NOT EXISTS (SELECT 1 FROM chat_poll_options existing WHERE existing.poll_id = p.id AND existing.option_order = l.option_order)`,
      [channelId]
    );

    await client.query(
      `WITH fixture_users AS (
         SELECT user_id, ROW_NUMBER() OVER (ORDER BY user_id) AS rn FROM chat_memberships WHERE channel_id = $1 AND status = 'active' LIMIT 20
       ), options AS (
         SELECT p.id AS poll_id, o.id AS option_id, ROW_NUMBER() OVER (PARTITION BY p.id ORDER BY o.option_order) AS option_rn
         FROM chat_polls p
         INNER JOIN chat_poll_options o ON o.poll_id = p.id
         WHERE p.channel_id = $1 AND p.metadata->>'fixture' = 'chat-heavy'
       )
       INSERT INTO chat_poll_votes (poll_id, option_id, user_id, created_at)
       SELECT o.poll_id, o.option_id, u.user_id, NOW()
       FROM options o
       INNER JOIN fixture_users u ON o.option_rn = ((u.rn - 1) % 4) + 1
       ON CONFLICT DO NOTHING`,
      [channelId]
    );

    await client.query(
      `WITH messages AS (
         SELECT id, ROW_NUMBER() OVER (ORDER BY created_at DESC, id DESC) AS rn
         FROM chat_messages
         WHERE channel_id = $1 AND status = 'visible' AND metadata->>'fixture' = 'chat-heavy'
         LIMIT 700
       ), users AS (
         SELECT user_id, ROW_NUMBER() OVER (ORDER BY user_id) AS rn FROM chat_memberships WHERE channel_id = $1 AND status = 'active' LIMIT 10
       )
       INSERT INTO chat_message_bookmarks (user_id, message_id, channel_id, created_at)
       SELECT users.user_id, messages.id, $1, NOW()
       FROM messages
       JOIN users ON users.rn = ((messages.rn - 1) % 10) + 1
       WHERE messages.rn % 7 = 0
       ON CONFLICT DO NOTHING`,
      [channelId]
    );

    await client.query(
      `DELETE FROM realtime_events
       WHERE payload->>'fixture' = 'chat-heavy'
         AND payload->>'channel_id' = $1::text`,
      [channelId]
    );

    await client.query(
      `WITH users AS (
         SELECT user_id, ROW_NUMBER() OVER (ORDER BY user_id) AS rn FROM chat_memberships WHERE channel_id = $1 AND status = 'active'
       ), events AS (
         SELECT gs AS seq,
                (SELECT user_id FROM users WHERE rn = ((gs - 1) % $2) + 1) AS user_id
         FROM generate_series(1, $3) gs
       )
       INSERT INTO realtime_events (audience, user_id, actor_user_id, event_type, entity_type, entity_id, payload, created_at)
       SELECT 'user', user_id, $4, CASE WHEN seq % 5 = 0 THEN 'chat.presence.changed' ELSE 'chat.message.created' END,
              'chat_message', $1::text, jsonb_build_object('fixture', 'chat-heavy', 'seq', seq, 'channel_id', $1), NOW() - (($3 - seq) || ' seconds')::interval
       FROM events`,
      [channelId, userCount, realtimeCount, ownerId]
    );

    await client.query("COMMIT");

    const summary = await dbPool.query(
      `SELECT
         (SELECT COUNT(*)::int FROM chat_messages WHERE channel_id = $1 AND metadata->>'fixture' = 'chat-heavy') AS messages,
         (SELECT COUNT(*)::int FROM chat_message_reactions r INNER JOIN chat_messages m ON m.id = r.message_id WHERE m.channel_id = $1 AND r.metadata->>'fixture' = 'chat-heavy') AS reactions,
         (SELECT COUNT(*)::int FROM chat_attachments WHERE channel_id = $1 AND metadata->>'fixture' = 'chat-heavy') AS attachments,
         (SELECT COUNT(*)::int FROM chat_polls WHERE channel_id = $1 AND metadata->>'fixture' = 'chat-heavy') AS polls,
         (SELECT COUNT(*)::int FROM chat_message_bookmarks WHERE channel_id = $1) AS bookmarks,
         (SELECT COUNT(*)::int FROM chat_presence WHERE channel_id = $1) AS presence`,
      [channelId]
    );

    console.log({ slug: fixtureSlug, channel_id: channelId, ...summary.rows[0] });
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
    await dbPool.end();
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
