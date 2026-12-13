import type { MatchChallenge, MatchParticipant, MatchRoom } from '../types/api'
import { apiRequest } from './client'

export type SurgeReadyWindow = {
  id: string
  user_id: string
  game_id: string
  platform: string
  region: string
  skill_level: 'beginner' | 'casual' | 'competitive' | 'expert' | 'any'
  status: 'ready' | 'matched' | 'expired' | 'cancelled'
  starts_at: string
  expires_at: string
}
export type SurgeOffer = {
  shortage_id?: string | null
  rescue_kind?: string | null
  campaign_name?: string | null
  id: string
  demand_id: string
  ready_window_id?: string | null
  recipient_user_id: string
  status: string
  incentive_tier: 'normal' | 'match_boost' | 'surge' | 'final_call'
  incentive_reference_usd?: string | null
  expires_at: string
  match_room_id: string
  match_challenge_id: string
  demand_status: string
  creator_user_id: string
  creator_username?: string | null
  creator_display_name?: string | null
  game_slug?: string | null
  game_name?: string | null
  title?: string | null
  room_code: string
  platform: string
  region: string
  skill_level: string
}
export type SurgeDemand = {
  shortage_id?: string | null
  id: string
  match_challenge_id: string
  match_room_id: string
  status: string
  dispatch_mode: string
  dispatch_count: number
  game_slug?: string | null
  game_name?: string | null
  title?: string | null
  room_code: string
  offer_count: number
  live_offer_count: number
}
export type SurgeParticipationQualification = {
  id: string
  surge_offer_id: string
  surge_demand_id: string
  match_room_id: string
  recipient_user_id: string
  result_claim_id?: string | null
  status: 'pending' | 'qualified' | 'blocked' | 'revoked'
  qualification_source:
    | 'result_claim_pending'
    | 'opponent_agreement'
    | 'opponent_dispute'
    | 'adjudication'
    | 'result_rejected'
    | 'match_voided'
  qualified_at?: string | null
  blocked_at?: string | null
  revoked_at?: string | null
  resolved_by_user_id?: string | null
  room_code: string
  title?: string | null
  game_slug?: string | null
  game_name?: string | null
  incentive_tier: string
  incentive_reference_usd?: string | null
  updated_at: string
}
export type SurgeRewardEntitlement = {
  id: string
  qualification_id: string
  surge_offer_id: string
  surge_demand_id: string
  match_room_id: string
  recipient_user_id: string
  reference_reward_usd: string
  coin_id: string
  status: 'pending_quote' | 'quoted' | 'payout_pending' | 'paid' | 'cancelled'
  authorization_status?: 'eligible' | 'pending' | 'blocked' | 'revoked'
  quote_price_usd?: string | null
  quote_timestamp?: string | null
  reward_lamports?: string | null
  wallet_address?: string | null
  transaction_signature?: string | null
  paid_at?: string | null
  room_code: string
  title?: string | null
  game_slug?: string | null
  game_name?: string | null
  incentive_tier: 'match_boost' | 'surge' | 'final_call'
  qualification_source: string
}
export type SurgeMe = {
  assignments?: { id: string; room_code: string; title?: string | null; status: string }[]
  ready_window: SurgeReadyWindow | null
  offers: SurgeOffer[]
  demands: SurgeDemand[]
  qualifications: SurgeParticipationQualification[]
  reward_entitlements: SurgeRewardEntitlement[]
  autonomous_settlements?: {entitlement_id:string;state:string|null;reason:string|null}[]
}

export const getSurgeMe = () => apiRequest<SurgeMe>('/surge/me')
export const setReadyNow = (input: {
  game_slug: string
  platform: string
  region: string
  skill_level: 'beginner' | 'casual' | 'competitive' | 'expert' | 'any'
  duration_minutes: number
}) => apiRequest<{ ready_window: SurgeReadyWindow }>('/surge/ready', { method: 'POST', body: input })
export const cancelReadyNow = () =>
  apiRequest<{ cancelled_count: number }>('/surge/ready/cancel', { method: 'POST', body: {} })
export const dispatchChallengeSurge = (challengeId: string) =>
  apiRequest<{
    demand: SurgeDemand
    offers: SurgeOffer[]
    candidate_count: number
    dispatch_mode: 'targeted_unpaid' | 'match_boost' | 'surge' | 'final_call'
    incentive_tier: 'normal' | 'match_boost' | 'surge' | 'final_call'
    incentive_reference_usd: number | null
  }>(`/surge/challenges/${encodeURIComponent(challengeId)}/dispatch`, { method: 'POST', body: {} })
export const viewSurgeOffer = (offerId: string) =>
  apiRequest<{ offer: SurgeOffer }>(`/surge/offers/${encodeURIComponent(offerId)}/view`, { method: 'POST', body: {} })
export const rejectSurgeOffer = (offerId: string) =>
  apiRequest<{ offer: SurgeOffer }>(`/surge/offers/${encodeURIComponent(offerId)}/reject`, { method: 'POST', body: {} })
export const acceptSurgeOffer = (offerId: string) =>
  apiRequest<{
    offer: SurgeOffer
    challenge: MatchChallenge
    room: MatchRoom
    participant: MatchParticipant
    opponent_found: true
    funding_mode: 'not_required'
  }>(`/surge/offers/${encodeURIComponent(offerId)}/accept`, { method: 'POST', body: {} })
export const quoteSurgeRewardEntitlement = (entitlementId: string) =>
  apiRequest<{ entitlement: SurgeRewardEntitlement; quote_locked: boolean; reused: boolean }>(
    `/surge/reward-entitlements/${encodeURIComponent(entitlementId)}/quote`,
    { method: 'POST', body: {} },
  )
export const payoutSurgeRewardEntitlement = (entitlementId: string, walletAddress: string) =>
  apiRequest<{ entitlement: SurgeRewardEntitlement; reused: boolean; broadcast: boolean }>(
    `/surge/reward-entitlements/${encodeURIComponent(entitlementId)}/payout`,
    { method: 'POST', body: { wallet_address: walletAddress } },
  )
