import { useEffect, useState } from 'react'
import { AppState } from 'react-native'
import { useQuery } from '@tanstack/react-query'
import { useAuthStore } from '../store/auth-store'
import { loadNetworkRadar } from '../api/network'
import { getSurgeMe } from '../api/surge'
import { setWidgetOwner, updateWidget } from '../features/network/widget'
import { targetUri } from '../features/network/targets'
export function SurgeSnapshotBridge() {
  const userId = useAuthStore((s) => s.user?.id),
    bootstrapping = useAuthStore((s) => s.isBootstrapping),
    [active, setActive] = useState(AppState.currentState === 'active')
  const radar = useQuery({
    queryKey: ['network', 'radar', userId, ''],
    queryFn: loadNetworkRadar,
    enabled: Boolean(userId && active),
    refetchInterval: active ? 15000 : false,
  })
  const me = useQuery({
    queryKey: ['network', 'surge', userId, ''],
    queryFn: getSurgeMe,
    enabled: Boolean(userId && active),
    refetchInterval: active ? 15000 : false,
  })
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (s) => setActive(s === 'active'))
    return () => subscription.remove()
  }, [])
  useEffect(() => {
    if (bootstrapping) return
    void setWidgetOwner(userId ?? null).catch(() => {})
  }, [userId, bootstrapping])
  useEffect(() => {
    if (!userId || !radar.data || !me.data || radar.isError || me.isError) return
    const owner = userId,
      data = radar.data,
      surge = me.data
    let live = true
    void (async () => {
      await setWidgetOwner(owner)
      if (!live || useAuthStore.getState().user?.id !== owner) return
      const offer = surge.offers.find((o) => Date.parse(o.expires_at) > Date.now()),
        cohort = data.cohorts.find((c) => c.demand_count > 0 && Date.parse(c.expires_at) > Date.now()),
        shortage = cohort ? /\/shortages\/([0-9a-f-]{36})$/i.exec(cohort.target)?.[1] : null
      const target = offer
        ? targetUri({ kind: 'offer', id: offer.id, expiresAt: offer.expires_at, environment: 'devnet', version: '1' })
        : shortage && cohort
          ? targetUri({
              kind: 'shortage',
              id: shortage,
              expiresAt: new Date(Math.min(Date.parse(cohort.expires_at), Date.now() + 300000)).toISOString(),
              environment: 'devnet',
              version: '1',
            })
          : null
      await updateWidget({
        owner,
        readyUntil: surge.ready_window?.expires_at ?? null,
        shortages: data.cohorts.reduce((sum, c) => sum + c.demand_count, 0),
        reward: Math.max(0, ...data.cohorts.map((c) => Number(c.highest_incentive_usd ?? 0))).toFixed(2),
        observedAt: data.observed_at,
        target,
      })
    })().catch(() => {})
    return () => {
      live = false
    }
  }, [userId, radar.data, radar.isError, me.data, me.isError])
  return null
}
