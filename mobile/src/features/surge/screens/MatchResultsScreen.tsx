import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { router, useLocalSearchParams } from 'expo-router'
import { useEffect, useState } from 'react'
import { readEvidenceDraft, clearEvidenceDraft } from '../../uploads/evidence-draft'
import { EvidenceUploadField } from '../../uploads/components/EvidenceUploadField'
import { EvidenceImage } from '../../uploads/components/EvidenceImage'
import type { UploadedEvidence } from '../../../api/uploads'
import { resultProofPayload } from '../result-proof'
import { StyleSheet, Text, TextInput, View } from 'react-native'
import {
  checkInTournamentMatch,
  getRoomTimeline,
  getRoomResults,
  respondToResultClaim,
  startMatchPlay,
  submitResultClaim,
} from '../../../api/rooms'
import { plainApiError } from '../../../api/errors'
import { AppScreen } from '../../../components/screen/AppScreen'
import { AppButton } from '../../../components/ui/AppButton'
import { SurfaceCard } from '../../../components/ui/SurfaceCard'
import { FormNotice } from '../../../components/ui/FormNotice'
import { useAuthStore } from '../../../store/auth-store'
import { colors, spacing } from '../../../constants/theme'

export function MatchResultsScreen() {
  const { room: roomParam } = useLocalSearchParams<{ room?: string }>(),
    roomId = typeof roomParam === 'string' ? roomParam : ''
  const userId = useAuthStore((s) => s.user?.id),
    qc = useQueryClient()
  const [proof, setProof] = useState(''),
    [score, setScore] = useState(''),
    [image, setImage] = useState<UploadedEvidence | null>(null)
  const [uploadBusy, setUploadBusy] = useState(false)
  const [notice, setNotice] = useState<{ tone: 'error' | 'success'; message: string } | null>(null)
  useEffect(() => {
    let current = true
    if (userId)
      void readEvidenceDraft(userId)
        .then((draft) => {
          if (!current || !draft || draft.roomId !== roomId || useAuthStore.getState().user?.id !== userId) return
          setScore(draft.score)
          setProof(draft.link)
          setImage(draft.image)
          setNotice({
            tone: 'success',
            message: draft.image
              ? 'Your uploaded proof is restored. Review it before submitting.'
              : 'Your match is restored. If image selection was interrupted, choose the image again; no result was submitted.',
          })
        })
        .catch(() => {})
    return () => {
      current = false
    }
  }, [userId, roomId])
  const query = useQuery({
    queryKey: ['match-results', userId, roomId],
    queryFn: () => getRoomResults(roomId),
    enabled: Boolean(userId && roomId),
    refetchInterval: 4000,
  })
  const data = query.data,
    myParticipant = data?.participants.find((p) => p.user_id === userId && p.participant_status === 'joined')
  const pending = data?.claims?.find((c) => c.status === 'submitted')
  const metadata = data?.room.metadata as Record<string, unknown> | undefined
  const tournament = typeof metadata?.tournament_match_id === 'string' && typeof metadata?.tournament_id === 'string'
  const timeline = useQuery({
    queryKey: ['match-timeline', userId, roomId],
    queryFn: () => getRoomTimeline(roomId),
    enabled: Boolean(userId && roomId && tournament),
    refetchInterval: 4000,
  })
  const checkIns = timeline.data?.tournament_match_check_ins ?? []
  const checkedIn = checkIns.some((c) => c.user_id === userId)
  const joined = data?.participants.filter((p) => p.participant_status === 'joined') ?? []
  const allCheckedIn = Boolean(
    timeline.data &&
    !timeline.isError &&
    joined.length &&
    joined.every((p) => checkIns.some((c) => c.participant_id === p.id)),
  )
  const mutation = useMutation({
    mutationFn: async (action: 'check-in' | 'start' | 'submit' | 'agree' | 'dispute') => {
      if (action === 'check-in') return checkInTournamentMatch(roomId)
      if (action === 'start') return startMatchPlay(roomId)
      if (action === 'submit')
        return submitResultClaim(roomId, resultProofPayload(myParticipant!.id, image, score, proof))
      if (!pending) throw new Error('Refresh the room before responding.')
      return respondToResultClaim(pending.id, { response: action })
    },
    onSuccess: async (_result, action) => {
      if (action === 'submit') {
        const draft = await readEvidenceDraft(userId)
        if (draft?.roomId === roomId) await clearEvidenceDraft(draft.id)
      }
      setNotice({
        tone: 'success',
        message:
          action === 'check-in'
            ? 'Event check-in saved. Both players must check in before confirming readiness.'
            : action === 'start'
              ? 'Readiness saved. Play starts when both players confirm.'
              : 'Result action saved. Qualification follows agreement or review.',
      })
      await Promise.all([
        qc.invalidateQueries({ queryKey: ['match-results'] }),
        qc.invalidateQueries({ queryKey: ['surge'] }),
        qc.invalidateQueries({ queryKey: ['match-timeline'] }),
      ])
    },
    onError: (error) =>
      setNotice({ tone: 'error', message: plainApiError(error, 'Could not save the result action.') }),
  })
  const canSubmit = Boolean(
    myParticipant && data && ['active', 'awaiting_results'].includes(data.room.status ?? '') && !pending,
  )
  return (
    <AppScreen>
      <AppButton variant="secondary" onPress={() => router.replace('/(app)/surge')}>
        Back to Surge
      </AppButton>
      <SurfaceCard>
        <Text style={styles.title}>Match result &amp; evidence</Text>
        <Text selectable style={styles.copy}>
          Room {data?.room.room_code ?? roomId}
        </Text>
        <Text style={styles.copy}>State: {data?.room.status ?? 'Loading'}</Text>
        {notice ? <FormNotice {...notice} /> : null}
        {query.isError ? (
          <FormNotice tone="error" message={plainApiError(query.error, 'Could not load this room.')} />
        ) : null}
        <AppButton variant="secondary" onPress={() => void query.refetch()}>
          Refresh result
        </AppButton>
        {data?.room.status === 'funded' && myParticipant ? (
          <>
            {tournament && (
              <>
                <Text style={styles.copy}>
                  {checkedIn
                    ? 'Your event check-in is confirmed.'
                    : 'Check in to this event match before confirming readiness.'}
                </Text>
                {timeline.isError && (
                  <FormNotice tone="error" message="Event check-ins could not be refreshed. Retry before continuing." />
                )}
                {!checkedIn && (
                  <AppButton
                    loading={mutation.isPending}
                    disabled={query.isError}
                    onPress={() => mutation.mutate('check-in')}
                  >
                    Check in to event match
                  </AppButton>
                )}
                {checkedIn && !allCheckedIn && (
                  <Text style={styles.copy}>Waiting for the other player to check in.</Text>
                )}
              </>
            )}
            <AppButton
              loading={mutation.isPending}
              disabled={query.isError || (tournament && !allCheckedIn)}
              onPress={() => mutation.mutate('start')}
            >
              Confirm ready to play
            </AppButton>
          </>
        ) : null}
      </SurfaceCard>
      {canSubmit ? (
        <SurfaceCard>
          <Text style={styles.title}>Submit the played result</Text>
          <Text style={styles.copy}>
            Upload an image of the result. This submits your win claim for the opponent to agree or dispute.
          </Text>
          <EvidenceUploadField
            key={`${userId}:${roomId}`}
            roomId={roomId}
            disabled={mutation.isPending}
            onUploaded={setImage}
            onBusyChange={setUploadBusy}
            draftFields={{ score, link: proof }}
            uploadedEvidence={image}
          />
          {image ? (
            <Text style={styles.copy}>Uploaded image proof is ready. Submission still requires your confirmation.</Text>
          ) : null}
          <TextInput
            accessibilityLabel="Score summary (optional)"
            placeholder="Score summary (optional)"
            placeholderTextColor={colors.muted}
            value={score}
            maxLength={80}
            onChangeText={setScore}
            style={styles.input}
          />
          <TextInput
            accessibilityLabel="Additional link (optional)"
            placeholder="Additional link (optional)"
            placeholderTextColor={colors.muted}
            autoCapitalize="none"
            autoCorrect={false}
            value={proof}
            maxLength={500}
            onChangeText={setProof}
            style={styles.input}
          />
          <AppButton
            loading={mutation.isPending}
            disabled={!image || uploadBusy || !myParticipant}
            onPress={() => mutation.mutate('submit')}
          >
            Submit result with proof
          </AppButton>
        </SurfaceCard>
      ) : null}
      {data?.claims?.map((c) => (
        <SurfaceCard key={c.id}>
          <Text style={styles.title}>Result: {c.status}</Text>
          <Text style={styles.copy}>{c.score_summary || 'No score summary'}</Text>
          <Text selectable style={styles.copy}>
            Claim {c.id}
          </Text>
          {data.evidence_items
            ?.filter((e) => e.result_claim_id === c.id)
            .map((e, i) => (
              <View key={e.id ?? i}>
                {e.evidence_type === 'screenshot' && e.uri ? (
                  <EvidenceImage uri={e.uri} />
                ) : (
                  <Text selectable style={styles.copy}>
                    {e.title}: {e.uri}
                  </Text>
                )}
              </View>
            ))}
          {c.id === pending?.id &&
          myParticipant &&
          c.claimant_participant_id !== myParticipant.id &&
          c.claimed_winner_participant_id !== myParticipant.id ? (
            <>
              <Text style={styles.copy}>
                Agree only if the result and proof are correct. A dispute holds reward qualification for review.
              </Text>
              <AppButton loading={mutation.isPending} onPress={() => mutation.mutate('agree')}>
                Agree with result
              </AppButton>
              <AppButton variant="secondary" loading={mutation.isPending} onPress={() => mutation.mutate('dispute')}>
                Dispute result
              </AppButton>
            </>
          ) : null}
        </SurfaceCard>
      ))}
    </AppScreen>
  )
}
const styles = StyleSheet.create({
  title: { fontSize: 20, fontWeight: '800', color: colors.ink },
  copy: { fontSize: 14, lineHeight: 21, color: colors.muted },
  input: { borderWidth: 1, borderColor: colors.line, borderRadius: 10, padding: spacing.md, color: colors.ink },
})
