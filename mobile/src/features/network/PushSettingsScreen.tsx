import { useEffect, useState } from 'react'
import { Text } from 'react-native'
import { router } from 'expo-router'
import * as Notifications from 'expo-notifications'
import * as SecureStore from 'expo-secure-store'
import { AppScreen } from '../../components/screen/AppScreen'
import { AppButton } from '../../components/ui/AppButton'
import { FormNotice } from '../../components/ui/FormNotice'
import { registerCurrentPushDevice, unregisterCurrentPushDevice } from '../notifications/pushRegistration'
import { plainApiError } from '../../api/errors'
import { NetworkHero, networkStyles as s } from './network-ui'
import { useLiveNetwork } from './use-live-network'
import { apiRequest } from '../../api/client'
import { useAuthStore } from '../../store/auth-store'
export const pushObservationKey = 'skillsroom.surge.push-observation.v1'
export function PushSettingsScreen() {
  const backend = useLiveNetwork('push-status', () =>
    apiRequest<{
      deliveries: { id: string; state: string; error_code: string | null }[]
      events: { event: string; observed_at: string }[]
    }>('/network/push/status'),
  )
  const [permission, setPermission] = useState('checking'),
    [notice, setNotice] = useState<string | null>(null),
    [busy, setBusy] = useState(false),
    [observation, setObservation] = useState('No remote notification observed yet.')
  async function refresh() {
    const status = await Notifications.getPermissionsAsync()
    setPermission(status.status)
    const raw = await SecureStore.getItemAsync(pushObservationKey)
    if (raw) {
      const value = JSON.parse(raw) as { event: string; at: string; state: string; owner?: string }
      if (value.owner !== useAuthStore.getState().user?.id) return
      setObservation(`${value.event} · ${value.state} · ${new Date(value.at).toLocaleString()}`)
    }
  }
  useEffect(() => {
    let live = true
    void Notifications.getPermissionsAsync()
      .then((status) => {
        if (live) setPermission(status.status)
      })
      .catch(() => {
        if (live) setPermission('unavailable')
      })
    void SecureStore.getItemAsync(pushObservationKey)
      .then((raw) => {
        if (!raw || !live) return
        const value = JSON.parse(raw) as { event: string; at: string; state: string; owner?: string }
        if (value.owner !== useAuthStore.getState().user?.id) return
        setObservation(`${value.event} · ${value.state} · ${new Date(value.at).toLocaleString()}`)
      })
      .catch(() => {})
    return () => {
      live = false
    }
  }, [])
  return (
    <AppScreen>
      <AppButton variant="secondary" onPress={() => router.back()}>
        Back to Profile
      </AppButton>
      <NetworkHero label="REACH THE RIGHT PLAYER" title="Real offers, on your phone.">
        <Text style={s.heroCopy}>
          Skillsroom sends targeted offers through Expo and Firebase. A local reminder is not a network delivery.
        </Text>
      </NetworkHero>
      <Text style={s.strong}>Notification permission: {permission}</Text>
      <Text style={s.copy}>{observation}</Text>
      {notice && <FormNotice tone="info" message={notice} />}
      <AppButton
        loading={busy}
        onPress={() => {
          setBusy(true)
          const expected = useAuthStore.getState().user?.id
          void registerCurrentPushDevice(true, () => useAuthStore.getState().user?.id === expected)
            .then((d) =>
              setNotice(
                d
                  ? 'This installation is registered to your current Skillsroom account.'
                  : 'Permission was not granted. You can still use Radar.',
              ),
            )
            .catch((e) => setNotice(plainApiError(e, 'Could not register this phone.')))
            .finally(() => {
              setBusy(false)
              void refresh()
            })
        }}
      >
        Enable targeted offer notifications
      </AppButton>
      <AppButton
        variant="secondary"
        disabled={busy}
        onPress={() =>
          void unregisterCurrentPushDevice(true)
            .then(() =>
              setNotice('Server delivery is disabled for this installation. Android permission is unchanged.'),
            )
            .catch((e) => setNotice(plainApiError(e, 'Could not disable delivery.')))
        }
      >
        Disable server delivery
      </AppButton>
      <AppButton variant="secondary" onPress={() => void refresh()}>
        Refresh delivery evidence
      </AppButton>
      <Text style={s.copy}>
        Offers keep their server expiry after backgrounding or restart. Tapping an alert checks the exact offer again;
        it never accepts automatically.
      </Text>
      <Text style={s.strong}>Server delivery trail</Text>
      {backend.data?.deliveries.slice(0, 5).map((d) => (
        <Text key={d.id} style={s.copy}>
          {d.state === 'delivered'
            ? 'FCM handoff confirmed'
            : d.state === 'accepted'
              ? 'Queued by Expo; waiting for FCM receipt'
              : d.state.replaceAll('_', ' ')}
          {d.error_code ? ` · ${d.error_code}` : ''}
        </Text>
      ))}
      <Text style={s.copy}>
        Device reports: {backend.data?.events.length ?? 0}. A provider receipt alone does not prove that Android
        displayed the alert.
      </Text>
    </AppScreen>
  )
}
