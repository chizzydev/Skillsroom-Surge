import { useEffect, useState } from 'react'
import { settlementMessage } from '../surge/settlement-copy'
import { Linking, Pressable, Share, Switch, Text, TextInput, View } from 'react-native'
import { router, useLocalSearchParams } from 'expo-router'
import {
  loadNetworkActivity,
  loadNetworkOperator,
  loadNetworkRadar,
  loadNetworkReceipt,
  loadNetworkShortage,
} from '../../api/network'
import { getSurgeMe } from '../../api/surge'
import { plainApiError } from '../../api/errors'
import { AppScreen } from '../../components/screen/AppScreen'
import { AppButton } from '../../components/ui/AppButton'
import { SurfaceCard } from '../../components/ui/SurfaceCard'
import { FormNotice } from '../../components/ui/FormNotice'
import { useAuthStore } from '../../store/auth-store'
import { MarketCard, NetworkEmpty, NetworkHero, networkStyles as s } from './network-ui'
import { exactSol, remaining, useClock, useLiveNetwork } from './use-live-network'
import { hapticsEnabled, setHapticsEnabled } from './urgency'
import { WalletIdentityCard } from './WalletIdentityCard'
import { pinSurgeWidget } from './widget'
import { RescueQr } from './RescueQr'
import { CampaignActions, OperatorCreateCampaign, OperatorRecoveryControls } from './OperatorControls'
import { PlayerProfileCard } from './PlayerProfileCard'
import { OriginalReturnButton } from './OriginalReturnButton'
import { targetScheme } from './targets'

const play = () => router.push('/(app)/(tabs)/play')
export function NetworkHomeScreen() {
  const user = useAuthStore((state) => state.user),
    now = useClock()
  const me = useLiveNetwork('surge', getSurgeMe),
    radar = useLiveNetwork('radar', loadNetworkRadar)
  const offers =
    me.data?.offers.filter(
      (o) => ['delivered', 'viewed', 'created'].includes(o.status) && Date.parse(o.expires_at) > now,
    ) ?? []
  return (
    <AppScreen>
      <NetworkHero label="SKILLSROOM SURGE" title="What can you play now?">
        {user?.username && (
          <Text numberOfLines={1} style={s.heroCopy}>
            Hi, {user.display_name || user.username}.
          </Text>
        )}
        <Text style={s.heroCopy}>A player is missing. You could be the match.</Text>
        <AppButton onPress={play}>Ready now</AppButton>
      </NetworkHero>
      {me.isError && (
        <FormNotice tone="error" message="Live activity is unavailable. Reconnect before acting on an offer." />
      )}
      <View style={s.row}>
        <Text style={s.title}>Your next move</Text>
        <Text style={s.code}>DEVNET</Text>
      </View>
      {me.data?.ready_window && (
        <SurfaceCard>
          <Text style={s.strong}>
            {Date.parse(me.data.ready_window.expires_at) > now
              ? `Ready for ${remaining(me.data.ready_window.expires_at, now)}`
              : 'Ready window ended'}
          </Text>
          <Text style={s.copy}>
            {me.data.ready_window.platform} · {me.data.ready_window.region}
          </Text>
          <AppButton variant="secondary" onPress={play}>
            Manage availability
          </AppButton>
        </SurfaceCard>
      )}
      {offers.slice(0, 2).map((o) => (
        <SurfaceCard key={o.id}>
          <Text style={s.strong}>{o.title || 'A match needs you'}</Text>
          <Text style={s.copy}>
            {o.game_name} · {o.region} · {remaining(o.expires_at, now)} left
          </Text>
          <Text style={s.title}>
            {Number(o.incentive_reference_usd) > 0
              ? `+$${Number(o.incentive_reference_usd).toFixed(2)} reference reward`
              : 'Fill it without an incentive'}
          </Text>
          <AppButton onPress={() => router.push({ pathname: '/(app)/(tabs)/play', params: { offer: o.id } })}>
            View this offer
          </AppButton>
        </SurfaceCard>
      ))}
      {!offers.length && (
        <NetworkEmpty title="No targeted offers right now">
          Set Ready Now to let Surge find compatible opportunities. Availability expires automatically.
        </NetworkEmpty>
      )}
      {(me.data?.assignments ?? [])
        .filter((r) => !['completed', 'cancelled', 'expired', 'settled', 'closed'].includes(r.status))
        .slice(0, 2)
        .map((r) => (
          <SurfaceCard key={r.id}>
            <Text style={s.strong}>{r.title || `Room ${r.room_code}`}</Text>
            <Text style={s.copy}>{r.status.replaceAll('_', ' ')}</Text>
            <AppButton onPress={() => router.push({ pathname: '/(app)/match-results', params: { room: r.id } })}>
              Open match & evidence
            </AppButton>
          </SurfaceCard>
        ))}
      <SurfaceCard>
        <Text style={s.title}>The network needs players</Text>
        <Text style={s.copy}>
          {radar.data?.cohorts.reduce((sum, c) => sum + c.demand_count, 0) ?? '—'} open shortages · compatible supply
          and incentives are checked on the server.
        </Text>
        <AppButton variant="secondary" onPress={() => router.push('/(app)/(tabs)/radar')}>
          Explore Radar
        </AppButton>
      </SurfaceCard>
      <MarketCard />
      <AppButton variant="secondary" onPress={() => router.push('/(app)/(tabs)/activity')}>
        Your activity & receipts
      </AppButton>
    </AppScreen>
  )
}
export function RadarScreen() {
  const q = useLiveNetwork('radar', loadNetworkRadar),
    now = useClock(),
    [filter, setFilter] = useState('')
  const stale = !q.data || q.isError || now - Date.parse(q.data.observed_at) > 45000
  const cohorts =
    q.data?.cohorts.filter(
      (c) =>
        Date.parse(c.expires_at) > now &&
        `${c.game_name} ${c.platform} ${c.region}`.toLowerCase().includes(filter.toLowerCase()),
    ) ?? []
  return (
    <AppScreen>
      <NetworkHero label="SURGE RADAR" title="Find where you’re needed.">
        <Text style={s.heroCopy}>Real shortages. Compatible players. The smallest justified reward.</Text>
      </NetworkHero>
      <View style={s.row}>
        <Text style={s.strong}>{stale ? 'Waiting for a fresh network view' : 'Live network view'}</Text>
        <Text style={s.code}>{q.data ? new Date(q.data.observed_at).toLocaleTimeString() : 'Connecting'}</Text>
      </View>
      {stale && (
        <FormNotice
          tone="info"
          message="This view may be out of date. Every opportunity is checked again before you act."
        />
      )}
      <TextInput
        accessibilityLabel="Filter Radar by game, platform or region"
        placeholder="Game, platform or region"
        placeholderTextColor="#526173"
        value={filter}
        onChangeText={setFilter}
        style={[s.chip, s.strong]}
      />
      <AppButton variant="secondary" loading={q.isFetching} onPress={() => void q.refetch()}>
        Refresh Radar
      </AppButton>
      {!cohorts.length && (
        <NetworkEmpty title={q.isLoading ? 'Finding the network…' : 'No current opportunities here'}>
          Try another filter or set Ready Now. Expired and filled targets are removed automatically.
        </NetworkEmpty>
      )}
      {cohorts.map((c, i) => (
        <SurfaceCard key={`${c.game_id}-${c.platform}-${c.region}-${i}`}>
          <View style={s.row}>
            <Text style={s.title}>{c.game_name}</Text>
            <Text style={s.strong}>
              {c.severity === 'critical'
                ? 'Players needed urgently'
                : c.severity === 'high'
                  ? 'Players needed'
                  : 'Available network'}
            </Text>
          </View>
          {(c.event_demand_count ?? 0) > 0 && (
            <Text style={s.strong}>
              {c.event_demand_count} urgent event replacement{c.event_demand_count === 1 ? '' : 's'}
            </Text>
          )}
          <Text style={s.copy}>
            {c.platform} · {c.region} · {c.skill_level}
          </Text>
          <Text style={s.copy}>
            {c.demand_count} shortages · {c.ready_supply} ready players · {remaining(c.expires_at, now)} remaining
          </Text>
          <Text style={s.strong}>
            {Number(c.highest_incentive_usd) > 0
              ? `Up to $${Number(c.highest_incentive_usd).toFixed(2)} reference reward`
              : 'No paid incentive currently needed'}
          </Text>
          <AppButton
            disabled={stale}
            onPress={() => {
              const id = /\/shortages\/([0-9a-f-]{36})$/i.exec(c.target)?.[1]
              if (id) router.push({ pathname: '/(app)/opportunity', params: { id } })
              else
                router.push({
                  pathname: '/(app)/(tabs)/play',
                  params: { game: c.game_slug, platform: c.platform, region: c.region, skill: c.skill_level },
                })
            }}
          >
            {' '}
            {c.demand_count ? 'Check this opportunity' : 'Join this Ready Now pool'}{' '}
          </AppButton>
        </SurfaceCard>
      ))}
      <AppButton variant="secondary" onPress={() => router.push('/(app)/scan')}>
        Scan a rescue QR
      </AppButton>
      <MarketCard />
    </AppScreen>
  )
}
export function OpportunityScreen() {
  const [qr, setQr] = useState<string | null>(null)
  const { id } = useLocalSearchParams<{ id: string }>(),
    q = useLiveNetwork('shortage', () => loadNetworkShortage(id), id),
    now = useClock()
  const current = Boolean(
    q.data && !q.isError && now - Date.parse(q.data.observed_at) < 30000 && Date.parse(q.data.ends_at) > now,
  )
  return (
    <AppScreen>
      <AppButton variant="secondary" onPress={() => router.replace('/(app)/(tabs)/radar')}>
        Back to Radar
      </AppButton>
      <NetworkHero
        label={q.data?.kind === 'event' ? 'EVENT RESCUE' : 'RESCUE OPPORTUNITY'}
        title={q.data?.kind === 'event' ? 'An event needs a replacement.' : 'One player can make the match.'}
      >
        <Text style={s.heroCopy}>First valid acceptance wins. Opening this page does not reserve a place.</Text>
      </NetworkHero>
      {q.isError && (
        <FormNotice tone="error" message={plainApiError(q.error, 'This opportunity is no longer available.')} />
      )}
      {q.data && (
        <SurfaceCard>
          <Text style={s.title}>{q.data.game_slug.replaceAll('-', ' ')}</Text>
          <Text style={s.copy}>
            {q.data.platform} · {q.data.region} · {q.data.skill_level}
          </Text>
          <Text style={s.copy}>
            The server checks eligibility, availability, current vacancy and campaign coverage.
          </Text>
          <Text style={s.strong}>
            {Number(q.data.highest_current_incentive_usd) > 0
              ? `Current reward: $${Number(q.data.highest_current_incentive_usd).toFixed(2)} reference`
              : 'No incentive needed yet'}
          </Text>
          <AppButton
            disabled={!current}
            onPress={() =>
              router.push({
                pathname: '/(app)/(tabs)/play',
                params: q.data?.offer
                  ? { offer: q.data.offer.id }
                  : {
                      game: q.data?.game_slug,
                      platform: q.data?.platform,
                      region: q.data?.region,
                      skill: q.data?.skill_level,
                    },
              })
            }
          >
            {q.data.offer
              ? `View your offer · ${remaining(q.data.offer.expires_at, now)}`
              : 'Set compatible availability'}
          </AppButton>
          <AppButton
            variant="secondary"
            disabled={!current}
            onPress={() =>
              setQr(
                `${targetScheme}://target?kind=shortage&id=${id}&expires=${encodeURIComponent(new Date(Math.min(Date.parse(q.data!.ends_at), Date.now() + 300000)).toISOString())}&environment=devnet&version=1`,
              )
            }
          >
            Show rescue QR
          </AppButton>
          {qr && current && (
            <>
              <RescueQr uri={qr} />
              <Text style={s.code}>
                This code expires at the opportunity deadline or within five minutes. Refresh to create another.
              </Text>
            </>
          )}
          <Text style={s.copy}>
            Supported by {q.data.campaign_name}
            {q.data.event
              ? ` · event vacancy v${q.data.event.version} · ${remaining(q.data.event.expires_at, now)} remaining`
              : ''}
          </Text>
          <AppButton
            variant="secondary"
            disabled={!current}
            onPress={() =>
              void Share.share({
                message: `${targetScheme}://target?kind=shortage&id=${id}&expires=${encodeURIComponent(new Date(Math.min(Date.parse(q.data!.ends_at), Date.now() + 300000)).toISOString())}&environment=devnet&version=1`,
              })
            }
          >
            Share a five-minute rescue link
          </AppButton>
        </SurfaceCard>
      )}
      <AppButton variant="secondary" loading={q.isFetching} onPress={() => void q.refetch()}>
        Check current availability
      </AppButton>
    </AppScreen>
  )
}
export function ActivityScreen() {
  const q = useLiveNetwork('activity', loadNetworkActivity),
    rewards = useLiveNetwork('surge', getSurgeMe)
  return (
    <AppScreen>
      <NetworkHero label="YOUR ACTIVITY" title="Every rescue has a story.">
        <Text style={s.heroCopy}>Your matches, evidence and rewards, from invitation to final outcome.</Text>
      </NetworkHero>
      {q.isError && <FormNotice tone="error" message="Could not refresh activity. Saved rows may be out of date." />}
      <AppButton
        variant="secondary"
        loading={q.isFetching}
        onPress={() => {
          void q.refetch()
          void rewards.refetch()
        }}
      >
        Refresh activity
      </AppButton>
      {q.data?.rooms.map((r) => (
        <SurfaceCard key={r.id}>
          <Text style={s.title}>{r.title || r.game_name}</Text>
          <Text style={s.copy}>
            {r.game_name} · {r.room_code} · {r.status.replaceAll('_', ' ')}
          </Text>
          {r.rescue_kind === 'event' && <Text style={s.strong}>Event replacement</Text>}
          <AppButton onPress={() => router.push({ pathname: '/(app)/match-results', params: { room: r.id } })}>
            Match, result & evidence
          </AppButton>
          {r.shortage_id && (
            <AppButton
              variant="secondary"
              onPress={() => router.push({ pathname: '/(app)/receipt', params: { id: r.shortage_id! } })}
            >
              Outcome receipt
            </AppButton>
          )}
          {r.return_vacancy && <OriginalReturnButton vacancy={r.return_vacancy} onChanged={() => q.refetch()} />}
        </SurfaceCard>
      ))}
      {!q.isLoading && !q.data?.rooms.length && (
        <NetworkEmpty title="Your next rescue starts here">
          Accepted matches appear here. Result proof and agreement or review decide qualification.
        </NetworkEmpty>
      )}
      <Text style={s.title}>Reward history</Text>
      <SurfaceCard>
        <Text style={s.strong}>Settlement proof · prior isolated lab</Text>
        <Text style={s.copy}>
          Current rewards show their own campaign settlement status. A prior assumed-play lab match proved one exact payment:
          0.008621756 devnet SOL (8,621,756 lamports), locked from a $0.50 CoinGecko reference quote.
          This is historical test evidence, separate from your activity.
        </Text>
        <Text accessibilityRole="link" style={s.link}
          onPress={() => void Linking.openURL('https://www.coingecko.com/en/coins/solana')}>
          Data provided by CoinGecko · locked historical reference
        </Text>
        <Signature value="2neVLSVVjvc97sC4TvQXmWTdhZ2LW58WMMns46aXKGAtF2cGeZQxiKEFfoUKbgU6XFTnxuJ1hAZCmfQQfVFjPvSU" />
      </SurfaceCard>
      {rewards.data?.reward_entitlements.map((e) => {
        const automatic = rewards.data?.autonomous_settlements?.find(item => item.entitlement_id === e.id)
        return (
        <SurfaceCard key={e.id}>
          <Text style={s.strong}>{e.title || `Room ${e.room_code}`}</Text>
          {automatic ? <FormNotice tone={automatic.state === 'held' ? 'warning' : 'info'} message={settlementMessage(automatic.state, automatic.reason)} /> : null}
          <Text style={s.copy}>
            {e.status === 'paid' ? 'Solana paid' : e.status.replaceAll('_', ' ')} ·{' '}
            {e.authorization_status || 'Qualification required'}
          </Text>
          {e.reward_lamports && (
            <Text selectable style={s.title}>
              {exactSol(e.reward_lamports)} SOL
            </Text>
          )}
          {e.quote_price_usd && (
            <Text style={s.copy}>
              ${Number(e.reference_reward_usd).toFixed(2)} reference ÷ ${e.quote_price_usd}/SOL · locked CoinGecko rate
            </Text>
          )}
          {e.quote_price_usd && (
            <Text
              accessibilityRole="link"
              style={s.link}
              onPress={() => void Linking.openURL('https://www.coingecko.com/en/coins/solana')}
            >
              Data provided by CoinGecko · devnet reference
            </Text>
          )}
          {e.transaction_signature && <Signature value={e.transaction_signature} />}
          <AppButton variant="secondary" onPress={play}>
            Open reward details
          </AppButton>
        </SurfaceCard>
        )
      })}
    </AppScreen>
  )
}
function Signature({ value }: { value: string }) {
  return (
    <>
      <Text selectable style={s.code}>
        {value}
      </Text>
      <AppButton
        variant="secondary"
        onPress={() => {
          if (/^[1-9A-HJ-NP-Za-km-z]{64,100}$/.test(value))
            void Linking.openURL(`https://explorer.solana.com/tx/${value}?cluster=devnet`)
        }}
      >
        Verify on Solana Explorer ↗
      </AppButton>
    </>
  )
}
export function ReceiptScreen() {
  const { id } = useLocalSearchParams<{ id: string }>(),
    q = useLiveNetwork('receipt', () => loadNetworkReceipt(id), id),
    [detail, setDetail] = useState(false)
  const r = q.data
  return (
    <AppScreen>
      <AppButton variant="secondary" onPress={() => router.replace('/(app)/(tabs)/activity')}>
        Back to Activity
      </AppButton>
      <NetworkHero label="OUTCOME RECEIPT" title="From missing player to outcome.">
        <Text style={s.heroCopy}>A server-verified record. Devnet amounts are reference economics.</Text>
      </NetworkHero>
      {q.isError && <FormNotice tone="error" message={plainApiError(q.error, 'Could not load this receipt.')} />}
      {r && (
        <>
          <SurfaceCard>
            <Text style={s.title}>Why a rescue?</Text>
            <Text style={s.copy}>
              {r.shortage.kind === 'event'
                ? 'A checked-in event needed a replacement.'
                : 'An open match needed a compatible opponent.'}
            </Text>
            <Text style={s.copy}>
              Detected {new Date(r.shortage.detected_at).toLocaleString()}
              {r.time_to_fill_seconds !== null
                ? ` · filled in ${Math.round(r.time_to_fill_seconds)} seconds`
                : ' · not filled yet'}
            </Text>
          </SurfaceCard>
          <SurfaceCard>
            <Text style={s.title}>How Surge intervened</Text>
            {r.rounds.map((round) => (
              <View key={round.id}>
                <Text style={s.strong}>
                  Round {round.round_number} ·{' '}
                  {Number(round.incentive_microusd) > 0
                    ? `$${(Number(round.incentive_microusd) / 1000000).toFixed(2)} reference`
                    : 'No incentive'}
                </Text>
                <Text style={s.copy}>{round.liability_state.replaceAll('_', ' ')}</Text>
              </View>
            ))}
          </SurfaceCard>
          <SurfaceCard>
            <Text style={s.title}>Result & qualification</Text>
            <Text style={s.copy}>
              {r.proof.length} evidence item{r.proof.length === 1 ? '' : 's'}
            </Text>
            {r.qualifications.map((a) => (
              <Text key={a.id} style={s.strong}>
                {a.status.replaceAll('_', ' ')} · {a.qualification_source.replaceAll('_', ' ')}
              </Text>
            ))}
            {!r.qualifications.length && (
              <Text style={s.copy}>Qualification is waiting for result evidence and resolution.</Text>
            )}
          </SurfaceCard>
          {r.entitlements.map((e) => (
            <SurfaceCard key={e.id}>
              <Text style={s.title}>Your reward</Text>
              <Text style={s.copy}>${Number(e.reference_reward_usd).toFixed(2)} USD reference</Text>
              {e.quote_price_usd && (
                <>
                  <Text style={s.strong}>CoinGecko locked rate: ${e.quote_price_usd} / SOL</Text>
                  <Text style={s.copy}>
                    Locked {new Date(e.quote_timestamp!).toLocaleString()}. Later prices do not change this reward.
                  </Text>
                </>
              )}
              {e.reward_lamports && (
                <>
                  <Text selectable style={s.title}>
                    {exactSol(e.reward_lamports)} SOL
                  </Text>
                  <Text selectable style={s.code}>
                    {e.reward_lamports} exact lamports
                  </Text>
                </>
              )}
              <Text style={s.copy}>
                {e.status === 'paid' ? 'Paid on Solana' : e.status.replaceAll('_', ' ')} ·{' '}
                {e.confirmation.replaceAll('_', ' ')}
              </Text>
              <Text style={s.copy}>
                Fees: {e.fee_lamports ?? 'not observed'} lamports · recipient bootstrap: {e.bootstrap_lamports}
              </Text>
              {e.authorization_status && ['revoked', 'blocked'].includes(e.authorization_status) && (
                <FormNotice
                  tone="info"
                  message={`Reward ${e.authorization_status}. Existing paid history remains visible.`}
                />
              )}
              {e.transaction_signature && <Signature value={e.transaction_signature} />}
              <Text style={s.link} onPress={() => void Linking.openURL('https://www.coingecko.com/en/coins/solana')}>
                Data provided by CoinGecko ↗
              </Text>
            </SurfaceCard>
          ))}
          <AppButton variant="secondary" onPress={() => setDetail(!detail)}>
            {detail ? 'Hide verification detail' : 'Show verification detail'}
          </AppButton>
          {detail && (
            <SurfaceCard>
              <Text selectable style={s.code}>
                Shortage {r.shortage.id}
                {'\n'}Room {r.shortage.match_room_id}
              </Text>
              {r.proof.map((p) => (
                <Text selectable key={p.id} style={s.code}>
                  Proof {p.id}
                  {'\n'}SHA256 {p.sha256 || 'Legacy proof'}
                </Text>
              ))}
              {r.chain_receipts.map((c, i) => (
                <Text selectable key={i} style={s.code}>
                  {c.commitment} · slot {c.slot}
                </Text>
              ))}
            </SurfaceCard>
          )}
        </>
      )}
      <AppButton variant="secondary" loading={q.isFetching} onPress={() => void q.refetch()}>
        Refresh receipt
      </AppButton>
    </AppScreen>
  )
}
export function NetworkProfileScreen() {
  const user = useAuthStore((state) => state.user),
    [haptics, setHaptics] = useState(true)
  const [widgetNotice, setWidgetNotice] = useState<string | null>(null)
  useEffect(() => {
    void hapticsEnabled().then(setHaptics)
  }, [])
  return (
    <AppScreen>
      <NetworkHero label="YOUR SKILLSROOM" title={user?.display_name || user?.username || 'Player profile'}>
        <Text style={s.heroCopy}>
          Your account stays yours. Your verified wallet is a linked identity and reward destination.
        </Text>
      </NetworkHero>
      <WalletIdentityCard />
      <PlayerProfileCard key={user?.id} />
      <SurfaceCard>
        <Text style={s.title}>Phone preferences</Text>
        <View style={s.row}>
          <Text style={s.copy}>In-app offer and confirmation haptics</Text>
          <Switch
            accessibilityLabel="Offer haptics"
            value={haptics}
            onValueChange={(v) => {
              setHaptics(v)
              void setHapticsEnabled(v)
            }}
          />
        </View>
        <Text style={s.copy}>Every alert also has a visual equivalent.</Text>
        <AppButton variant="secondary" onPress={() => router.push('/(app)/push-settings')}>
          Notification delivery & permissions
        </AppButton>
        <AppButton variant="secondary" onPress={() => router.push('/(app)/scan')}>
          Scan a rescue QR
        </AppButton>
      </SurfaceCard>
      <SurfaceCard>
        <Text style={s.title}>Surge on your home screen</Text>
        <Text style={s.copy}>
          A timestamped snapshot of Ready Now, shortages and rewards. Open the app to refresh; Android does not promise
          a live feed.
        </Text>
        <AppButton
          variant="secondary"
          onPress={() =>
            void pinSurgeWidget()
              .then((ok) =>
                setWidgetNotice(
                  ok
                    ? 'Confirm Add on your launcher to place the widget.'
                    : 'Your launcher does not support pinning. Add Skillsroom Surge from its Widgets menu.',
                ),
              )
              .catch((e) => setWidgetNotice((e as Error).message))
          }
        >
          Add the Surge widget
        </AppButton>
        {widgetNotice && <FormNotice tone="info" message={widgetNotice} />}
      </SurfaceCard>
      {['admin', 'owner'].includes(user?.role ?? '') && (
        <AppButton variant="dark" onPress={() => router.push('/(app)/operator')}>
          Operator console
        </AppButton>
      )}
      <SurfaceCard>
        <Text style={s.strong}>Skillsroom account</Text>
        <Text selectable style={s.code}>
          {user?.id}
        </Text>
        <Text style={s.copy}>This account ID is never replaced by a wallet address.</Text>
      </SurfaceCard>
      <AppButton variant="danger" onPress={() => void useAuthStore.getState().signOut()}>
        Sign out
      </AppButton>
    </AppScreen>
  )
}
export function OperatorScreen() {
  const q = useLiveNetwork('operator', loadNetworkOperator),
    data = q.data
  return (
    <AppScreen>
      <AppButton variant="secondary" onPress={() => router.back()}>
        Back to Profile
      </AppButton>
      <NetworkHero label="OPERATOR CONSOLE" title="Keep the rescue network healthy.">
        <Text style={s.heroCopy}>Budgets, coverage and outcomes. Payment truth stays onchain.</Text>
      </NetworkHero>
      {q.isError && (
        <FormNotice tone="error" message={plainApiError(q.error, 'Operator access or network data is unavailable.')} />
      )}
      <AppButton variant="secondary" loading={q.isFetching} onPress={() => void q.refetch()}>
        Refresh operator data
      </AppButton>
      {data && (
        <>
          <OperatorCreateCampaign onChanged={() => q.refetch()} />
          <SurfaceCard>
            <Text style={s.title}>Network health</Text>
            <Text style={s.copy}>Worker: {data.worker_health.state}</Text>
            <Text style={s.copy}>
              Market: {data.market?.fresh ? 'fresh' : 'stale or unavailable'} · payer:{' '}
              {data.payer?.fresh ? 'fresh' : 'stale or unavailable'}
            </Text>
            <Text style={s.copy}>
              Admission:{' '}
              {data.coverage.reason ||
                (data.coverage.admission_allowed ? 'coverage checked' : 'check current coverage')}
            </Text>
          </SurfaceCard>
          {data.campaigns.map((c) => (
            <SurfaceCard key={c.id}>
              <Text style={s.title}>{c.name}</Text>
              <Text style={s.strong}>{c.status}</Text>
              {[
                ['Available', c.available_microusd],
                ['Offered', c.offered_microusd],
                ['Accepted', c.contingent_microusd],
                ['Qualified, not quoted', c.qualified_unquoted_microusd],
                ['Quoted reference', c.quoted_reference_microusd],
                ['Payout pending reference', c.pending_reference_microusd],
                ['Paid', c.paid_microusd],
              ].map(([name, value]) => (
                <Text key={name} style={s.copy}>
                  {name}: ${(Number(value ?? 0) / 1000000).toFixed(2)} reference
                </Text>
              ))}
              <Text style={s.copy}>
                Runway:{' '}
                {c.runway_days_at_last_24h_spend
                  ? `${Number(c.runway_days_at_last_24h_spend).toFixed(1)} days at the last 24h spend`
                  : 'Not enough paid history'}
              </Text>
              <CampaignActions campaign={c} onChanged={() => q.refetch()} />
            </SurfaceCard>
          ))}
          <SurfaceCard>
            <Text style={s.title}>Work queues</Text>
            <Text style={s.copy}>
              {data.shortages.filter((x) => x.status === 'open').length} open shortages · {data.disputes.length}{' '}
              disputes · {data.holds.length} active holds ·{' '}
              {data.event_vacancies.filter((x) => x.status === 'open').length} event vacancies ·{' '}
              {data.reconciliation.length} pending settlements
            </Text>
            {data.shortages.slice(0, 8).map((x) => (
              <Pressable
                accessibilityRole="button"
                style={s.chip}
                key={x.id}
                onPress={() => router.push({ pathname: '/(app)/receipt', params: { id: x.id } })}
              >
                <Text style={s.strong}>
                  {x.kind} · {x.status}
                </Text>
                <Text style={s.code}>{x.id}</Text>
              </Pressable>
            ))}
          </SurfaceCard>
          <SurfaceCard>
            <Text style={s.title}>Rescue outcomes</Text>
            <Text style={s.copy}>Rates include their measured counts. No observations means no rate.</Text>
            {Object.entries(data.metrics).map(([key, metric]) => {
              const ratio =
                metric && typeof metric === 'object'
                  ? (metric as { numerator?: number; denominator?: number; value?: number | null })
                  : null
              return (
                <Text key={key} style={s.copy}>
                  {key.replaceAll('_', ' ')}:{' '}
                  {ratio
                    ? `${ratio.numerator ?? 0} / ${ratio.denominator ?? 0} · ${ratio.value == null ? 'not yet measured' : ratio.value.toFixed(3)}`
                    : String(metric ?? 'not yet measured')}
                </Text>
              )
            })}
          </SurfaceCard>
          <OperatorRecoveryControls data={data} onChanged={() => q.refetch()} />
          <MarketCard />
        </>
      )}
    </AppScreen>
  )
}
