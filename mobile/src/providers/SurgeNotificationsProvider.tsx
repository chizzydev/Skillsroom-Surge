import { useCallback, useEffect, useRef, type ReactNode } from 'react'
import { AppState, Linking } from 'react-native'
import * as Notifications from 'expo-notifications'
import * as SecureStore from 'expo-secure-store'
import { router, useRootNavigationState } from 'expo-router'
import { useQueryClient } from '@tanstack/react-query'
import { useAuthStore } from '../store/auth-store'
import {
  currentInstallationId,
  registerCurrentPushDevice,
  registerRotatedPushDevice,
} from '../features/notifications/pushRegistration'
import { apiRequest } from '../api/client'
import { rememberNotificationTarget, readPendingTarget, rememberTarget } from '../features/network/pending-target'
import { parseSurgeTarget, targetFromNotification } from '../features/network/targets'
import { rescueHaptic } from '../features/network/urgency'
import { pushObservationKey } from '../features/network/PushSettingsScreen'
import { readEvidenceDraft } from '../features/uploads/evidence-draft'

async function reportDeviceEvent(data: Record<string, unknown>, event: 'received' | 'opened') {
  if (
    !useAuthStore.getState().isSignedIn ||
    data.recipient_user_id !== useAuthStore.getState().user?.id ||
    typeof data.notification_id !== 'string'
  )
    return
  const installationId = await currentInstallationId()
  await apiRequest('/network/push/events', {
    method: 'POST',
    body: { notificationId: data.notification_id, installationId, event },
  }).catch(() => {})
}
Notifications.setNotificationHandler({
  handleNotification: async (notification) => {
    const data = (notification.request.content.data ?? {}) as Record<string, unknown>
    let show = true
    if (data.recipient_user_id && data.recipient_user_id !== useAuthStore.getState().user?.id) show = false
    try {
      const uri = targetFromNotification(data)
      if (uri) parseSurgeTarget(uri)
    } catch {
      show = false
    }
    return { shouldPlaySound: false, shouldSetBadge: false, shouldShowBanner: show, shouldShowList: show }
  },
})
export function SurgeNotificationsProvider({ children }: { children: ReactNode }) {
  const userId = useAuthStore((state) => state.user?.id),
    bootstrapping = useAuthStore((state) => state.isBootstrapping),
    navigation = useRootNavigationState(),
    qc = useQueryClient(),
    mounted = useRef(true),
    lastTarget = useRef<string | null>(null)
  const deliver = useCallback(async () => {
    const user = useAuthStore.getState()
    if (user.isBootstrapping || !user.user?.id || !navigation?.key) return
    const uri = await readPendingTarget(user.user.id)
    if (!uri) {
      lastTarget.current = null
      return
    }
    if (uri !== lastTarget.current && mounted.current) {
      lastTarget.current = uri
      router.replace({ pathname: '/(app)/target', params: { uri } })
    }
  }, [navigation?.key])
  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])
  useEffect(() => {
    if (!bootstrapping && userId) {
      void registerCurrentPushDevice(false, () => useAuthStore.getState().user?.id === userId).catch(() => {})
      void deliver()
    }
  }, [userId, bootstrapping, deliver])
  useEffect(() => {
    async function incoming(url: string, initial = false) {
      try {
        parseSurgeTarget(url, Date.now(), true)
        if (!(await rememberTarget(url, undefined, initial))) return
        await deliver()
      } catch {
        /* Unsupported links never execute arbitrary URLs. */
      }
    }
    const links = Linking.addEventListener('url', (e) => void incoming(e.url))
    void Linking.getInitialURL().then(async (url) => {
      if (url && !(await readEvidenceDraft().catch(() => null))) void incoming(url, true)
    })
    const response = Notifications.addNotificationResponseReceivedListener((r) => void handleResponse(r))
    const received = Notifications.addNotificationReceivedListener((n) => {
      const data = (n.request.content.data ?? {}) as Record<string, unknown>
      if (data.recipient_user_id !== useAuthStore.getState().user?.id) return
      void reportDeviceEvent(data, 'received')
      void SecureStore.setItemAsync(
        pushObservationKey,
        JSON.stringify({
          event: 'Remote notification received',
          owner: data.recipient_user_id,
          at: new Date().toISOString(),
          state: AppState.currentState,
          notificationId: n.request.content.data?.notification_id,
        }),
      )
      void qc.invalidateQueries({ queryKey: ['surge'] })
      void qc.invalidateQueries({ queryKey: ['network'] })
      void rescueHaptic('offer')
    })
    const rotated = Notifications.addPushTokenListener((token) => {
      const expected = useAuthStore.getState().user?.id
      if (expected)
        void registerRotatedPushDevice(token, () => useAuthStore.getState().user?.id === expected).catch(() => {})
    })
    const active = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        void qc.invalidateQueries({ queryKey: ['network'] })
        void deliver()
      }
    })
    async function handleResponse(r: Notifications.NotificationResponse) {
      const data = (r.notification.request.content.data ?? {}) as Record<string, unknown>
      try {
        const uri = targetFromNotification(data)
        if (!uri) return
        if (
          !(await rememberNotificationTarget(
            `${r.notification.request.identifier}:${r.actionIdentifier}`,
            uri,
            typeof data.recipient_user_id === 'string' ? data.recipient_user_id : undefined,
          ))
        )
          return
        void reportDeviceEvent(data, 'opened')
        await SecureStore.setItemAsync(
          pushObservationKey,
          JSON.stringify({
            event: 'Remote notification opened',
            owner: data.recipient_user_id,
            at: new Date().toISOString(),
            state: AppState.currentState,
            notificationId: data.notification_id,
          }),
        )
        await deliver()
        await Notifications.clearLastNotificationResponseAsync()
      } catch {
        /* Malformed remote metadata cannot navigate outside Surge. */
      }
    }
    void Notifications.getLastNotificationResponseAsync().then((r) => {
      if (r) void handleResponse(r)
    })
    return () => {
      links.remove()
      response.remove()
      received.remove()
      rotated.remove()
      active.remove()
    }
  }, [deliver, qc])
  return children
}
