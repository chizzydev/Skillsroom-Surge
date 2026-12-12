import { useRef, useState } from 'react'
import { Alert, Text, TextInput, View } from 'react-native'
import * as SecureStore from 'expo-secure-store'
import { apiRequest } from '../../api/client'
import { createNetworkCampaign, type OperatorSnapshot } from '../../api/network'
import { getGames } from '../../api/rooms'
import { plainApiError } from '../../api/errors'
import { useAuthStore } from '../../store/auth-store'
import { AppButton } from '../../components/ui/AppButton'
import { SurfaceCard } from '../../components/ui/SurfaceCard'
import { FormNotice } from '../../components/ui/FormNotice'
import { networkStyles as s } from './network-ui'
import { useLiveNetwork } from './use-live-network'
type Campaign = OperatorSnapshot['campaigns'][number]
const key = () => `operator-${Date.now()}-${Math.random().toString(36).slice(2)}`
function useOperatorAction(onChanged: () => Promise<unknown>) {
  const lock = useRef(false),
    [busy, setBusy] = useState(false),
    [notice, setNotice] = useState<string | null>(null)
  async function run(action: () => Promise<unknown>, success: string) {
    if (lock.current) return
    lock.current = true
    setBusy(true)
    setNotice(null)
    try {
      await action()
      await onChanged()
      setNotice(success)
    } catch (e) {
      setNotice(plainApiError(e, 'The action was not confirmed. Refresh the current state before retrying.'))
    } finally {
      lock.current = false
      setBusy(false)
    }
  }
  return { busy, notice, run }
}
export function CampaignActions({ campaign, onChanged }: { campaign: Campaign; onChanged: () => Promise<unknown> }) {
  const action = useOperatorAction(onChanged),
    userId = useAuthStore((x) => x.user?.id),
    [audit, setAudit] = useState<
      { event: string; previous_state: string | null; next_state: string | null; created_at: string }[] | null
    >(null)
  const allowed: Record<string, string[]> = {
    draft: ['scheduled', 'cancelled'],
    scheduled: ['active', 'paused', 'ended', 'cancelled'],
    active: ['paused', 'ended', 'cancelled'],
    paused: ['active', 'ended', 'cancelled'],
    exhausted: ['ended', 'cancelled'],
  }
  async function transition(state: string) {
    const storageKey = `skillsroom.operator.command.${userId}`,
      raw = await SecureStore.getItemAsync(storageKey)
    let pending: { id: string; state: string; requestKey: string } | null = null
    try {
      pending = raw ? JSON.parse(raw) : null
    } catch {
      /* Replace corrupt recovery metadata. */
    }
    if (!pending || pending.id !== campaign.id || pending.state !== state) {
      pending = { id: campaign.id, state, requestKey: key() }
      await SecureStore.setItemAsync(storageKey, JSON.stringify(pending))
    }
    await apiRequest(`/network/campaigns/${campaign.id}/state`, {
      method: 'POST',
      body: { state, requestKey: pending.requestKey },
    })
    await SecureStore.deleteItemAsync(storageKey)
  }
  return (
    <View style={s.stack}>
      {action.notice && <FormNotice tone="info" message={action.notice} />}
      <Text style={s.code}>
        Locked SOL: {campaign.quoted_lamports} quoted / {campaign.pending_lamports} pending. Separate fee/bootstrap
        reserve: {campaign.fee_bootstrap_reserve_lamports} lamports.
      </Text>
      {(allowed[campaign.status] ?? []).map((state) => (
        <AppButton
          key={state}
          disabled={action.busy}
          variant="secondary"
          onPress={() =>
            Alert.alert(
              `${state === 'active' ? 'Activate' : state.charAt(0).toUpperCase() + state.slice(1)} campaign?`,
              `${campaign.name}. The server preserves accepted obligations and checks all commitment limits.`,
              [
                { text: 'Go back', style: 'cancel' },
                {
                  text: 'Confirm',
                  onPress: () => void action.run(() => transition(state), 'Campaign state confirmed.'),
                },
              ],
            )
          }
        >
          {state === 'active' ? 'Activate / resume' : state.charAt(0).toUpperCase() + state.slice(1)}
        </AppButton>
      ))}
      <AppButton
        variant="secondary"
        disabled={action.busy}
        onPress={() =>
          void action.run(async () => {
            const data = await apiRequest<{ events: NonNullable<typeof audit> }>(
              `/network/operator/audit/campaign/${campaign.id}?after=0`,
            )
            setAudit(data.events)
          }, 'Audit loaded.')
        }
      >
        View campaign audit
      </AppButton>
      {audit?.map((event, i) => (
        <Text key={i} style={s.code}>
          {new Date(event.created_at).toLocaleString()} · {event.event.replaceAll('.', ' ')} ·{' '}
          {event.previous_state ?? 'new'} → {event.next_state ?? 'recorded'}
        </Text>
      ))}
    </View>
  )
}
function Field({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  return (
    <View>
      <Text style={s.strong}>{label}</Text>
      <TextInput
        accessibilityLabel={label}
        value={value}
        onChangeText={onChange}
        autoCapitalize="none"
        style={[s.chip, s.copy]}
      />
    </View>
  )
}
export function OperatorCreateCampaign({ onChanged }: { onChanged: () => Promise<unknown> }) {
  const games = useLiveNetwork('operator-games', getGames),
    [open, setOpen] = useState(false),
    [name, setName] = useState(''),
    [game, setGame] = useState(''),
    [budget, setBudget] = useState('5.00'),
    [maximum, setMaximum] = useState<0 | 500000 | 1000000 | 2000000>(500000),
    [region, setRegion] = useState('Nigeria'),
    action = useOperatorAction(onChanged)
  return (
    <SurfaceCard>
      <AppButton variant="dark" onPress={() => setOpen(!open)}>
        {open ? 'Close campaign form' : 'Create a campaign draft'}
      </AppButton>
      {open && (
        <>
          <Text style={s.copy}>Devnet reference budget. Creating a draft does not publish an offer or send SOL.</Text>
          <Field label="Campaign name" value={name} onChange={setName} />
          <Text style={s.strong}>Game</Text>
          {games.data?.games.map((g) => (
            <AppButton variant="secondary" key={g.id} disabled={!g.id} onPress={() => setGame(g.id ?? '')}>
              {game === g.id ? '✓ ' : ''}
              {g.name}
            </AppButton>
          ))}
          <Field label="Reference USD budget" value={budget} onChange={setBudget} />
          <Field label="Region" value={region} onChange={setRegion} />
          <Text style={s.strong}>Maximum rescue reference reward</Text>
          {([0, 500000, 1000000, 2000000] as const).map((amount) => (
            <AppButton key={amount} variant="secondary" onPress={() => setMaximum(amount)}>
              {maximum === amount ? '✓ ' : ''}${(amount / 1000000).toFixed(2)}
            </AppButton>
          ))}
          <Text style={s.copy}>
            Mobile · Competitive · starts now · ends in one hour · up to five simultaneous obligations
          </Text>
          <AppButton
            disabled={action.busy || !name.trim() || !game}
            onPress={() =>
              void action.run(async () => {
                if (!/^\d{1,4}(\.\d{1,2})?$/.test(budget))
                  throw Error('Enter a positive reference USD budget with up to two decimal places.')
                const [whole, fraction = ''] = budget.split('.'),
                  micros = Number(whole) * 1000000 + Number(fraction.padEnd(2, '0')) * 10000
                await createNetworkCampaign({
                  name: name.trim(),
                  gameId: game,
                  platform: 'Mobile',
                  region: region.trim(),
                  skillLevel: 'competitive',
                  startsAt: new Date(Date.now() - 1000).toISOString(),
                  endsAt: new Date(Date.now() + 3600000).toISOString(),
                  budgetMicrousd: micros,
                  maximumMicrousd: maximum,
                  concurrency: 5,
                })
                setOpen(false)
              }, 'Draft created. Schedule and activate it after reviewing its policy.')
            }
          >
            Create draft
          </AppButton>
        </>
      )}
      {action.notice && <FormNotice tone="info" message={action.notice} />}
    </SurfaceCard>
  )
}
export function OperatorRecoveryControls({
  data,
  onChanged,
}: {
  data: OperatorSnapshot
  onChanged: () => Promise<unknown>
}) {
  const [match, setMatch] = useState(''),
    [campaign, setCampaign] = useState(''),
    [side, setSide] = useState<1 | 2>(2),
    [finding, setFinding] = useState(''),
    [reason, setReason] = useState(''),
    action = useOperatorAction(onChanged)
  return (
    <SurfaceCard>
      <Text style={s.title}>Delivery & trust signals</Text>
      {data.push_delivery.map((row) => (
        <Text key={row.state} style={s.copy}>
          Push {row.state === 'delivered' ? 'FCM handoff confirmed' : row.state}: {row.count}
        </Text>
      ))}
      {data.seeker_reviews.map((row) => (
        <Text key={row.id} selectable style={s.code}>
          Seeker token observed across accounts. Review record {row.id} · {new Date(row.checked_at).toLocaleString()}
        </Text>
      ))}
      <Text style={s.title}>Event rescue & review</Text>
      <Text style={s.copy}>
        Server rules remain authoritative. These controls cannot qualify an invalid result or mark a transaction paid.
      </Text>
      <Field label="Tournament match ID" value={match} onChange={setMatch} />
      <Field label="Campaign ID for replacement" value={campaign} onChange={setCampaign} />
      <AppButton variant="secondary" onPress={() => setSide(side === 1 ? 2 : 1)}>
        Absent side: {side} · tap to change
      </AppButton>
      <AppButton
        disabled={action.busy || !match || !campaign}
        onPress={() =>
          void action.run(
            () =>
              apiRequest(`/network/events/${encodeURIComponent(match)}/rescue`, {
                method: 'POST',
                body: { campaignId: campaign, sideIndex: side },
              }),
            'Eligible replacement vacancy opened.',
          )
        }
      >
        Open an eligible replacement vacancy
      </AppButton>
      <Text style={s.title}>Explained trust review</Text>
      <Field label="Finding ID" value={finding} onChange={setFinding} />
      <Field label="Review reason" value={reason} onChange={setReason} />
      {(['allow', 'deny'] as const).map((decision) => (
        <AppButton
          key={decision}
          variant="secondary"
          disabled={action.busy || !finding || reason.trim().length < 10}
          onPress={() =>
            Alert.alert(
              `Record ${decision} decision?`,
              'This reviews the finding only. Result evidence and legitimate qualification are still required.',
              [
                { text: 'Go back', style: 'cancel' },
                {
                  text: 'Confirm review',
                  onPress: () =>
                    void action.run(
                      () =>
                        apiRequest(`/network/operator/findings/${encodeURIComponent(finding)}/review`, {
                          method: 'POST',
                          body: { decision, reason: reason.trim(), requestKey: key() },
                        }),
                      'Explained review recorded.',
                    ),
                },
              ],
            )
          }
        >
          {decision === 'allow' ? 'Clear this explained finding' : 'Keep this finding blocked'}
        </AppButton>
      ))}
      <Text style={s.title}>Pending settlement checks</Text>
      {data.reconciliation.length === 0 && (
        <Text style={s.copy}>No ambiguous settlement is waiting for reconciliation.</Text>
      )}
      {data.reconciliation.map((r) => (
        <View key={r.id}>
          <Text selectable style={s.code}>
            {r.id}
            {'\n'}
            {r.transaction_signature ?? 'No signature reserved'}
          </Text>
          <AppButton
            variant="secondary"
            disabled={action.busy}
            onPress={() =>
              void action.run(
                () => apiRequest(`/network/operator/entitlements/${r.id}/reconcile`, { method: 'POST', body: {} }),
                'Original settlement checked against the chain. No replacement transaction was created.',
              )
            }
          >
            Reconcile original signature
          </AppButton>
        </View>
      ))}
      {action.notice && <FormNotice tone="info" message={action.notice} />}
      <Text style={s.copy}>
        Disputes and holds: {data.disputes.length} / {data.holds.length}. Open the room’s receipt from the queue for
        evidence and history.
      </Text>
    </SurfaceCard>
  )
}
