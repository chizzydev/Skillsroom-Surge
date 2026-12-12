import { useQueryClient } from '@tanstack/react-query'
import { useEffect, useRef, type ReactNode } from 'react'
import { router, useRootNavigationState } from 'expo-router'

import { ActionFeedbackProvider } from './ActionFeedbackProvider'
import { useAuthStore } from '../store/auth-store'
import { consumeInterruptedWalletHandoff } from '../features/surge/wallet-handoff'
import { SurgeNotificationsProvider } from './SurgeNotificationsProvider'
import { SurgeSnapshotBridge } from './SurgeSnapshotBridge'
import { readEvidenceDraft, clearOtherEvidenceDraft } from '../features/uploads/evidence-draft'

export function ChampionshipRuntimeBridge({ children }: { children: ReactNode }) {
  const runtimeQueryClient = useQueryClient()
  useEffect(
    () =>
      useAuthStore.subscribe((next, previous) => {
        if (next.user?.id !== previous.user?.id) {
          runtimeQueryClient.clear()
          const owner = next.user?.id
          if (owner)
            void clearOtherEvidenceDraft(owner, () => useAuthStore.getState().user?.id === owner).catch(() => {})
        }
      }),
    [runtimeQueryClient],
  )
  const bootstrap = useAuthStore((state) => state.bootstrap)
  const userId = useAuthStore((state) => state.user?.id)
  const isSignedIn = useAuthStore((state) => state.isSignedIn)
  const isBootstrapping = useAuthStore((state) => state.isBootstrapping)
  const navigation = useRootNavigationState()
  const restoredEvidence = useRef<string | null>(null)

  useEffect(() => {
    if (isBootstrapping || !isSignedIn || !userId || !navigation?.key) return
    let active = true
    void readEvidenceDraft(userId)
      .then((draft) => {
        if (!active || !draft || useAuthStore.getState().user?.id !== userId || restoredEvidence.current === draft.id)
          return
        restoredEvidence.current = draft.id
        router.replace({ pathname: '/(app)/match-results', params: { room: draft.roomId } })
      })
      .catch(() => {})
    return () => {
      active = false
    }
  }, [isBootstrapping, isSignedIn, userId, navigation?.key])

  useEffect(() => {
    void bootstrap()
  }, [bootstrap])

  useEffect(() => {
    if (isBootstrapping || !isSignedIn || !userId || !navigation?.key) return
    let active = true
    void consumeInterruptedWalletHandoff(userId)
      .then((interrupted) => {
        if (active && interrupted) router.replace({ pathname: '/(app)/surge', params: { walletInterrupted: '1' } })
      })
      .catch(() => {
        /* Recovery metadata must never block normal Auth/Home bootstrap. */
      })
    return () => {
      active = false
    }
  }, [isBootstrapping, isSignedIn, userId, navigation?.key])

  return (
    <ActionFeedbackProvider>
      <SurgeNotificationsProvider>
        <SurgeSnapshotBridge />
        {children}
      </SurgeNotificationsProvider>
    </ActionFeedbackProvider>
  )
}
