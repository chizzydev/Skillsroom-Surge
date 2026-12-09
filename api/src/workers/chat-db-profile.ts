import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { dbPool } from "../config/db.js";

type ExplainPlan = Record<string, unknown> & {
  "Node Type"?: string;
  "Actual Rows"?: number;
  "Actual Total Time"?: number;
  "Shared Hit Blocks"?: number;
  "Shared Read Blocks"?: number;
  Plans?: ExplainPlan[];
};

type ExplainPayload = {
  Plan: ExplainPlan;
  "Planning Time"?: number;
  "Execution Time"?: number;
};

type ProfileResult = {
  label: string;
  planning_ms: number;
  execution_ms: number;
  root_node: string;
  actual_rows: number;
  shared_hit_blocks: number;
  shared_read_blocks: number;
  slow: boolean;
  plan: ExplainPayload;
};

type Fixture = {
  user_id: string;
  user_role: string;
  channel_id: string;
  channel_slug: string;
  message_count: number;
  search_term: string;
  oldest_cursor_created_at: string | null;
  oldest_cursor_id: string | null;
  latest_realtime_id: string | null;
};

const slowThresholdMs = Number(process.env.DB_PROFILE_SLOW_MS ?? 100);
const messageLimit = Number(process.env.DB_PROFILE_MESSAGE_LIMIT ?? 80);
const searchLimit = Number(process.env.DB_PROFILE_SEARCH_LIMIT ?? 30);
const realtimeLimit = Number(process.env.DB_PROFILE_REALTIME_LIMIT ?? 100);
const heavyMessageThreshold = Number(process.env.DB_PROFILE_HEAVY_MESSAGE_THRESHOLD ?? 1000);

function isOperatorRole(role: string) {
  return ["support", "moderator", "admin", "owner"].includes(role);
}

function planNumber(plan: ExplainPlan, key: string) {
  const value = plan[key];
  return typeof value === "number" ? value : 0;
}

function summarizeBuffers(plan: ExplainPlan): { shared_hit_blocks: number; shared_read_blocks: number } {
  const childTotals = (plan.Plans ?? []).reduce<{ shared_hit_blocks: number; shared_read_blocks: number }>(
    (total, child) => {
      const childSummary = summarizeBuffers(child);
      return {
        shared_hit_blocks: total.shared_hit_blocks + childSummary.shared_hit_blocks,
        shared_read_blocks: total.shared_read_blocks + childSummary.shared_read_blocks
      };
    },
    { shared_hit_blocks: 0, shared_read_blocks: 0 }
  );

  return {
    shared_hit_blocks: planNumber(plan, "Shared Hit Blocks") + childTotals.shared_hit_blocks,
    shared_read_blocks: planNumber(plan, "Shared Read Blocks") + childTotals.shared_read_blocks
  };
}

async function explain(label: string, sql: string, params: unknown[]): Promise<ProfileResult> {
  const result = await dbPool.query<{ "QUERY PLAN": ExplainPayload[] }>(
    `EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) ${sql}`,
    params
  );
  const payload = result.rows[0]?.["QUERY PLAN"]?.[0];
  if (!payload) throw new Error(`No EXPLAIN payload returned for ${label}`);

  const buffers = summarizeBuffers(payload.Plan);
  const executionMs = payload["Execution Time"] ?? 0;
  return {
    label,
    planning_ms: payload["Planning Time"] ?? 0,
    execution_ms: executionMs,
    root_node: payload.Plan["Node Type"] ?? "unknown",
    actual_rows: planNumber(payload.Plan, "Actual Rows"),
    shared_hit_blocks: buffers.shared_hit_blocks,
    shared_read_blocks: buffers.shared_read_blocks,
    slow: executionMs >= slowThresholdMs,
    plan: payload
  };
}

async function loadFixture(): Promise<Fixture> {
  const fixture = await dbPool.query<Fixture>(
    `WITH candidate_channels AS (
       SELECT
         c.id AS channel_id,
         c.slug AS channel_slug,
         COUNT(DISTINCT msg.id)::int AS message_count
       FROM chat_channels c
       INNER JOIN chat_memberships cm
         ON cm.channel_id = c.id
        AND cm.status IN ('active', 'muted')
       LEFT JOIN chat_messages msg
         ON msg.channel_id = c.id
        AND msg.status IN ('visible', 'deleted')
       WHERE c.status <> 'archived'
       GROUP BY c.id, c.slug
       ORDER BY COUNT(msg.id) DESC, MAX(c.last_message_at) DESC NULLS LAST, MAX(c.created_at) DESC
       LIMIT 1
     ),
     candidate_user AS (
       SELECT cm.user_id, COALESCE(au.role::text, 'player') AS user_role
       FROM candidate_channels cc
       INNER JOIN chat_memberships cm
         ON cm.channel_id = cc.channel_id
        AND cm.status IN ('active', 'muted')
       INNER JOIN app_users au ON au.id = cm.user_id
       ORDER BY cm.last_seen_at DESC NULLS LAST, cm.updated_at DESC
       LIMIT 1
     ),
     oldest_page_cursor AS (
       SELECT page.created_at AS oldest_cursor_created_at, page.id AS oldest_cursor_id
       FROM (
         SELECT msg.id, msg.created_at
         FROM candidate_channels cc
         INNER JOIN chat_messages msg ON msg.channel_id = cc.channel_id
         WHERE msg.status IN ('visible', 'deleted')
         ORDER BY msg.created_at DESC, msg.id DESC
         LIMIT $1
       ) page
       ORDER BY page.created_at ASC, page.id ASC
       LIMIT 1
     ),
     search_seed AS (
       SELECT split_part(regexp_replace(msg.body, '[^[:alnum:] ]', ' ', 'g'), ' ', 1) AS term
       FROM candidate_channels cc
       INNER JOIN chat_messages msg ON msg.channel_id = cc.channel_id
       WHERE msg.status = 'visible'
         AND length(trim(msg.body)) >= 3
       ORDER BY msg.created_at DESC
       LIMIT 1
     ),
     latest_event AS (
       SELECT re.id
       FROM realtime_events re
       INNER JOIN candidate_user cu
         ON (re.audience = 'user' AND re.user_id = cu.user_id)
         OR (cu.user_role IN ('support', 'moderator', 'admin', 'owner') AND re.audience = 'operator')
       ORDER BY re.id DESC
       OFFSET 100
       LIMIT 1
     )
     SELECT
       cu.user_id,
       cu.user_role,
       cc.channel_id,
       cc.channel_slug,
       cc.message_count,
       COALESCE(NULLIF(search_seed.term, ''), 'the') AS search_term,
       oldest_page_cursor.oldest_cursor_created_at,
       oldest_page_cursor.oldest_cursor_id,
       latest_event.id AS latest_realtime_id
     FROM candidate_channels cc
     CROSS JOIN candidate_user cu
     LEFT JOIN oldest_page_cursor ON TRUE
     LEFT JOIN search_seed ON TRUE
     LEFT JOIN latest_event ON TRUE`,
    [messageLimit]
  );

  const row = fixture.rows[0];
  if (!row) {
    throw new Error("No chat channel with an active membership was found. Seed chat data before running DB profiling.");
  }
  return row;
}

function channelListSql() {
  return `WITH visible_channels AS (
     SELECT
       c.*,
       m.status AS membership_status,
       m.role AS membership_role,
       m.last_read_at AS membership_last_read_at,
       m.last_seen_at AS membership_last_seen_at,
       m.notification_level AS membership_notification_level,
       m.dm_notification_level AS membership_dm_notification_level,
       m.push_enabled AS membership_push_enabled
     FROM chat_channels c
     LEFT JOIN chat_memberships m
       ON m.channel_id = c.id
      AND m.user_id = $1
     WHERE c.status <> 'archived'
       AND (
         c.visibility = 'public'
         OR c.channel_type = 'lobby'
         OR m.status IN ('active', 'muted')
       )
   ),
   unread_counts AS (
     SELECT msg.channel_id, COUNT(*)::int AS count
     FROM chat_messages msg
     INNER JOIN visible_channels vc ON vc.id = msg.channel_id
     WHERE msg.status = 'visible'
       AND msg.sender_user_id IS DISTINCT FROM $1
       AND (
         vc.membership_last_read_at IS NULL
         OR msg.created_at > vc.membership_last_read_at
       )
     GROUP BY msg.channel_id
   ),
   online_counts AS (
     SELECT cp.channel_id, COUNT(*)::int AS count
     FROM chat_presence cp
     INNER JOIN visible_channels vc ON vc.id = cp.channel_id
     WHERE cp.last_seen_at >= NOW() - INTERVAL '90 seconds'
     GROUP BY cp.channel_id
   )
   SELECT
     vc.*,
     last_msg.body AS last_message_body,
     last_msg.sender_user_id AS last_message_sender_user_id,
     COALESCE(last_sender_profile.display_name, last_sender_profile.username, last_sender.display_name, CASE WHEN last_msg.id IS NULL THEN NULL ELSE 'Skillsroom player' END) AS last_message_sender_label,
     dm_peer_membership.user_id AS dm_peer_user_id,
     dm_peer_profile.username AS dm_peer_username,
     COALESCE(dm_peer_profile.display_name, dm_peer_user.display_name) AS dm_peer_display_name,
     COALESCE(dm_peer_profile.display_name, dm_peer_profile.username, dm_peer_user.display_name) AS dm_peer_label,
     COALESCE(unread.count, 0)::int AS unread_count,
     COALESCE(online.count, 0)::int AS online_count
   FROM visible_channels vc
   LEFT JOIN chat_messages last_msg
     ON last_msg.id = vc.last_message_id
    AND last_msg.status = 'visible'
   LEFT JOIN app_users last_sender
     ON last_sender.id = last_msg.sender_user_id
   LEFT JOIN player_profiles last_sender_profile
     ON last_sender_profile.user_id = last_msg.sender_user_id
    AND last_sender.status = 'active'
    AND COALESCE(last_sender.moderation_status, 'clear') NOT IN ('restricted', 'suspended', 'banned')
   LEFT JOIN chat_memberships dm_peer_membership
     ON dm_peer_membership.channel_id = vc.id
    AND vc.channel_type = 'dm'
    AND dm_peer_membership.user_id <> $1
    AND dm_peer_membership.status IN ('active', 'muted')
   LEFT JOIN app_users dm_peer_user
     ON dm_peer_user.id = dm_peer_membership.user_id
    AND dm_peer_user.status = 'active'
    AND COALESCE(dm_peer_user.moderation_status, 'clear') NOT IN ('restricted', 'suspended', 'banned')
   LEFT JOIN player_profiles dm_peer_profile
     ON dm_peer_profile.user_id = dm_peer_membership.user_id
   LEFT JOIN unread_counts unread ON unread.channel_id = vc.id
   LEFT JOIN online_counts online ON online.channel_id = vc.id
   ORDER BY
     CASE vc.slug WHEN 'global_lobby' THEN 0 WHEN 'feedback' THEN 1 ELSE 2 END,
     CASE vc.channel_type WHEN 'game' THEN 0 WHEN 'group' THEN 1 WHEN 'tournament' THEN 2 WHEN 'match_room' THEN 3 ELSE 4 END,
     vc.last_message_at DESC NULLS LAST,
     vc.created_at DESC`;
}

function messageListSql() {
  return `SELECT
     msg.*,
     CASE
       WHEN au.status = 'active'
         AND COALESCE(au.moderation_status, 'clear') NOT IN ('restricted', 'suspended', 'banned')
       THEN pp.username
       ELSE NULL
     END AS sender_username,
     CASE
       WHEN au.status = 'active'
         AND COALESCE(au.moderation_status, 'clear') NOT IN ('restricted', 'suspended', 'banned')
       THEN COALESCE(pp.display_name, au.display_name)
       ELSE NULL
     END AS sender_display_name,
     CASE WHEN reply.status = 'deleted' THEN 'This message was deleted.' ELSE reply.body END AS reply_to_body,
     reply.status AS reply_to_status,
     reply.sender_user_id AS reply_to_sender_user_id,
     COALESCE(reply_profile.display_name, reply_profile.username, reply_user.display_name, CASE WHEN reply.id IS NULL THEN NULL ELSE 'Skillsroom player' END) AS reply_to_sender_label,
     COALESCE(reaction_summary.reactions, '[]'::jsonb) AS reactions,
     pin.pinned_at,
     pin.pinned_by_user_id
   FROM chat_messages msg
   LEFT JOIN app_users au ON au.id = msg.sender_user_id
   LEFT JOIN player_profiles pp ON pp.user_id = msg.sender_user_id
   LEFT JOIN chat_messages reply
     ON reply.id = msg.reply_to_message_id
   LEFT JOIN app_users reply_user ON reply_user.id = reply.sender_user_id
   LEFT JOIN player_profiles reply_profile
     ON reply_profile.user_id = reply.sender_user_id
    AND reply_user.status = 'active'
    AND COALESCE(reply_user.moderation_status, 'clear') NOT IN ('restricted', 'suspended', 'banned')
   LEFT JOIN LATERAL (
     SELECT jsonb_agg(
       jsonb_build_object(
         'reaction', grouped.reaction,
         'count', grouped.count,
         'reacted_by_me', grouped.reacted_by_me
       )
       ORDER BY grouped.count DESC, grouped.reaction ASC
     ) AS reactions
     FROM (
       SELECT
         reaction,
         COUNT(*)::int AS count,
         BOOL_OR(user_id = $5) AS reacted_by_me
       FROM chat_message_reactions
       WHERE message_id = msg.id
       GROUP BY reaction
     ) grouped
   ) reaction_summary ON TRUE
   LEFT JOIN chat_pinned_messages pin
     ON pin.message_id = msg.id
    AND pin.channel_id = msg.channel_id
    AND pin.unpinned_at IS NULL
    AND (pin.expires_at IS NULL OR pin.expires_at > NOW())
   WHERE msg.channel_id = $1
     AND msg.status IN ('visible', 'deleted')
     AND ($2::timestamptz IS NULL OR msg.created_at < $2)
     AND ($3::timestamptz IS NULL OR msg.created_at > $3)
     AND ($6::timestamptz IS NULL OR (msg.created_at, msg.id) < ($6::timestamptz, $7::uuid))
   ORDER BY msg.created_at DESC, msg.id DESC
   LIMIT $4`;
}

function searchSql() {
  return `SELECT
     msg.*,
     CASE
       WHEN au.status = 'active'
         AND COALESCE(au.moderation_status, 'clear') NOT IN ('restricted', 'suspended', 'banned')
       THEN pp.username
       ELSE NULL
     END AS sender_username,
     CASE
       WHEN au.status = 'active'
         AND COALESCE(au.moderation_status, 'clear') NOT IN ('restricted', 'suspended', 'banned')
       THEN COALESCE(pp.display_name, au.display_name)
       ELSE NULL
     END AS sender_display_name,
     CASE WHEN reply.status = 'deleted' THEN 'This message was deleted.' ELSE reply.body END AS reply_to_body,
     reply.status AS reply_to_status,
     reply.sender_user_id AS reply_to_sender_user_id,
     COALESCE(reply_profile.display_name, reply_profile.username, reply_user.display_name, CASE WHEN reply.id IS NULL THEN NULL ELSE 'Skillsroom player' END) AS reply_to_sender_label,
     COALESCE(reaction_summary.reactions, '[]'::jsonb) AS reactions,
     pin.pinned_at,
     pin.pinned_by_user_id
   FROM chat_messages msg
   LEFT JOIN app_users au ON au.id = msg.sender_user_id
   LEFT JOIN player_profiles pp ON pp.user_id = msg.sender_user_id
   LEFT JOIN chat_messages reply ON reply.id = msg.reply_to_message_id
   LEFT JOIN app_users reply_user ON reply_user.id = reply.sender_user_id
   LEFT JOIN player_profiles reply_profile
     ON reply_profile.user_id = reply.sender_user_id
    AND reply_user.status = 'active'
    AND COALESCE(reply_user.moderation_status, 'clear') NOT IN ('restricted', 'suspended', 'banned')
   LEFT JOIN LATERAL (
     SELECT jsonb_agg(
       jsonb_build_object(
         'reaction', grouped.reaction,
         'count', grouped.count,
         'reacted_by_me', grouped.reacted_by_me
       ) ORDER BY grouped.count DESC, grouped.reaction ASC
     ) AS reactions
     FROM (
       SELECT reaction, COUNT(*)::int AS count, BOOL_OR(user_id = $13) AS reacted_by_me
       FROM chat_message_reactions
       WHERE message_id = msg.id
       GROUP BY reaction
     ) grouped
   ) reaction_summary ON TRUE
   LEFT JOIN chat_pinned_messages pin
     ON pin.message_id = msg.id
    AND pin.channel_id = msg.channel_id
    AND pin.unpinned_at IS NULL
    AND (pin.expires_at IS NULL OR pin.expires_at > NOW())
   WHERE msg.channel_id = $1
     AND msg.status = 'visible'
     AND ($2::text IS NULL OR msg.search_vector @@ websearch_to_tsquery('simple', $2) OR msg.body ILIKE '%' || $2 || '%')
     AND ($3::text IS NULL OR msg.sender_user_id::text = $3 OR LOWER(pp.username) = LOWER($3))
     AND ($4::timestamptz IS NULL OR msg.created_at >= $4)
     AND ($5::timestamptz IS NULL OR msg.created_at < $5)
     AND ($6::text IS NULL
       OR ($6 = 'any' AND EXISTS (SELECT 1 FROM chat_message_mentions mention WHERE mention.message_id = msg.id))
       OR ($6 = 'me' AND EXISTS (
         SELECT 1 FROM chat_message_mentions mention
         WHERE mention.message_id = msg.id AND mention.mentioned_user_id = $7
       )))
     AND ($8::boolean IS NULL OR $8 = FALSE OR msg.link_preview ? 'url')
     AND ($9::boolean IS NULL OR $9 = FALSE OR pin.id IS NOT NULL)
     AND ($10::timestamptz IS NULL OR (msg.created_at, msg.id) < ($10::timestamptz, $11::uuid))
   ORDER BY msg.created_at DESC, msg.id DESC
   LIMIT $12`;
}

function presenceSql() {
  return `SELECT
     cp.*,
     CASE
       WHEN au.status = 'active'
         AND COALESCE(au.moderation_status, 'clear') NOT IN ('restricted', 'suspended', 'banned')
       THEN pp.username
       ELSE NULL
     END AS username,
     CASE
       WHEN au.status = 'active'
         AND COALESCE(au.moderation_status, 'clear') NOT IN ('restricted', 'suspended', 'banned')
       THEN COALESCE(pp.display_name, au.display_name)
       ELSE NULL
     END AS display_name
   FROM chat_presence cp
   INNER JOIN app_users au ON au.id = cp.user_id
   LEFT JOIN player_profiles pp ON pp.user_id = cp.user_id
   WHERE cp.channel_id = $1
     AND cp.last_seen_at >= NOW() - INTERVAL '5 minutes'
   ORDER BY cp.last_seen_at DESC
   LIMIT 60`;
}

function realtimeSql() {
  return `SELECT *
   FROM realtime_events
   WHERE id > COALESCE($2::bigint, 0)
     AND (
       (audience = 'user' AND user_id = $1)
       OR ($3::boolean = TRUE AND audience = 'operator')
     )
   ORDER BY id ASC
   LIMIT $4`;
}

const listHydrationQueries = {
  thread_reply_counts: `SELECT thread_root_message_id AS root_id, COUNT(*)::int AS count
    FROM chat_messages
    WHERE thread_root_message_id = ANY($1::uuid[]) AND status IN ('visible', 'deleted')
    GROUP BY thread_root_message_id`,
  attachment_summaries: `SELECT
      message_id,
      COUNT(*)::int AS attachment_count,
      (jsonb_agg(
        jsonb_build_object(
          'id', id,
          'attachment_type', attachment_type,
          'status', status,
          'mime_type', mime_type,
          'byte_size', byte_size,
          'width', width,
          'height', height,
          'original_name', original_name,
          'alt_text', alt_text,
          'created_at', created_at
        )
        ORDER BY created_at ASC, id ASC
      )->0) AS attachment_preview
    FROM chat_attachments
    WHERE message_id = ANY($1::uuid[])
      AND status IN ('ready', 'attached')
    GROUP BY message_id`,
  poll_summaries: `SELECT
      p.message_id,
      p.id,
      p.channel_id,
      p.question,
      p.allow_multiple,
      p.status,
      p.closes_at,
      p.closed_at,
      p.created_at,
      p.updated_at,
      COALESCE(v.total_votes, 0)::int AS total_votes
    FROM chat_polls p
    LEFT JOIN LATERAL (
      SELECT COUNT(*)::int AS total_votes
      FROM chat_poll_votes pv
      WHERE pv.poll_id = p.id
    ) v ON TRUE
    WHERE p.message_id = ANY($1::uuid[])`,
  bookmarks: `SELECT message_id FROM chat_message_bookmarks WHERE user_id = $1 AND message_id = ANY($2::uuid[])`
};

async function newestPageMessageIds(channelId: string, viewerUserId: string) {
  const result = await dbPool.query<{ id: string }>(messageListSql(), [
    channelId,
    null,
    null,
    messageLimit,
    viewerUserId,
    null,
    null
  ]);
  return result.rows.map((row) => row.id);
}

async function main() {
  const fixture = await loadFixture();
  const messageIds = await newestPageMessageIds(fixture.channel_id, fixture.user_id);
  const reportStartedAt = new Date();
  const results: ProfileResult[] = [];

  const fixtureWarning =
    fixture.message_count < heavyMessageThreshold
      ? `Fixture channel has ${fixture.message_count} messages, below heavy threshold ${heavyMessageThreshold}. Treat timings as smoke-profile results until heavy chat data is seeded.`
      : null;

  console.log(`Profiling chat DB hot paths for channel ${fixture.channel_slug} (${fixture.message_count} messages).`);
  console.log(`Actor: ${fixture.user_id} (${fixture.user_role}); slow threshold: ${slowThresholdMs}ms.`);
  if (fixtureWarning) console.warn(`WARNING ${fixtureWarning}`);

  results.push(await explain("channel_list", channelListSql(), [fixture.user_id]));
  results.push(await explain("message_list_newest", messageListSql(), [fixture.channel_id, null, null, messageLimit, fixture.user_id, null, null]));

  if (fixture.oldest_cursor_created_at && fixture.oldest_cursor_id) {
    results.push(await explain("message_list_older_cursor", messageListSql(), [
      fixture.channel_id,
      null,
      null,
      messageLimit,
      fixture.user_id,
      fixture.oldest_cursor_created_at,
      fixture.oldest_cursor_id
    ]));
  }

  results.push(await explain("message_search", searchSql(), [
    fixture.channel_id,
    fixture.search_term,
    null,
    null,
    null,
    null,
    fixture.user_id,
    null,
    null,
    null,
    null,
    searchLimit,
    fixture.user_id
  ]));

  results.push(await explain("presence_list", presenceSql(), [fixture.channel_id]));
  results.push(await explain("realtime_list_visible_since", realtimeSql(), [
    fixture.user_id,
    fixture.latest_realtime_id ?? "0",
    isOperatorRole(fixture.user_role),
    realtimeLimit
  ]));

  if (messageIds.length) {
    results.push(await explain("message_list_thread_reply_counts", listHydrationQueries.thread_reply_counts, [messageIds]));
    results.push(await explain("message_list_attachment_summaries", listHydrationQueries.attachment_summaries, [messageIds]));
    results.push(await explain("message_list_poll_summaries", listHydrationQueries.poll_summaries, [messageIds]));
    results.push(await explain("message_list_bookmarks", listHydrationQueries.bookmarks, [fixture.user_id, messageIds]));
  }

  for (const result of results) {
    const marker = result.slow ? "SLOW" : "ok";
    console.log(
      `${marker.padEnd(4)} ${result.label.padEnd(34)} ${result.execution_ms.toFixed(2).padStart(8)}ms rows=${String(result.actual_rows).padStart(4)} root=${result.root_node} buffers(hit/read)=${result.shared_hit_blocks}/${result.shared_read_blocks}`
    );
  }

  const output = {
    generated_at: reportStartedAt.toISOString(),
    slow_threshold_ms: slowThresholdMs,
    heavy_message_threshold: heavyMessageThreshold,
    fixture_warning: fixtureWarning,
    fixture,
    message_ids_sampled: messageIds.length,
    results
  };
  const outputDir = path.join(process.cwd(), "docs", "db-profiles");
  await mkdir(outputDir, { recursive: true });
  const fileName = `chat-db-profile-${reportStartedAt.toISOString().replace(/[:.]/g, "-")}.json`;
  const outputPath = path.join(outputDir, fileName);
  await writeFile(outputPath, `${JSON.stringify(output, null, 2)}\n`, "utf8");
  console.log(`Saved DB profile report: ${outputPath}`);
}

main()
  .catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await dbPool.end();
  });
