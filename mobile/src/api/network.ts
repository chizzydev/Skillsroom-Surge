import { apiRequest } from './client'
import type { RadarSnapshot, CampaignPolicy } from '../../../packages/contracts/network-v1'

export const loadNetworkRadar = () => apiRequest<RadarSnapshot>('/network/radar')
export const loadNetworkShortage = (id: string) => apiRequest(`/network/shortages/${encodeURIComponent(id)}`)
export const loadNetworkReceipt = (id: string) => apiRequest(`/network/shortages/${encodeURIComponent(id)}/receipt`)
export const loadNetworkOperator = () => apiRequest('/network/operator')
export const createNetworkCampaign = (policy: CampaignPolicy) =>
  apiRequest('/network/campaigns', { method: 'POST', body: policy })
