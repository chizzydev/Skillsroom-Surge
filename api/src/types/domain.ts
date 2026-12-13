export type MatchRoomStatus =
  | "draft"
  | "open"
  | "awaiting_funding"
  | "funding_review"
  | "funded"
  | "active"
  | "awaiting_results"
  | "under_review"
  | "disputed"
  | "settlement_pending"
  | "completed"
  | "cancelled"
  | "refunded"
  | "voided";

export type MatchChallengeVisibility = "public" | "private";
export type MatchChallengeStatus = "open" | "accepted" | "cancelled" | "expired";
export type MatchChallengeSkillLevel = "beginner" | "casual" | "competitive" | "expert" | "any";

export type LedgerEntryType =
  | "manual_funding_approved"
  | "settlement_reserved"
  | "commission_reserved"
  | "manual_payout_completed"
  | "manual_refund_completed"
  | "refund_reserved"
  | "reversal";

export type JsonRecord = Record<string, unknown>;

export type GameStatus = "active" | "paused" | "retired";

export type Game = {
  id: string;
  slug: string;
  name: string;
  platform: string;
  catalog_order: number;
  status: GameStatus;
  created_at: string;
  updated_at: string;
};

export type MatchRuleset = {
  id: string;
  game_id: string;
  slug: string;
  title: string;
  summary: string;
  rules: JsonRecord;
  evidence_requirements: JsonRecord;
  status: GameStatus;
  created_by_user_id: string | null;
  created_at: string;
  updated_at: string;
};

export type MatchParticipantSlot = "player_a" | "player_b";
export type MatchParticipantStatus = "reserved" | "joined" | "left" | "removed";
export type FundingStatus = "not_required" | "pending" | "submitted" | "approved" | "rejected" | "refunded";
export type ManualFundingSubmissionStatus = "submitted" | "approved" | "rejected" | "cancelled";
export type LedgerDirection = "debit" | "credit";
export type LedgerAccountType =
  | "platform_cash"
  | "match_escrow"
  | "commission_revenue"
  | "player_receivable"
  | "refund_liability";
export type EvidenceItemType = "screenshot" | "video" | "link" | "note";
export type ResultClaimStatus =
  | "submitted"
  | "opponent_agreed"
  | "opponent_disputed"
  | "admin_approved"
  | "admin_rejected"
  | "withdrawn";
export type ResultResponseType = "agree" | "dispute";
export type ResultProofRequestTarget = "claimant" | "opponent" | "both";
export type ResultProofRequestStatus = "pending" | "responded" | "overdue" | "cancelled";
export type ResultReviewDecision =
  | "approve_claim"
  | "approve_disputed_claim"
  | "award_opponent_after_dispute_review"
  | "approve_no_response"
  | "opponent_timeout_awarded"
  | "proof_request_timeout_awarded"
  | "reject_claim"
  | "mark_disputed"
  | "void_match";
export type TournamentResultReviewDecision =
  | "confirm_score"
  | "mark_disputed"
  | "void_match"
  | "forfeit_entry"
  | "no_show_entry"
  | "disqualify_entry";
export type SettlementStatus = "reserved" | "payout_pending" | "completed" | "cancelled";
export type PayoutStatus = "queued" | "completed" | "failed" | "cancelled";
export type RefundStatus = "queued" | "completed" | "failed" | "cancelled";
export type WalletAccountStatus = "active" | "frozen" | "closed";
export type WalletBalanceBucket = "available" | "locked" | "winnings";
export type WalletLedgerDirection = "credit" | "debit";
export type WalletLedgerEntryType =
  | "manual_topup_approved"
  | "match_hold_created"
  | "match_hold_released"
  | "match_hold_captured"
  | "tournament_hold_created"
  | "tournament_hold_released"
  | "tournament_hold_captured"
  | "match_winnings_credited"
  | "tournament_winnings_credited"
  | "payout_requested"
  | "payout_rejected_returned"
  | "payout_paid"
  | "admin_adjustment"
  | "reversal";
export type WalletTopupStatus = "submitted" | "approved" | "rejected" | "cancelled";
export type WalletHoldStatus = "active" | "released" | "captured" | "cancelled" | "expired";
export type WalletPayoutRequestStatus = "requested" | "approved" | "paid" | "rejected" | "cancelled" | "failed";
export type PaymentIntentStatus =
  | "requires_payment"
  | "submitted"
  | "processing"
  | "succeeded"
  | "failed"
  | "cancelled"
  | "expired";
export type PaymentIntentPurpose = "wallet_topup";
export type PaymentCollectionMethod = "manual_bank_transfer" | "provider_checkout" | "virtual_account";
export type ProviderTransactionStatus =
  | "submitted"
  | "pending"
  | "successful"
  | "failed"
  | "reversed"
  | "mismatched"
  | "ignored";
export type PaymentWebhookEventStatus = "received" | "verified" | "processed" | "ignored" | "failed";
export type ModerationStatus = "clear" | "watchlisted" | "restricted" | "suspended" | "banned";
export type ModerationActionType = "note" | "warn" | "restrict" | "suspend" | "ban" | "release_hold" | "room_hold";
export type ModerationActionStatus = "active" | "expired" | "reversed";
export type RoomHoldStatus = "active" | "released" | "expired";
export type NotificationChannel = "in_app" | "email" | "sms";
export type NotificationStatus = "unread" | "read" | "archived";
export type MobilePushProvider = "expo";
export type MobilePushPlatform = "android" | "ios";
export type MobilePushOutboxStatus = "queued" | "sending" | "accepted" | "unknown" | "delivered" | "failed" | "cancelled";
export type RoomInviteStatus = "pending" | "accepted" | "declined" | "expired" | "cancelled";
export type ActivityFeedVisibility = "public" | "participants" | "admins";
export type CommunityClanVisibility = "public" | "invite_only" | "hidden";
export type CommunityClanMemberRole = "captain" | "member" | "substitute";
export type CommunityClanMemberStatus = "active" | "invited" | "pending" | "removed";
export type CommunityReferralCodeStatus = "active" | "disabled";
export type CommunityReferralStatus =
  | "pending_activation"
  | "reward_eligible"
  | "reward_issued"
  | "reward_held"
  | "rejected";
export type CommunityReferralRewardType =
  | "profile_badge"
  | "waitlist_priority"
  | "tournament_invite_eligibility"
  | "creator_host_eligibility"
  | "community_recognition";
export type CommunityAnnouncementScope = "platform" | "tournament";
export type CommunityAnnouncementStatus = "draft" | "published" | "archived";
export type CommunityAnnouncementPriority = "low" | "normal" | "high" | "critical";
export type CommunityAnnouncementCategory =
  | "announcement"
  | "tournament_update"
  | "winner_post"
  | "maintenance"
  | "incident"
  | "sponsor_note";
export type CommunityLivestreamTargetType = "tournament" | "match_room";
export type CommunityLivestreamProvider = "youtube" | "twitch" | "facebook" | "tiktok" | "kick" | "generic";
export type CommunityLivestreamStatus = "active" | "archived";
export type CommunityLivestreamVisibility = "public" | "participants";
export type StreamingProvider = "youtube" | "twitch" | "kick";
export type StreamingAccountStatus = "connected" | "needs_reauth" | "revoked" | "manual";
export type StreamingLiveStatus = "unknown" | "live" | "offline" | "replay" | "unavailable";
export type TournamentFormat =
  | "single_elimination"
  | "double_elimination"
  | "round_robin"
  | "swiss"
  | "group_stage_playoffs"
  | "league"
  | "season"
  | "free_for_all"
  | "leaderboard"
  | "race"
  | "time_trial"
  | "grand_prix";
export type TournamentStatus =
  | "draft"
  | "published"
  | "registration_open"
  | "registration_locked"
  | "seeding"
  | "in_progress"
  | "awaiting_results"
  | "under_review"
  | "disputed"
  | "settlement_pending"
  | "completed"
  | "cancelled"
  | "refunded"
  | "voided";
export type TournamentEntryType = "solo" | "team";
export type TournamentFeeMode = "free" | "paid" | "sponsored" | "hybrid";
export type TournamentScoringMode = "match_win_loss" | "cumulative_score" | "points" | "placement";
export type TournamentPrizeDistributionMode =
  | "winner_take_all"
  | "top_2_split"
  | "top_3_split"
  | "custom_fixed"
  | "custom_percentage";
export type TournamentPrizeSource =
  | "participant_entries"
  | "sponsor_contribution"
  | "platform_bonus"
  | "manual_adjustment";
export type TournamentContributionStatus = "planned" | "submitted" | "approved" | "rejected" | "cancelled" | "refunded";
export type TournamentHostRole = "creator" | "co_host" | "sponsor";
export type TournamentHostStatus = "active" | "suspended" | "removed";
export type TournamentEntryStatus =
  | "draft"
  | "registered"
  | "waitlisted"
  | "checked_in"
  | "seeded"
  | "active"
  | "eliminated"
  | "withdrawn"
  | "disqualified"
  | "refunded";
export type TournamentMemberRole = "captain" | "member" | "substitute";
export type TournamentMemberStatus = "invited" | "active" | "removed";
export type TournamentStageType = "bracket" | "group" | "swiss" | "league" | "finals" | "race" | "leaderboard";
export type TournamentStageStatus = "draft" | "ready" | "in_progress" | "completed" | "cancelled";
export type TournamentRoundStatus = "draft" | "ready" | "in_progress" | "completed" | "cancelled";
export type TournamentMatchStatus =
  | "scheduled"
  | "room_open"
  | "awaiting_funding"
  | "active"
  | "awaiting_results"
  | "under_review"
  | "disputed"
  | "completed"
  | "cancelled"
  | "voided";
export type TournamentSideResult =
  | "pending"
  | "won"
  | "lost"
  | "draw"
  | "bye"
  | "forfeit"
  | "no_show"
  | "disqualified";
export type TournamentPrizeStatus = "planned" | "reserved" | "queued" | "paid" | "cancelled";
export type TournamentSettlementStatus = "payout_pending" | "completed" | "cancelled";
export type TournamentPayoutStatus = "queued" | "completed" | "failed" | "cancelled";
export type TournamentRefundStatus = "queued" | "completed" | "failed" | "cancelled";

export type WalletAccount = {
  id: string;
  user_id: string;
  currency: string;
  available_balance_minor: number;
  locked_balance_minor: number;
  winnings_balance_minor: number;
  status: WalletAccountStatus;
  version: number;
  metadata: JsonRecord;
  created_at: string;
  updated_at: string;
};

export type WalletLedgerEntry = {
  id: string;
  transaction_id: string;
  wallet_account_id: string;
  user_id: string;
  bucket: WalletBalanceBucket;
  entry_type: WalletLedgerEntryType;
  direction: WalletLedgerDirection;
  currency: string;
  amount_minor: number;
  balance_after_available_minor: number;
  balance_after_locked_minor: number;
  balance_after_winnings_minor: number;
  source_type: string;
  source_id: string | null;
  idempotency_key: string;
  metadata: JsonRecord;
  created_by_user_id: string | null;
  created_at: string;
};

export type WalletTopup = {
  id: string;
  wallet_account_id: string | null;
  payment_intent_id: string | null;
  user_id: string;
  currency: string;
  amount_minor: number;
  collection_bank_name: string;
  collection_account_number: string;
  collection_account_name: string;
  transfer_reference: string | null;
  sender_account_name: string | null;
  sender_bank_name: string | null;
  proof_url: string;
  proof_note: string | null;
  status: WalletTopupStatus;
  submitted_at: string;
  reviewed_by_user_id: string | null;
  reviewed_at: string | null;
  review_note: string | null;
  wallet_ledger_transaction_id: string | null;
  metadata: JsonRecord;
  created_at: string;
  updated_at: string;
};

export type PaymentIntent = {
  id: string;
  intent_reference: string;
  user_id: string;
  wallet_account_id: string | null;
  purpose: PaymentIntentPurpose;
  collection_method: PaymentCollectionMethod;
  provider_code: string;
  provider_reference: string | null;
  currency: string;
  amount_minor: number;
  status: PaymentIntentStatus;
  source_type: string | null;
  source_id: string | null;
  submitted_at: string | null;
  confirmed_at: string | null;
  cancelled_at: string | null;
  expires_at: string | null;
  wallet_ledger_transaction_id: string | null;
  metadata: JsonRecord;
  created_at: string;
  updated_at: string;
};

export type ProviderTransaction = {
  id: string;
  payment_intent_id: string | null;
  user_id: string | null;
  provider_code: string;
  provider_transaction_id: string | null;
  provider_reference: string | null;
  provider_status: string | null;
  status: ProviderTransactionStatus;
  currency: string;
  amount_minor: number;
  paid_at: string | null;
  raw_payload: JsonRecord;
  metadata: JsonRecord;
  created_at: string;
  updated_at: string;
};

export type PaymentWebhookEvent = {
  id: string;
  provider_code: string;
  provider_event_id: string | null;
  provider_transaction_id: string | null;
  provider_reference: string | null;
  payment_intent_id: string | null;
  status: PaymentWebhookEventStatus;
  signature_valid: boolean | null;
  received_at: string;
  processed_at: string | null;
  error_message: string | null;
  headers: JsonRecord;
  raw_payload: JsonRecord;
  metadata: JsonRecord;
  created_at: string;
  updated_at: string;
};

export type WalletHold = {
  id: string;
  wallet_account_id: string;
  user_id: string;
  currency: string;
  amount_minor: number;
  status: WalletHoldStatus;
  source_type: string;
  source_id: string;
  reason: string;
  created_ledger_transaction_id: string | null;
  release_ledger_transaction_id: string | null;
  capture_ledger_transaction_id: string | null;
  expires_at: string | null;
  released_at: string | null;
  captured_at: string | null;
  metadata: JsonRecord;
  created_at: string;
  updated_at: string;
};

export type WalletPayoutRequest = {
  id: string;
  wallet_account_id: string;
  user_id: string;
  currency: string;
  amount_minor: number;
  status: WalletPayoutRequestStatus;
  payout_recipient_name: string;
  payout_bank_name: string;
  payout_account_number: string;
  payout_account_number_masked: string;
  payout_bank_code: string | null;
  payout_note: string | null;
  requested_ledger_transaction_id: string | null;
  paid_ledger_transaction_id: string | null;
  requested_at: string;
  reviewed_by_user_id: string | null;
  reviewed_at: string | null;
  review_note: string | null;
  paid_at: string | null;
  payment_reference: string | null;
  metadata: JsonRecord;
  created_at: string;
  updated_at: string;
};

export type MatchRoom = {
  id: string;
  room_code: string;
  game_id: string;
  ruleset_id: string;
  created_by_user_id: string;
  status: MatchRoomStatus;
  currency: string;
  entry_amount_minor: number;
  commission_bps: number;
  max_participants: number;
  title: string | null;
  metadata: JsonRecord;
  opens_at: string | null;
  expires_at: string | null;
  created_at: string;
  updated_at: string;
  participant_count?: number;
};

export type MatchChallenge = {
  id: string;
  match_room_id: string;
  creator_user_id: string;
  visibility: MatchChallengeVisibility;
  status: MatchChallengeStatus;
  platform: string;
  region: string;
  skill_level: MatchChallengeSkillLevel;
  creator_trust_score: number;
  accepted_by_user_id: string | null;
  accepted_at: string | null;
  expires_at: string | null;
  cancelled_at: string | null;
  metadata: JsonRecord;
  created_at: string;
  updated_at: string;
};

export type MatchParticipant = {
  id: string;
  match_room_id: string;
  user_id: string;
  slot: MatchParticipantSlot;
  participant_status: MatchParticipantStatus;
  funding_status: FundingStatus;
  joined_at: string;
  left_at: string | null;
  metadata: JsonRecord;
};

export type MatchStateEvent = {
  id: string;
  match_room_id: string;
  from_status: MatchRoomStatus | null;
  to_status: MatchRoomStatus;
  actor_user_id: string | null;
  reason: string;
  metadata: JsonRecord;
  created_at: string;
};

export type TournamentMatchCheckIn = {
  id: string;
  tournament_id: string;
  tournament_match_id: string;
  match_room_id: string;
  participant_id: string;
  user_id: string;
  checked_in_at: string;
  metadata: JsonRecord;
};

export type MatchStartConfirmation = {
  id: string;
  match_room_id: string;
  participant_id: string;
  user_id: string;
  confirmed_at: string;
  metadata: JsonRecord;
};

export type ProfileVisibility = "private" | "room_participants" | "public";

export type PlayerProfile = {
  user_id: string;
  username: string;
  username_normalized: string;
  display_name: string | null;
  region: string;
  city: string | null;
  campus: string | null;
  timezone: string;
  bio: string | null;
  avatar_url: string | null;
  visibility: ProfileVisibility;
  age_confirmed_at: string | null;
  profile_completed_at: string | null;
  reputation_score: number;
  completed_matches: number;
  wins: number;
  losses: number;
  disputes_opened: number;
  disputes_lost: number;
  no_shows: number;
  metadata: JsonRecord;
  created_at: string;
  updated_at: string;
};

export type GameAccountStatus = "pending" | "verified" | "rejected" | "disabled";

export type UserGameAccount = {
  id: string;
  user_id: string;
  game_id: string;
  game_slug?: string;
  game_name?: string;
  handle: string;
  handle_normalized: string;
  external_uid: string | null;
  platform: string;
  region: string;
  status: GameAccountStatus;
  is_primary: boolean;
  verification_notes: string | null;
  verified_by_user_id: string | null;
  verified_at: string | null;
  metadata: JsonRecord;
  created_at: string;
  updated_at: string;
};

export type PlayerPayoutProfile = {
  user_id: string;
  recipient_name: string;
  bank_name: string;
  account_number: string;
  account_number_masked: string;
  bank_code: string | null;
  payout_note: string | null;
  currency: string;
  metadata: JsonRecord;
  created_at: string;
  updated_at: string;
};

export type UserRiskFlag = {
  id: string;
  user_id: string;
  flag_type: string;
  severity: "low" | "medium" | "high" | "critical";
  status: "open" | "reviewing" | "resolved" | "dismissed";
  summary: string;
  metadata: JsonRecord;
  created_by_user_id: string | null;
  resolved_by_user_id: string | null;
  resolved_at: string | null;
  created_at: string;
  updated_at: string;
};

export type ManualFundingSubmission = {
  id: string;
  match_room_id: string;
  participant_id: string;
  user_id: string;
  currency: string;
  amount_minor: number;
  transfer_reference: string;
  sender_account_name: string | null;
  sender_bank_name: string | null;
  payout_recipient_name: string | null;
  payout_bank_name: string | null;
  payout_account_number: string | null;
  payout_account_number_masked: string | null;
  payout_bank_code: string | null;
  payout_note: string | null;
  proof_url: string | null;
  proof_note: string | null;
  status: ManualFundingSubmissionStatus;
  submitted_at: string;
  reviewed_by_user_id: string | null;
  reviewed_at: string | null;
  review_note: string | null;
  metadata: JsonRecord;
  created_at: string;
  updated_at: string;
};

export type ManualFundingReview = {
  id: string;
  submission_id: string;
  from_status: ManualFundingSubmissionStatus;
  to_status: ManualFundingSubmissionStatus;
  actor_user_id: string;
  note: string | null;
  metadata: JsonRecord;
  created_at: string;
};

export type LedgerEntry = {
  id: string;
  transaction_id: string;
  match_room_id: string | null;
  participant_id: string | null;
  user_id: string | null;
  entry_type: LedgerEntryType;
  direction: LedgerDirection;
  account_type: LedgerAccountType;
  currency: string;
  amount_minor: number;
  source_type: string;
  source_id: string | null;
  metadata: JsonRecord;
  created_by_user_id: string | null;
  created_at: string;
};

export type MatchResultClaim = {
  id: string;
  match_room_id: string;
  claimant_participant_id: string;
  claimant_user_id: string;
  claimed_winner_participant_id: string;
  claimed_winner_user_id: string;
  status: ResultClaimStatus;
  score_summary: string | null;
  note: string | null;
  submitted_at: string;
  opponent_response_due_at: string | null;
  opponent_response_reminder_sent_at: string | null;
  opponent_response_overdue_at: string | null;
  resolved_by_user_id: string | null;
  resolved_at: string | null;
  resolution_note: string | null;
  metadata: JsonRecord;
  created_at: string;
  updated_at: string;
};

export type MatchEvidenceItem = {
  id: string;
  match_room_id: string;
  result_claim_id: string | null;
  proof_request_id: string | null;
  submitted_by_user_id: string;
  participant_id: string | null;
  evidence_type: EvidenceItemType;
  uri: string | null;
  title: string;
  notes: string | null;
  metadata: JsonRecord;
  created_at: string;
};

export type MatchResultProofRequest = {
  id: string;
  match_room_id: string;
  result_claim_id: string;
  requested_by_user_id: string;
  target: ResultProofRequestTarget;
  message: string;
  due_at: string;
  status: ResultProofRequestStatus;
  created_at: string;
  updated_at: string;
};

export type MatchResultProofRequestResponse = {
  id: string;
  proof_request_id: string;
  result_claim_id: string;
  responder_participant_id: string;
  responder_user_id: string;
  note: string | null;
  created_at: string;
};

export type MatchResultResponse = {
  id: string;
  result_claim_id: string;
  responder_participant_id: string;
  responder_user_id: string;
  response: ResultResponseType;
  note: string | null;
  created_at: string;
};

export type MatchResultReview = {
  id: string;
  result_claim_id: string;
  decision: ResultReviewDecision;
  winner_participant_id: string | null;
  actor_user_id: string;
  note: string | null;
  metadata: JsonRecord;
  created_at: string;
};

export type MatchSettlement = {
  id: string;
  match_room_id: string;
  result_claim_id: string;
  winner_participant_id: string;
  winner_user_id: string;
  currency: string;
  gross_pool_minor: number;
  commission_bps: number;
  commission_minor: number;
  payout_minor: number;
  status: SettlementStatus;
  reserved_by_user_id: string;
  reserved_at: string;
  completed_by_user_id: string | null;
  completed_at: string | null;
  notes: string | null;
  metadata: JsonRecord;
  created_at: string;
  updated_at: string;
  room_code?: string | null;
  room_title?: string | null;
  winner_username?: string | null;
  winner_display_name?: string | null;
  winner_primary_game_handle?: string | null;
  winner_primary_game_external_uid?: string | null;
};

export type MatchPayout = {
  id: string;
  settlement_id: string;
  match_room_id: string;
  participant_id: string;
  user_id: string;
  currency: string;
  amount_minor: number;
  status: PayoutStatus;
  queued_by_user_id: string;
  completed_by_user_id: string | null;
  completed_at: string | null;
  payout_reference: string | null;
  completion_proof_url: string | null;
  failure_note: string | null;
  recipient_name: string | null;
  bank_name: string | null;
  account_number: string | null;
  account_number_masked: string | null;
  bank_code: string | null;
  payout_note: string | null;
  instruction_status: "ready" | "missing";
  metadata: JsonRecord;
  created_at: string;
  updated_at: string;
  room_code?: string | null;
  room_title?: string | null;
  username?: string | null;
  display_name?: string | null;
  primary_game_handle?: string | null;
  primary_game_external_uid?: string | null;
  settlement_status?: SettlementStatus | null;
};

export type MatchRefund = {
  id: string;
  match_room_id: string;
  participant_id: string;
  user_id: string;
  currency: string;
  amount_minor: number;
  status: RefundStatus;
  reason: string;
  queued_by_user_id: string;
  completed_by_user_id: string | null;
  completed_at: string | null;
  refund_reference: string | null;
  completion_proof_url: string | null;
  failure_note: string | null;
  recipient_name: string | null;
  bank_name: string | null;
  account_number: string | null;
  account_number_masked: string | null;
  bank_code: string | null;
  payout_note: string | null;
  instruction_status: "ready" | "missing";
  metadata: JsonRecord;
  created_at: string;
  updated_at: string;
  room_code?: string | null;
  room_title?: string | null;
  username?: string | null;
  display_name?: string | null;
  primary_game_handle?: string | null;
  primary_game_external_uid?: string | null;
};

export type ModerationAction = {
  id: string;
  target_user_id: string | null;
  match_room_id: string | null;
  risk_flag_id: string | null;
  action_type: ModerationActionType;
  status: ModerationActionStatus;
  severity: "low" | "medium" | "high" | "critical";
  summary: string;
  expires_at: string | null;
  created_by_user_id: string;
  reversed_by_user_id: string | null;
  reversed_at: string | null;
  reversal_note: string | null;
  metadata: JsonRecord;
  created_at: string;
  updated_at: string;
};

export type RoomModerationHold = {
  id: string;
  match_room_id: string;
  status: RoomHoldStatus;
  reason: string;
  severity: "low" | "medium" | "high" | "critical";
  created_by_user_id: string;
  released_by_user_id: string | null;
  released_at: string | null;
  release_note: string | null;
  metadata: JsonRecord;
  created_at: string;
  updated_at: string;
};

export type UserNotification = {
  id: string;
  user_id: string;
  actor_user_id: string | null;
  channel: NotificationChannel;
  status: NotificationStatus;
  title: string;
  body: string;
  action_url: string | null;
  notification_type: string;
  match_room_id: string | null;
  metadata: JsonRecord;
  read_at: string | null;
  created_at: string;
};

export type NotificationPreference = {
  user_id: string;
  in_app_enabled: boolean;
  in_app_sound_enabled: boolean;
  email_enabled: boolean;
  sms_enabled: boolean;
  room_invites_enabled: boolean;
  match_updates_enabled: boolean;
  marketing_enabled: boolean;
  quiet_hours_start: string | null;
  quiet_hours_end: string | null;
  updated_at: string;
};

export type MobilePushDevice = {
  id: string;
  user_id: string;
  provider: MobilePushProvider;
  push_token: string;
  platform: MobilePushPlatform;
  device_id: string | null;
  installation_id: string | null;
  app_version: string | null;
  enabled: boolean;
  last_registered_at: string;
  disabled_at: string | null;
  metadata: JsonRecord;
  created_at: string;
  updated_at: string;
};

export type MobilePushOutboxItem = {
  lease_id?: string;
  id: string;
  notification_id: string;
  user_id: string;
  status: MobilePushOutboxStatus;
  attempt_count: number;
  next_attempt_at: string;
  last_attempt_at: string | null;
  delivered_at: string | null;
  last_error: string | null;
  metadata: JsonRecord;
  created_at: string;
  updated_at: string;
  title?: string;
  body?: string;
  action_url?: string | null;
  notification_type?: string;
  match_room_id?: string | null;
  notification_metadata?: JsonRecord;
};

export type RoomInvite = {
  id: string;
  match_room_id: string;
  inviter_user_id: string;
  invitee_user_id: string;
  status: RoomInviteStatus;
  message: string | null;
  expires_at: string;
  responded_at: string | null;
  metadata: JsonRecord;
  created_at: string;
  updated_at: string;
  room_code?: string;
  room_title?: string | null;
  currency?: string;
  entry_amount_minor?: number;
  inviter_username?: string | null;
  inviter_display_name?: string | null;
};

export type ActivityFeedItem = {
  id: string;
  actor_user_id: string | null;
  subject_user_id: string | null;
  match_room_id: string | null;
  event_type: string;
  visibility: ActivityFeedVisibility;
  title: string;
  body: string;
  metadata: JsonRecord;
  created_at: string;
};

export type CommunityClan = {
  id: string;
  slug: string;
  name: string;
  tag: string | null;
  description: string | null;
  captain_user_id: string;
  region: string;
  city: string | null;
  campus: string | null;
  avatar_url: string | null;
  banner_url: string | null;
  visibility: CommunityClanVisibility;
  moderation_status: ModerationStatus;
  reputation_score: number;
  game_focus: JsonRecord;
  metadata: JsonRecord;
  created_at: string;
  updated_at: string;
};

export type CommunityClanMember = {
  id: string;
  clan_id: string;
  user_id: string;
  role: CommunityClanMemberRole;
  status: CommunityClanMemberStatus;
  joined_at: string | null;
  removed_at: string | null;
  metadata: JsonRecord;
  created_at: string;
  updated_at: string;
};

export type CommunityReferralCode = {
  id: string;
  user_id: string;
  code: string;
  status: CommunityReferralCodeStatus;
  metadata: JsonRecord;
  created_at: string;
  updated_at: string;
};

export type CommunityReferral = {
  id: string;
  referrer_user_id: string;
  referred_user_id: string;
  referral_code_id: string;
  status: CommunityReferralStatus;
  issued_rewards: JsonRecord;
  eligibility_snapshot: JsonRecord;
  source_path: string | null;
  channel: string | null;
  signup_ip_hash: string | null;
  signup_user_agent: string | null;
  activated_at: string | null;
  eligible_at: string | null;
  issued_at: string | null;
  held_at: string | null;
  rejected_at: string | null;
  hold_reason: string | null;
  rejection_reason: string | null;
  reviewed_by_user_id: string | null;
  metadata: JsonRecord;
  created_at: string;
  updated_at: string;
};

export type CommunityReferralEvent = {
  id: string;
  referral_id: string;
  event_type: string;
  actor_user_id: string | null;
  metadata: JsonRecord;
  created_at: string;
};

export type CommunityAnnouncement = {
  id: string;
  scope: CommunityAnnouncementScope;
  category: CommunityAnnouncementCategory;
  status: CommunityAnnouncementStatus;
  priority: CommunityAnnouncementPriority;
  tournament_id: string | null;
  game_id: string | null;
  author_user_id: string;
  published_by_user_id: string | null;
  archived_by_user_id: string | null;
  title: string;
  summary: string;
  body: string;
  cta_label: string | null;
  cta_url: string | null;
  metadata: JsonRecord;
  published_at: string | null;
  archived_at: string | null;
  created_at: string;
  updated_at: string;
};

export type CommunityLivestreamLink = {
  id: string;
  target_type: CommunityLivestreamTargetType;
  tournament_id: string | null;
  match_room_id: string | null;
  provider: CommunityLivestreamProvider;
  status: CommunityLivestreamStatus;
  visibility: CommunityLivestreamVisibility;
  title: string;
  stream_url: string;
  embed_url: string | null;
  display_order: number;
  is_featured: boolean;
  created_by_user_id: string;
  archived_by_user_id: string | null;
  metadata: JsonRecord;
  archived_at: string | null;
  created_at: string;
  updated_at: string;
};

export type StreamingConnectedAccount = {
  id: string;
  user_id: string;
  provider: StreamingProvider;
  provider_account_id: string;
  provider_login: string | null;
  display_name: string;
  channel_url: string;
  avatar_url: string | null;
  status: StreamingAccountStatus;
  scopes: string[];
  access_token_encrypted: string | null;
  refresh_token_encrypted: string | null;
  token_expires_at: string | null;
  live_status: StreamingLiveStatus;
  live_stream_url: string | null;
  live_embed_url: string | null;
  live_title: string | null;
  last_live_checked_at: string | null;
  metadata: JsonRecord;
  created_at: string;
  updated_at: string;
};

export type TournamentOfficialStreamer = {
  id: string;
  tournament_id: string;
  streaming_account_id: string;
  assigned_by_user_id: string;
  label: string;
  is_primary: boolean;
  status: "active" | "archived";
  metadata: JsonRecord;
  created_at: string;
  updated_at: string;
};

export type Tournament = {
  id: string;
  slug: string;
  title: string;
  description: string | null;
  game_id: string;
  ruleset_id: string | null;
  created_by_user_id: string;
  format: TournamentFormat;
  entry_type: TournamentEntryType;
  fee_mode: TournamentFeeMode;
  scoring_mode: TournamentScoringMode;
  prize_distribution_mode: TournamentPrizeDistributionMode;
  status: TournamentStatus;
  currency: string;
  entry_fee_amount_minor: number;
  sponsored_prize_pool_minor: number;
  guaranteed_prize_pool_minor: number;
  commission_bps: number;
  min_entries: number;
  max_entries: number;
  team_size_min: number;
  team_size_max: number;
  registration_opens_at: string | null;
  registration_closes_at: string | null;
  starts_at: string | null;
  ends_at: string | null;
  settings: JsonRecord;
  metadata: JsonRecord;
  created_at: string;
  updated_at: string;
};

export type TournamentStateEvent = {
  id: string;
  tournament_id: string;
  from_status: TournamentStatus | null;
  to_status: TournamentStatus;
  actor_user_id: string | null;
  reason: string;
  metadata: JsonRecord;
  created_at: string;
};

export type TournamentEntry = {
  id: string;
  tournament_id: string;
  captain_user_id: string;
  community_clan_id: string | null;
  display_name: string;
  team_name: string | null;
  status: TournamentEntryStatus;
  funding_status: FundingStatus;
  seed: number | null;
  checked_in_at: string | null;
  disqualified_by_user_id: string | null;
  disqualified_at: string | null;
  disqualification_reason: string | null;
  metadata: JsonRecord;
  created_at: string;
  updated_at: string;
};

export type TournamentEntryMember = {
  id: string;
  entry_id: string;
  tournament_id: string;
  user_id: string;
  game_account_id: string | null;
  member_role: TournamentMemberRole;
  status: TournamentMemberStatus;
  joined_at: string;
  removed_at: string | null;
  metadata: JsonRecord;
};

export type TournamentHost = {
  id: string;
  tournament_id: string;
  user_id: string;
  role: TournamentHostRole;
  status: TournamentHostStatus;
  permissions: JsonRecord;
  invited_by_user_id: string | null;
  approved_by_user_id: string | null;
  approved_at: string | null;
  notes: string | null;
  metadata: JsonRecord;
  created_at: string;
  updated_at: string;
};

export type TournamentStage = {
  id: string;
  tournament_id: string;
  stage_order: number;
  stage_type: TournamentStageType;
  status: TournamentStageStatus;
  name: string;
  settings: JsonRecord;
  starts_at: string | null;
  completed_at: string | null;
  created_at: string;
  updated_at: string;
};

export type TournamentRound = {
  id: string;
  tournament_id: string;
  stage_id: string;
  round_number: number;
  status: TournamentRoundStatus;
  name: string;
  bracket_side: string | null;
  group_key: string | null;
  starts_at: string | null;
  completed_at: string | null;
  metadata: JsonRecord;
  created_at: string;
  updated_at: string;
};

export type TournamentMatch = {
  id: string;
  tournament_id: string;
  stage_id: string;
  round_id: string;
  match_room_id: string | null;
  status: TournamentMatchStatus;
  match_number: number;
  bracket_path: string | null;
  scheduled_at: string | null;
  started_at: string | null;
  completed_at: string | null;
  result_summary: string | null;
  metadata: JsonRecord;
  created_at: string;
  updated_at: string;
};

export type TournamentMatchSide = {
  id: string;
  tournament_match_id: string;
  tournament_id: string;
  entry_id: string | null;
  side_index: number;
  seed: number | null;
  score: number | null;
  result: TournamentSideResult;
  is_winner: boolean;
  metadata: JsonRecord;
  created_at: string;
  updated_at: string;
};

export type TournamentMatchResultReview = {
  id: string;
  tournament_id: string;
  tournament_match_id: string;
  match_room_id: string | null;
  result_claim_id: string | null;
  decision: TournamentResultReviewDecision;
  winning_entry_id: string | null;
  penalized_entry_id: string | null;
  actor_user_id: string;
  score_summary: string | null;
  note: string | null;
  metadata: JsonRecord;
  created_at: string;
};

export type TournamentStanding = {
  id: string;
  tournament_id: string;
  stage_id: string | null;
  entry_id: string;
  rank: number | null;
  wins: number;
  losses: number;
  draws: number;
  points: number;
  tiebreakers: JsonRecord;
  metadata: JsonRecord;
  updated_at: string;
};

export type TournamentPrizeAllocation = {
  id: string;
  tournament_id: string;
  entry_id: string | null;
  rank: number | null;
  currency: string;
  amount_minor: number;
  status: TournamentPrizeStatus;
  reserved_by_user_id: string | null;
  reserved_at: string | null;
  paid_by_user_id: string | null;
  paid_at: string | null;
  external_reference: string | null;
  notes: string | null;
  metadata: JsonRecord;
  created_at: string;
  updated_at: string;
};

export type TournamentPrizeContribution = {
  id: string;
  tournament_id: string;
  source: TournamentPrizeSource;
  status: TournamentContributionStatus;
  contributor_user_id: string | null;
  tournament_entry_id: string | null;
  currency: string;
  amount_minor: number;
  external_reference: string | null;
  proof_url: string | null;
  payout_recipient_name: string | null;
  payout_bank_name: string | null;
  payout_account_number: string | null;
  payout_account_number_masked: string | null;
  payout_bank_code: string | null;
  payout_note: string | null;
  notes: string | null;
  reviewed_by_user_id: string | null;
  reviewed_at: string | null;
  metadata: JsonRecord;
  created_at: string;
  updated_at: string;
};

export type TournamentSettlement = {
  id: string;
  tournament_id: string;
  currency: string;
  gross_pool_minor: number;
  commission_bps: number;
  commission_minor: number;
  payout_pool_minor: number;
  status: TournamentSettlementStatus;
  reserved_by_user_id: string;
  reserved_at: string;
  completed_by_user_id: string | null;
  completed_at: string | null;
  notes: string | null;
  metadata: JsonRecord;
  created_at: string;
  updated_at: string;
};

export type TournamentPayout = {
  id: string;
  settlement_id: string;
  tournament_id: string;
  prize_allocation_id: string | null;
  entry_id: string | null;
  user_id: string;
  currency: string;
  amount_minor: number;
  status: TournamentPayoutStatus;
  queued_by_user_id: string;
  completed_by_user_id: string | null;
  completed_at: string | null;
  payout_reference: string | null;
  completion_proof_url: string | null;
  failure_note: string | null;
  recipient_name: string | null;
  bank_name: string | null;
  account_number: string | null;
  account_number_masked: string | null;
  bank_code: string | null;
  payout_note: string | null;
  instruction_status: "ready" | "missing";
  metadata: JsonRecord;
  created_at: string;
  updated_at: string;
};

export type TournamentRefund = {
  id: string;
  tournament_id: string;
  contribution_id: string | null;
  entry_id: string | null;
  user_id: string;
  currency: string;
  amount_minor: number;
  status: TournamentRefundStatus;
  reason: string;
  queued_by_user_id: string;
  completed_by_user_id: string | null;
  completed_at: string | null;
  refund_reference: string | null;
  completion_proof_url: string | null;
  failure_note: string | null;
  recipient_name: string | null;
  bank_name: string | null;
  account_number: string | null;
  account_number_masked: string | null;
  bank_code: string | null;
  payout_note: string | null;
  instruction_status: "ready" | "missing";
  metadata: JsonRecord;
  created_at: string;
  updated_at: string;
};
