import { useEffect, useState } from 'react'
import { router, useLocalSearchParams } from 'expo-router'
import { Text } from 'react-native'
import { AppScreen } from '../../components/screen/AppScreen'
import { AppButton } from '../../components/ui/AppButton'
import { FormNotice } from '../../components/ui/FormNotice'
import { parseSurgeTarget, targetScheme } from './targets'
import { clearPendingTarget } from './pending-target'
import { viewSurgeOffer } from '../../api/surge'
import { loadNetworkShortage } from '../../api/network'
import { getRoomResults } from '../../api/rooms'
import { plainApiError } from '../../api/errors'
import { networkStyles as s } from './network-ui'
export function TargetScreen() {
  const params = useLocalSearchParams<{
      uri?: string
      kind?: string
      id?: string
      expires?: string
      environment?: string
      version?: string
    }>(),
    [error, setError] = useState<string | null>(null)
  const uri =
    params.uri ??
    `${targetScheme}://target?kind=${params.kind ?? ''}&id=${params.id ?? ''}&expires=${encodeURIComponent(params.expires ?? '')}&environment=${params.environment ?? ''}&version=${params.version ?? ''}`
  useEffect(() => {
    let live = true
    void (async () => {
      try {
        const t = parseSurgeTarget(uri)
        if (t.kind === 'offer') {
          const { offer } = await viewSurgeOffer(t.id)
          if (!['delivered', 'viewed', 'created'].includes(offer.status) || Date.parse(offer.expires_at) <= Date.now())
            throw Error('This offer has expired or was filled. Open Radar for current opportunities.')
          if (live) router.replace({ pathname: '/(app)/(tabs)/play', params: { offer: t.id } })
        } else if (t.kind === 'shortage') {
          await loadNetworkShortage(t.id)
          if (live) router.replace({ pathname: '/(app)/opportunity', params: { id: t.id } })
        } else {
          await getRoomResults(t.id)
          if (live) router.replace({ pathname: '/(app)/match-results', params: { room: t.id } })
        }
        await clearPendingTarget(uri)
      } catch (e) {
        if (live) setError(plainApiError(e, 'This rescue is no longer available.'))
        await clearPendingTarget(uri)
      }
    })()
    return () => {
      live = false
    }
  }, [uri])
  return (
    <AppScreen>
      <Text style={s.title}>Checking your rescue…</Text>
      <Text style={s.copy}>Checking access, current availability and expiry with Skillsroom.</Text>
      {error && <FormNotice tone="error" message={error} />}
      <AppButton onPress={() => router.replace('/(app)/(tabs)/radar')}>Open current Radar</AppButton>
    </AppScreen>
  )
}
