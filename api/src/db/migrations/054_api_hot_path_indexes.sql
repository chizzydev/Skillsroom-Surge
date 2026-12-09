-- API hot-path indexes for player web read traffic.

-- Match room lobby, home summary, shell/detail, participant checks.
CREATE INDEX IF NOT EXISTS idx_match_rooms_status_created_id
  ON match_rooms(status, created_at DESC, id DESC);

CREATE INDEX IF NOT EXISTS idx_match_rooms_creator_status_created
  ON match_rooms(created_by_user_id, status, created_at DESC, id DESC);

CREATE INDEX IF NOT EXISTS idx_match_participants_room_status_user
  ON match_participants(match_room_id, participant_status, user_id);

CREATE INDEX IF NOT EXISTS idx_match_participants_user_status_room
  ON match_participants(user_id, participant_status, match_room_id);

CREATE INDEX IF NOT EXISTS idx_match_state_events_room_created
  ON match_state_events(match_room_id, created_at DESC, id DESC);

CREATE INDEX IF NOT EXISTS idx_manual_funding_room_status_created
  ON manual_funding_submissions(match_room_id, status, created_at DESC, id DESC);

-- Tournament board/detail slices.
CREATE INDEX IF NOT EXISTS idx_tournaments_status_starts_created
  ON tournaments(status, starts_at ASC NULLS LAST, created_at DESC, id DESC);

CREATE INDEX IF NOT EXISTS idx_tournaments_created_cursor
  ON tournaments(created_at DESC, id DESC);

CREATE INDEX IF NOT EXISTS idx_tournaments_creator_status_created
  ON tournaments(created_by_user_id, status, created_at DESC, id DESC);

CREATE INDEX IF NOT EXISTS idx_tournament_entries_tournament_status_created
  ON tournament_entries(tournament_id, status, created_at ASC, id ASC);

CREATE INDEX IF NOT EXISTS idx_tournament_entries_captain_status_created
  ON tournament_entries(captain_user_id, status, created_at DESC, id DESC);

CREATE INDEX IF NOT EXISTS idx_tournament_entry_members_user_status_tournament
  ON tournament_entry_members(user_id, status, tournament_id, entry_id);

CREATE INDEX IF NOT EXISTS idx_tournament_entry_members_tournament_entry_joined
  ON tournament_entry_members(tournament_id, entry_id, joined_at ASC);

CREATE INDEX IF NOT EXISTS idx_tournament_standings_tournament_rank_updated
  ON tournament_standings(tournament_id, rank NULLS LAST, updated_at DESC);

CREATE INDEX IF NOT EXISTS idx_tournament_matches_tournament_status_completed
  ON tournament_matches(tournament_id, status, completed_at DESC, id DESC);

CREATE INDEX IF NOT EXISTS idx_tournament_hosts_tournament_status_user
  ON tournament_hosts(tournament_id, status, user_id);

CREATE INDEX IF NOT EXISTS idx_tournament_result_reviews_tournament_created
  ON tournament_match_result_reviews(tournament_id, created_at DESC, id DESC);

-- Wallet overview/history queues.
CREATE INDEX IF NOT EXISTS idx_wallet_accounts_user_currency
  ON wallet_accounts(user_id, currency);

CREATE INDEX IF NOT EXISTS idx_wallet_ledger_account_created_id
  ON wallet_ledger_entries(wallet_account_id, created_at DESC, id DESC);

CREATE INDEX IF NOT EXISTS idx_wallet_ledger_user_created_id
  ON wallet_ledger_entries(user_id, created_at DESC, id DESC);

CREATE INDEX IF NOT EXISTS idx_wallet_topups_user_status_created
  ON wallet_topups(user_id, status, created_at DESC, id DESC);

CREATE INDEX IF NOT EXISTS idx_wallet_topups_status_created
  ON wallet_topups(status, created_at DESC, id DESC);

CREATE INDEX IF NOT EXISTS idx_wallet_payout_requests_user_status_created
  ON wallet_payout_requests(user_id, status, created_at DESC, id DESC);

CREATE INDEX IF NOT EXISTS idx_wallet_payout_requests_status_created
  ON wallet_payout_requests(status, created_at DESC, id DESC);

CREATE INDEX IF NOT EXISTS idx_wallet_holds_active_account_source
  ON wallet_holds(wallet_account_id, source_type, source_id)
  WHERE status = 'active';

-- Profile/readiness.
CREATE INDEX IF NOT EXISTS idx_user_game_accounts_user_primary_status_created
  ON user_game_accounts(user_id, is_primary DESC, status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_user_risk_flags_user_status_created
  ON user_risk_flags(user_id, status, created_at DESC);

-- Notifications and public community surfaces.
CREATE INDEX IF NOT EXISTS idx_user_notifications_user_status_created_id
  ON user_notifications(user_id, status, created_at DESC, id DESC);

CREATE INDEX IF NOT EXISTS idx_user_notifications_unread_recent
  ON user_notifications(user_id, created_at DESC, id DESC)
  WHERE status = 'unread';

CREATE INDEX IF NOT EXISTS idx_activity_feed_public_created
  ON activity_feed_items(visibility, created_at DESC, id DESC)
  WHERE visibility = 'public';

CREATE INDEX IF NOT EXISTS idx_community_announcements_status_published
  ON community_announcements(status, published_at DESC, created_at DESC, id DESC);

CREATE INDEX IF NOT EXISTS idx_community_announcements_scope_status_published
  ON community_announcements(scope, status, published_at DESC, created_at DESC, id DESC);

-- Chat list/search/thread/media after thumbnail metadata expansion.
CREATE INDEX IF NOT EXISTS idx_chat_messages_channel_search_visible
  ON chat_messages USING GIN(search_vector)
  WHERE status = 'visible';

CREATE INDEX IF NOT EXISTS idx_chat_messages_channel_visible_sender_created
  ON chat_messages(channel_id, sender_user_id, created_at DESC, id DESC)
  WHERE status = 'visible';

CREATE INDEX IF NOT EXISTS idx_chat_message_reactions_message_reaction_user
  ON chat_message_reactions(message_id, reaction, user_id);

CREATE INDEX IF NOT EXISTS idx_chat_poll_votes_poll_created
  ON chat_poll_votes(poll_id, created_at DESC);
