import { apiRequest } from './client'
import type { RadarSnapshot, CampaignPolicy } from '../../../packages/contracts/network-v1'
import type { SurgeRewardEntitlement } from './surge'

export type NetworkStatus = {
  observed_at: string
  chain: string
  volatile: boolean
  new_paid_rescues: string
  market: { id: string; price_usd: string; market_timestamp: string; observed_at: string; fresh: boolean } | null
  reference_valuation_only: boolean
  attribution: string
  payouts_enabled: boolean
}
export type ActivityRoom = {
  id: string
  room_code: string
  title: string | null
  status: string
  game_name: string
  shortage_id: string | null
  rescue_kind: string | null
  updated_at: string
  return_vacancy: { id: string; version: number; expires_at: string } | null
}
export type Shortage = {
  id: string
  kind: string
  game_slug: string
  region: string
  platform: string
  skill_level: string
  ends_at: string
  campaign_name: string
  event: { version: number; expires_at: string; rules: Record<string, unknown> } | null
  highest_current_incentive_usd: string | null
  offer: { id: string; expires_at: string } | null
  action: { kind: string; target: string }
  observed_at: string
}
export type OutcomeReceipt = {
  shortage: {
    id: string
    kind: string
    detected_at: string
    match_room_id: string
    constraints_snapshot: Record<string, unknown>
  }
  rounds: {
    id: string
    round_number: number
    incentive_microusd: string
    liability_state: string
    created_at: string
  }[]
  time_to_fill_seconds: number | null
  qualifications: { id: string; status: string; qualification_source: string }[]
  entitlements: (SurgeRewardEntitlement & {
    fee_lamports: string | null
    bootstrap_lamports: string | number
    confirmation: string
    metadata?: { network_market_observation_id?: string }
  })[]
  proof: { id: string; uri: string; sha256: string | null }[]
  chain_receipts: { commitment: string; slot: string; transaction_signature: string }[]
  observed_at: string
}
export type OperatorSnapshot = {
  seeker_reviews: { id: string; user_id: string; wallet_address: string; checked_at: string; expires_at: string }[]
  push_delivery: { state: string; count: number }[]
  campaigns: {
    id: string
    name: string
    status: string
    available_microusd: string
    offered_microusd: string
    contingent_microusd: string
    qualified_unquoted_microusd: string
    quoted_reference_microusd: string
    pending_reference_microusd: string
    quoted_lamports: string
    pending_lamports: string
    fee_bootstrap_reserve_lamports: string
    paid_microusd: string
    runway_days_at_last_24h_spend: string | null
  }[]
  shortages: { id: string; status: string; kind: string; match_room_id: string }[]
  disputes: { id: string; match_room_id: string; status: string }[]
  holds: { id: string; match_room_id: string; reason: string }[]
  event_vacancies: { id: string; status: string; expires_at: string }[]
  reconciliation: { id: string; status: string; transaction_signature: string | null }[]
  worker_health: { state: string }
  metrics: Record<string, unknown>
  market: NetworkStatus['market']
  payer: { balance_lamports: string; fresh: boolean } | null
  coverage: { admission_allowed?: boolean; reason?: string }
}
export const loadNetworkStatus = () => apiRequest<NetworkStatus>('/network/status')
export const loadNetworkActivity = () => apiRequest<{ rooms: ActivityRoom[]; observed_at: string }>('/network/activity')

export const loadNetworkRadar = () => apiRequest<RadarSnapshot>('/network/radar')
export const loadNetworkShortage = (id: string) => apiRequest<Shortage>(`/network/shortages/${encodeURIComponent(id)}`)
export const loadNetworkReceipt = (id: string) =>
  apiRequest<OutcomeReceipt>(`/network/shortages/${encodeURIComponent(id)}/receipt`)
export const loadNetworkOperator = () => apiRequest<OperatorSnapshot>('/network/operator')
export const createNetworkCampaign = (policy: CampaignPolicy) =>
  apiRequest('/network/campaigns', { method: 'POST', body: policy })
