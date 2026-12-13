import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { transact, useMobileWallet } from '@wallet-ui/react-native-kit'
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router'
import { ArrowLeft, Banknote, Clock3, Radio, RefreshCw, ShieldCheck, Swords, Zap } from 'lucide-react-native'
import { useCallback, useEffect, useMemo, useRef, useState, type ComponentRef } from 'react'
import { AppState, Linking, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native'
import { plainApiError } from '../../../api/errors'
import { createMatchChallenge, getGames, listMatchChallenges } from '../../../api/rooms'
import {
  acceptSurgeOffer,
  cancelReadyNow,
  dispatchChallengeSurge,
  getSurgeMe,
  payoutSurgeRewardEntitlement,
  quoteSurgeRewardEntitlement,
  rejectSurgeOffer,
  setReadyNow,
  viewSurgeOffer,
} from '../../../api/surge'
import { AppScreen } from '../../../components/screen/AppScreen'
import { AppButton } from '../../../components/ui/AppButton'
import { Badge } from '../../../components/ui/Badge'
import { FeedbackState } from '../../../components/ui/FeedbackState'
import { FormNotice } from '../../../components/ui/FormNotice'
import { SurfaceCard } from '../../../components/ui/SurfaceCard'
import { colors, radius, spacing } from '../../../constants/theme'
import { useAuthStore } from '../../../store/auth-store'
import { payoutRecipient } from '../payout-recipient'
import { surgeRulesets } from '../catalog'
import type { MatchRoom } from '../../../types/api'
import { useAppCluster } from '../../cluster/data-access/cluster-provider'
import { runWalletOperation } from '../wallet-operation'
import { verifySelectedWallet, disconnectVerifiedWallet } from '../verified-wallet'
import { MarketCard } from '../../network/network-ui'
import { rescueHaptic } from '../../network/urgency'
import { remaining, useClock } from '../../network/use-live-network'
import { loadNetworkStatus } from '../../../api/network'
import { settlementMessage } from '../settlement-copy'

type Skill = 'beginner' | 'casual' | 'competitive' | 'expert' | 'any'
type Notice = { tone: 'error' | 'success' | 'info'; message: string } | null
const platforms = ['Mobile', 'Cross-play', 'PlayStation', 'Xbox', 'PC']
const regions = ['Nigeria', 'West Africa', 'Africa', 'Europe', 'North America', 'Any region']
const skills: { value: Skill; label: string }[] = [
  { value: 'competitive', label: 'Competitive' },
  { value: 'casual', label: 'Casual' },
  { value: 'beginner', label: 'Beginner' },
  { value: 'expert', label: 'Expert' },
  { value: 'any', label: 'Any skill' },
]
function timeLabel(value?: string | null) {
  if (!value) return '—'
  const d = new Date(value)
  return Number.isFinite(d.getTime()) ? d.toLocaleTimeString('en-NG', { hour: '2-digit', minute: '2-digit' }) : '—'
}
function playerName(offer: { creator_display_name?: string | null; creator_username?: string | null }) {
  return offer.creator_display_name || offer.creator_username || 'A Skillsroom player'
}
function qualificationTone(status: string): 'green' | 'red' | 'amber' {
  return status === 'qualified' ? 'green' : status === 'blocked' || status === 'revoked' ? 'red' : 'amber'
}
function qualificationLabel(status: string) {
  return status === 'qualified'
    ? 'QUALIFIED'
    : status === 'blocked'
      ? 'REWARD BLOCKED'
      : status === 'revoked'
        ? 'NOT QUALIFIED'
        : 'WAITING FOR RESULT'
}
function qualificationCopy(status: string, source: string) {
  if (status === 'qualified')
    return source === 'opponent_agreement'
      ? 'Opponent agreement cleared the activity. Paid offers can now create one reward entitlement.'
      : 'Adjudication cleared the activity. Paid offers can now create one reward entitlement.'
  if (status === 'blocked')
    return 'A dispute or eligibility check needs review. No new reward can be released until the activity is cleared.'
  if (status === 'revoked') return 'The activity did not clear the result process. No Surge reward can be released.'
  return 'A result claim with evidence exists. Surge is waiting for agreement or adjudication.'
}
function rewardUsd(value?: string | number | null) {
  const n = Number(value)
  return Number.isFinite(n) && n > 0 ? `${n.toFixed(2)}` : null
}
function incentiveLabel(tier: string, value?: string | number | null) {
  const reward = rewardUsd(value)
  if (!reward) return 'NO INCENTIVE NEEDED'
  if (tier === 'match_boost') return `MATCH BOOST +$${reward}`
  if (tier === 'final_call') return `FINAL CALL +$${reward}`
  return `SURGE +$${reward}`
}
function quoteSol(lamports?: string | null) {
  const n = Number(lamports)
  return Number.isFinite(n) && n > 0 ? (n / 1_000_000_000).toFixed(9) : null
}
function nextDispatchCopy(count: number) {
  return count > 0 ? 'Funded campaigns manage further rescue attempts' : 'First search: no incentive'
}

export function SurgeScreen() {
  const params = useLocalSearchParams<{
    offer?: string
    walletInterrupted?: string
    game?: string
    platform?: string
    region?: string
    skill?: string
  }>()
  const scrollRef = useRef<ComponentRef<typeof ScrollView> | null>(null)
  const [showAvailabilityOptions, setShowAvailabilityOptions] = useState(false)
  const qc = useQueryClient()
  const wallet = useMobileWallet()
  const { setCluster } = useAppCluster()
  const userId = useAuthStore((state) => state.user?.id)
  const [focused, setFocused] = useState(false)
  const [appActive, setAppActive] = useState(AppState.currentState === 'active')
  useFocusEffect(
    useCallback(() => {
      setFocused(true)
      if (params.offer) scrollRef.current?.scrollTo({ y: 0, animated: false })
      return () => setFocused(false)
    }, [params.offer]),
  )
  useEffect(() => {
    const listener = AppState.addEventListener('change', (state) => setAppActive(state === 'active'))
    return () => listener.remove()
  }, [])
  const enabled = focused && appActive && Boolean(userId)
  const connectedAddress = wallet.account ? String(wallet.account.address) : null
  const [walletBusy, setWalletBusy] = useState(false)
  const [matchedRoom, setMatchedRoom] = useState<MatchRoom | null>(null)
  const [notice, setNotice] = useState<Notice>(null)
  const context = [params.game, params.platform, params.region, params.skill].join('|')
  const [selection, setSelection] = useState<{
    context: string
    game: string
    platform: string
    region: string
    skill: Skill
  } | null>(null)
  const selected =
    selection?.context === context
      ? selection
      : {
          context,
          game: params.game ?? '',
          platform: platforms.includes(params.platform ?? '') ? params.platform! : 'Mobile',
          region: regions.includes(params.region ?? '') ? params.region! : 'Nigeria',
          skill: skills.some((s) => s.value === params.skill) ? (params.skill as Skill) : ('competitive' as Skill),
        }
  const selectedGameSlug = selected.game,
    platform = selected.platform,
    region = selected.region,
    skillLevel = selected.skill
  const setGameSlug = (game: string) => setSelection({ ...selected, game })
  const setPlatform = (platform: string) => setSelection({ ...selected, platform })
  const setRegion = (region: string) => setSelection({ ...selected, region })
  const setSkillLevel = (skill: Skill) => setSelection({ ...selected, skill })
  const [durationMinutes, setDurationMinutes] = useState(30)
  const [selectedRulesetSlug, setRulesetSlug] = useState('')
  const now = useClock()

  const surgeQuery = useQuery({
    queryKey: ['surge', userId],
    queryFn: getSurgeMe,
    enabled,
    refetchInterval: enabled ? 4000 : false,
  })
  const gamesQuery = useQuery({ queryKey: ['games'], queryFn: getGames, enabled })
  const networkStatus = useQuery({
    queryKey: ['network', 'status', userId, ''],
    queryFn: loadNetworkStatus,
    enabled,
    refetchInterval: 15000,
  })
  const challengesQuery = useQuery({
    queryKey: ['challenges', 'mine', 'surge', userId],
    queryFn: () => listMatchChallenges({ scope: 'mine', limit: 20 }),
    enabled,
    refetchInterval: enabled ? 6000 : false,
  })
  const gameSlug = gamesQuery.data?.games.some((g) => g.slug === selectedGameSlug)
    ? selectedGameSlug
    : gamesQuery.data?.games[0]?.slug || ''
  const rulesets = useMemo(() => surgeRulesets(gamesQuery.data, gameSlug), [gamesQuery.data, gameSlug])
  const rulesetSlug = rulesets.some((rule) => rule.slug === selectedRulesetSlug)
    ? selectedRulesetSlug
    : (rulesets[0]?.slug ?? '')
  useEffect(() => {
    if (!params.offer || !enabled) return
    void viewSurgeOffer(params.offer)
      .then(() => qc.invalidateQueries({ queryKey: ['surge'] }))
      .catch((error) =>
        setNotice({
          tone: 'error',
          message: plainApiError(
            error,
            'This exact offer is expired or unavailable. Open Radar for current opportunities.',
          ),
        }),
      )
  }, [params.offer, qc, enabled])

  async function connectWallet() {
    if (walletBusy || !userId) return
    setWalletBusy(true)
    try {
      await runWalletOperation(userId, 'connect', async () => {
        await wallet.connect()
        const address = wallet.store.$selectedAccount.get()?.address?.toString()
        if (!address) throw new Error('Choose a wallet account before verifying.')
        await verifySelectedWallet({
          userId,
          address,
          chain: wallet.chain ?? 'solana:devnet',
          sign: async (message) => {
            const signed = await wallet.signMessages(message)
            if (wallet.store.$selectedAccount.get()?.address?.toString() !== address)
              throw new Error('Wallet account changed while signing. Reconnect the selected account.')
            return signed
          },
          force: true,
        })
      })
      setNotice({
        tone: 'success',
        message: 'Wallet signature verified for this Skillsroom session. Rewards use this account.',
      })
    } catch (error) {
      setNotice({ tone: 'error', message: plainApiError(error, 'Could not connect your wallet.') })
    } finally {
      setWalletBusy(false)
    }
  }
  async function disconnectWallet() {
    if (walletBusy || !userId) return
    setWalletBusy(true)
    try {
      await runWalletOperation(userId, 'disconnect', async () => {
        await disconnectVerifiedWallet()
        const token = wallet.store.$authToken.get()
        if (token)
          await transact(async (session) => {
            await session.deauthorize({ auth_token: token })
          })
        await wallet.disconnect()
      })
      setNotice({ tone: 'info', message: 'Wallet disconnected. You can connect another wallet.' })
    } catch (error) {
      setNotice({ tone: 'error', message: plainApiError(error, 'Could not disconnect your wallet.') })
    } finally {
      setWalletBusy(false)
    }
  }
  const createChallengeMutation = useMutation({
    mutationFn: () =>
      createMatchChallenge({
        game_slug: gameSlug,
        ruleset_slug: rulesetSlug,
        entry_amount_minor: 0,
        commission_bps: 0,
        visibility: 'public',
        platform,
        region,
        skill_level: skillLevel,
        title: 'Surge free match',
      }),
    onSuccess: async () => {
      setNotice({
        tone: 'success',
        message: 'Free challenge created. Choose Find opponent now to target compatible players.',
      })
      await Promise.all([
        qc.invalidateQueries({ queryKey: ['challenges'] }),
        qc.invalidateQueries({ queryKey: ['home'] }),
      ])
    },
    onError: (error) =>
      setNotice({ tone: 'error', message: plainApiError(error, 'Could not create a free challenge.') }),
  })

  const readyMutation = useMutation({
    mutationFn: () =>
      setReadyNow({
        game_slug: gameSlug,
        platform,
        region,
        skill_level: skillLevel,
        duration_minutes: durationMinutes,
      }),
    onSuccess: async (result) => {
      setNotice({ tone: 'success', message: `Ready Now is active until ${timeLabel(result.ready_window.expires_at)}.` })
      await qc.invalidateQueries({ queryKey: ['surge'] })
      scrollRef.current?.scrollTo({ y: 0, animated: false })
    },
    onError: (error) => {
      setNotice({ tone: 'error', message: plainApiError(error, 'Could not start Ready Now.') })
      scrollRef.current?.scrollTo({ y: 0, animated: false })
    },
  })
  const cancelMutation = useMutation({
    mutationFn: cancelReadyNow,
    onSuccess: async () => {
      setNotice({ tone: 'info', message: 'Ready Now is off.' })
      await qc.invalidateQueries({ queryKey: ['surge'] })
    },
    onError: (error) => setNotice({ tone: 'error', message: plainApiError(error, 'Could not stop Ready Now.') }),
  })
  const dispatchMutation = useMutation({
    mutationFn: dispatchChallengeSurge,
    onSuccess: async (result) => {
      setNotice({
        tone: result.candidate_count > 0 ? 'success' : 'info',
        message:
          result.candidate_count > 0
            ? result.incentive_reference_usd
              ? `Escalated to ${rewardUsd(result.incentive_reference_usd)} for ${result.candidate_count} compatible Ready Now player${result.candidate_count === 1 ? '' : 's'}. Reward stays locked until qualified play.`
              : `Targeted ${result.candidate_count} compatible Ready Now player${result.candidate_count === 1 ? '' : 's'} without spending an incentive.`
            : 'No compatible Ready Now player is available yet. The demand remains open and the incentive ladder does not advance.',
      })
      await Promise.all([
        qc.invalidateQueries({ queryKey: ['surge'] }),
        qc.invalidateQueries({ queryKey: ['challenges'] }),
      ])
    },
    onError: (error) =>
      setNotice({ tone: 'error', message: plainApiError(error, 'Could not dispatch this challenge.') }),
  })
  const rejectMutation = useMutation({
    mutationFn: rejectSurgeOffer,
    onSuccess: async () => {
      setNotice({ tone: 'info', message: 'Offer declined.' })
      await qc.invalidateQueries({ queryKey: ['surge'] })
    },
    onError: (error) => setNotice({ tone: 'error', message: plainApiError(error, 'Could not decline this offer.') }),
  })
  const quoteMutation = useMutation({
    mutationFn: quoteSurgeRewardEntitlement,
    onSuccess: async (result) => {
      setNotice({
        tone: 'success',
        message: result.reused
          ? 'CoinGecko quote was already locked. Reusing the same price snapshot.'
          : 'CoinGecko SOL/USD quote locked. This reward will not be repriced.',
      })
      await qc.invalidateQueries({ queryKey: ['surge'] })
    },
    onError: (error) =>
      setNotice({ tone: 'error', message: plainApiError(error, 'Could not lock the CoinGecko quote.') }),
  })
  const payoutMutation = useMutation({
    mutationFn: async (entitlementId: string) => {
      const entitlement = surgeQuery.data?.reward_entitlements.find((item) => item.id === entitlementId)
      if (!entitlement) throw new Error('Refresh Surge before requesting this reward.')
      const walletAddress = payoutRecipient({
        selectedAddress: wallet.store.$selectedAccount.get()?.address?.toString() ?? null,
        chain: wallet.chain ?? null,
        status: entitlement.status,
        boundAddress: entitlement.wallet_address,
      })
      if (entitlement.status === 'quoted' && userId) {
        await runWalletOperation(userId, 'connect', () =>
          verifySelectedWallet({
            userId,
            address: walletAddress,
            chain: wallet.chain ?? 'solana:devnet',
            sign: wallet.signMessages,
          }),
        )
      }
      if (wallet.store.$selectedAccount.get()?.address?.toString() !== walletAddress)
        throw new Error('Wallet account changed. Verify the selected account before paying.')
      return payoutSurgeRewardEntitlement(entitlementId, walletAddress)
    },
    onSuccess: async (result) => {
      setNotice({
        tone: 'success',
        message:
          result.entitlement.status === 'paid'
            ? 'Exact locked SOL reward confirmed on Solana devnet.'
            : 'Solana payout reserved and is being reconciled.',
      })
      await qc.invalidateQueries({ queryKey: ['surge'] })
    },
    onError: (error) =>
      setNotice({ tone: 'error', message: plainApiError(error, 'Could not pay the locked Solana reward.') }),
  })
  const acceptMutation = useMutation({
    mutationFn: acceptSurgeOffer,
    onSuccess: async (result) => {
      void rescueHaptic('accepted')
      setNotice({
        tone: 'success',
        message: result.offer.incentive_reference_usd
          ? `Opponent found. $${rewardUsd(result.offer.incentive_reference_usd)} reference reward is reserved until participation qualifies.`
          : 'Opponent found. The zero-entry match is formed and ready for both players.',
      })
      await Promise.all([
        qc.invalidateQueries({ queryKey: ['surge'] }),
        qc.invalidateQueries({ queryKey: ['home'] }),
        qc.invalidateQueries({ queryKey: ['rooms'] }),
        qc.invalidateQueries({ queryKey: ['challenges'] }),
      ])
      setMatchedRoom(result.room)
      scrollRef.current?.scrollTo({ y: 0, animated: false })
    },
    onError: (error) => setNotice({ tone: 'error', message: plainApiError(error, 'Could not accept this offer.') }),
  })

  const currentReady = surgeQuery.data?.ready_window ?? null
  const offers = [...(surgeQuery.data?.offers ?? [])].sort(
    (a, b) => Number(b.id === params.offer) - Number(a.id === params.offer),
  )
  const demands = surgeQuery.data?.demands ?? []
  const qualifications = surgeQuery.data?.qualifications ?? []
  const rewardEntitlements = surgeQuery.data?.reward_entitlements ?? []
  const freeChallenges = useMemo(
    () => (challengesQuery.data ?? []).filter((c) => c.status === 'open' && (c.entry_amount_minor ?? 0) === 0),
    [challengesQuery.data],
  )

  return (
    <AppScreen scrollRef={scrollRef}>
      <SurfaceCard dark style={styles.hero}>
        <View style={styles.heroTop}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Back to Home"
            style={styles.iconButton}
            onPress={() => router.replace('/(app)/(tabs)/home')}
          >
            <ArrowLeft color={colors.white} size={20} strokeWidth={2.7} />
          </Pressable>
          <Badge tone="cyan">Surge</Badge>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Refresh Surge"
            style={styles.iconButton}
            onPress={() => {
              void surgeQuery.refetch()
              void challengesQuery.refetch()
              void gamesQuery.refetch()
            }}
          >
            <RefreshCw color={colors.white} size={19} strokeWidth={2.5} />
          </Pressable>
        </View>
        <Text style={styles.heroTitle}>Make the match.</Text>
        <Text style={styles.heroCopy}>
          Find compatible games. Rewards unlock after result proof and agreement or review.
        </Text>
      </SurfaceCard>

      {notice ? <FormNotice tone={notice.tone} message={notice.message} /> : null}
      {params.walletInterrupted === '1' && !notice ? (
        <FormNotice
          tone="info"
          message="The previous wallet handoff was interrupted. Your Skillsroom session is restored. Check the selected account and reconnect if needed."
        />
      ) : null}
      {matchedRoom &&
      !(surgeQuery.data?.assignments ?? []).some(
        (r) => r.id === matchedRoom.id && ['completed', 'cancelled', 'expired', 'settled', 'closed'].includes(r.status),
      ) ? (
        <SurfaceCard>
          <Text style={styles.title}>Opponent found</Text>
          <Text selectable style={styles.offerTitle}>
            Room {matchedRoom.room_code ?? matchedRoom.id}
          </Text>
          <Text style={styles.copy}>
            Your zero-entry match is formed. Acceptance does not qualify a reward; result proof and resolution are still
            required.
          </Text>
        </SurfaceCard>
      ) : null}
      {(surgeQuery.data?.assignments ?? [])
        .filter((room) => !['completed', 'cancelled', 'expired', 'settled', 'closed'].includes(room.status))
        .map((room) => (
          <SurfaceCard key={room.id}>
            <Text style={styles.title}>{room.title || 'Your Surge match'}</Text>
            <Text style={styles.copy}>
              Room {room.room_code} · {room.status}
            </Text>
            <AppButton
              variant="secondary"
              onPress={() => router.push({ pathname: '/(app)/match-results', params: { room: room.id } })}
            >
              Result &amp; evidence
            </AppButton>
          </SurfaceCard>
        ))}
      {demands
        .filter((demand) => demand.status === 'matched')
        .map((demand) => (
          <SurfaceCard key={demand.id}>
            <Text style={styles.title}>Opponent found</Text>
            <Text selectable style={styles.offerTitle}>
              Room {demand.room_code}
            </Text>
            <Text style={styles.copy}>
              Your challenge has an opponent. Result proof and resolution are still required before any reward can
              qualify.
            </Text>
          </SurfaceCard>
        ))}

      {(offers.length > 0 || surgeQuery.isLoading || surgeQuery.isError) && (
        <SurfaceCard>
          <View style={styles.sectionTitleRow}>
            <Zap color={colors.amber} size={22} />
            <View style={styles.flex}>
              <Text style={styles.title}>Incoming matches</Text>
              <Text style={styles.copy}>Offers match your availability. A reward still needs a valid result.</Text>
            </View>
          </View>
          {surgeQuery.isLoading ? <Text style={styles.copy}>Checking live demand...</Text> : null}
          {surgeQuery.isError ? (
            <FeedbackState
              tone="error"
              title="Could not load Surge"
              body="Check the API connection and retry."
              actionLabel="Retry"
              onAction={() => void surgeQuery.refetch()}
            />
          ) : null}
          {surgeQuery.isSuccess && offers.length === 0 ? (
            <Text style={styles.empty}>No compatible demand is targeting you right now.</Text>
          ) : null}
          {offers.map((o) => (
            <View key={o.id} style={styles.offerCard}>
              <View style={styles.readyTop}>
                <Badge tone={Number(o.incentive_reference_usd) > 0 ? 'amber' : 'green'}>
                  {incentiveLabel(o.incentive_tier, o.incentive_reference_usd)}
                </Badge>
                <Text style={styles.readyTime}>{remaining(o.expires_at, now)} left</Text>
              </View>
              <Text style={styles.offerTitle}>{o.title || o.game_name || 'Match available'}</Text>
              {o.rescue_kind === 'event' && <Badge tone="amber">EVENT REPLACEMENT</Badge>}
              <Text style={styles.copy}>
                {playerName(o)} · {o.platform} · {o.region} · {o.skill_level}
              </Text>
              <View style={styles.actions}>
                <AppButton
                  style={styles.flex}
                  loading={acceptMutation.isPending}
                  disabled={surgeQuery.isError || rejectMutation.isPending || new Date(o.expires_at).getTime() <= now}
                  onPress={() => acceptMutation.mutate(o.id)}
                >
                  Accept
                </AppButton>
                <AppButton
                  variant="secondary"
                  style={styles.flex}
                  loading={rejectMutation.isPending}
                  disabled={surgeQuery.isError || acceptMutation.isPending || new Date(o.expires_at).getTime() <= now}
                  onPress={() => rejectMutation.mutate(o.id)}
                >
                  Not now
                </AppButton>
              </View>
              {o.campaign_name && (
                <Text style={styles.copy}>Supported by {o.campaign_name}. First valid acceptance wins.</Text>
              )}
              {o.shortage_id && (
                <AppButton
                  variant="secondary"
                  onPress={() => router.push({ pathname: '/(app)/opportunity', params: { id: o.shortage_id! } })}
                >
                  Why this rescue?
                </AppButton>
              )}
            </View>
          ))}
        </SurfaceCard>
      )}

      <SurfaceCard>
        <View style={styles.sectionTitleRow}>
          <Radio color={colors.cyan} size={22} />
          <View style={styles.flex}>
            <Text style={styles.title}>Ready Now</Text>
            <Text style={styles.copy}>Tell players when you can play. Availability ends automatically.</Text>
          </View>
        </View>
        {gamesQuery.isError ? (
          <FeedbackState
            tone="error"
            title="Could not load games"
            body="Retry before setting availability or creating a challenge."
            actionLabel="Retry"
            onAction={() => void gamesQuery.refetch()}
          />
        ) : null}
        {surgeQuery.isError ? (
          <FeedbackState
            tone="error"
            title="Could not load Surge"
            body="Refresh before changing availability or acting on offers."
            actionLabel="Retry"
            onAction={() => void surgeQuery.refetch()}
          />
        ) : null}
        {currentReady && new Date(currentReady.expires_at).getTime() > now ? (
          <View style={styles.readyActive}>
            <View style={styles.readyTop}>
              <Badge tone="green">READY</Badge>
              <Text style={styles.readyTime}>until {timeLabel(currentReady.expires_at)}</Text>
            </View>
            <Text style={styles.readyTitle}>
              {currentReady.platform} · {currentReady.region}
            </Text>
            <Text style={styles.copy}>{currentReady.skill_level} skill · game window active</Text>
            <AppButton variant="secondary" loading={cancelMutation.isPending} onPress={() => cancelMutation.mutate()}>
              Stop Ready Now
            </AppButton>
          </View>
        ) : (
          <>
            <Text style={styles.offerTitle}>
              {gamesQuery.data?.games.find((g) => g.slug === gameSlug)?.name || 'Choose a game'}
            </Text>
            <Text style={styles.copy}>
              {platform} · {region} · {skillLevel} · {durationMinutes} minutes
            </Text>
            <AppButton variant="secondary" onPress={() => setShowAvailabilityOptions(!showAvailabilityOptions)}>
              {showAvailabilityOptions ? 'Keep these choices' : 'Change availability choices'}
            </AppButton>
            {showAvailabilityOptions && (
              <>
                <Text style={styles.label}>Game</Text>
                <View style={styles.chips}>
                  {(gamesQuery.data?.games ?? []).map((g) => (
                    <Chip
                      key={g.slug}
                      active={gameSlug === g.slug}
                      label={g.name}
                      onPress={() => setGameSlug(g.slug)}
                    />
                  ))}
                </View>
                <Text style={styles.label}>Platform</Text>
                <View style={styles.chips}>
                  {platforms.map((i) => (
                    <Chip key={i} active={platform === i} label={i} onPress={() => setPlatform(i)} />
                  ))}
                </View>
                <Text style={styles.label}>Region</Text>
                <View style={styles.chips}>
                  {regions.map((i) => (
                    <Chip key={i} active={region === i} label={i} onPress={() => setRegion(i)} />
                  ))}
                </View>
                <Text style={styles.label}>Skill</Text>
                <View style={styles.chips}>
                  {skills.map((i) => (
                    <Chip
                      key={i.value}
                      active={skillLevel === i.value}
                      label={i.label}
                      onPress={() => setSkillLevel(i.value)}
                    />
                  ))}
                </View>
                <Text style={styles.label}>Window</Text>
                <View style={styles.chips}>
                  {[15, 30, 60].map((m) => (
                    <Chip
                      key={m}
                      active={durationMinutes === m}
                      label={`${m} min`}
                      onPress={() => setDurationMinutes(m)}
                    />
                  ))}
                </View>
              </>
            )}
            <AppButton
              loading={readyMutation.isPending}
              disabled={!gameSlug || surgeQuery.isPending || surgeQuery.isError || gamesQuery.isError}
              onPress={() => readyMutation.mutate()}
            >
              I can play now
            </AppButton>
          </>
        )}
      </SurfaceCard>

      {surgeQuery.isSuccess && offers.length === 0 && (
        <Text style={styles.empty}>No targeted offers right now. Stay ready for compatible games.</Text>
      )}
      <MarketCard />
      <SurfaceCard>
        <View style={styles.sectionTitleRow}>
          <Swords color={colors.cyan} size={22} />
          <View style={styles.flex}>
            <Text style={styles.title}>Your waiting challenges</Text>
            <Text style={styles.copy}>
              Funded campaigns handle rescue automatically, checking market freshness, coverage and past outcomes before
              choosing an incentive. Manual discovery stays unpaid.
            </Text>
          </View>
        </View>
        {challengesQuery.isSuccess && freeChallenges.length === 0 ? (
          <View style={styles.emptyPanel}>
            <Text style={styles.empty}>Create a free challenge below to target Ready Now players.</Text>
          </View>
        ) : null}
        {challengesQuery.isError ? (
          <FeedbackState
            tone="error"
            title="Could not load challenges"
            body="Retry to check your waiting challenges."
            actionLabel="Retry"
            onAction={() => void challengesQuery.refetch()}
          />
        ) : null}
        <Text style={styles.copy}>
          Zero entry · {gamesQuery.data?.games.find((game) => game.slug === gameSlug)?.name ?? gameSlug} · {platform} ·{' '}
          {region} · {skillLevel}
        </Text>
        <Text style={styles.label}>Ruleset</Text>
        <View style={styles.chips}>
          {rulesets.map((rule) => (
            <Chip
              key={rule.slug}
              active={rulesetSlug === rule.slug}
              label={rule.name}
              onPress={() => setRulesetSlug(rule.slug)}
            />
          ))}
        </View>
        <AppButton
          variant="secondary"
          loading={createChallengeMutation.isPending}
          disabled={
            !gameSlug || !rulesetSlug || gamesQuery.isError || challengesQuery.isError || challengesQuery.isPending
          }
          onPress={() => createChallengeMutation.mutate()}
        >
          Create free challenge
        </AppButton>
        {freeChallenges.map((c) => {
          const d = demands.find((item) => item.match_challenge_id === c.id)
          return (
            <View key={c.id} style={styles.challengeCard}>
              <Text style={styles.offerTitle}>{c.title || c.game_name || 'Open challenge'}</Text>
              <Text style={styles.copy}>
                {c.platform} · {c.region} · {c.skill_level} · {c.room_code ?? 'room'}
              </Text>
              {d ? (
                <Text style={styles.demandMeta}>
                  {d.status === 'matched'
                    ? 'Opponent found'
                    : `${d.live_offer_count} live · ${nextDispatchCopy(d.dispatch_count)}`}
                </Text>
              ) : null}
              <AppButton
                loading={dispatchMutation.isPending}
                disabled={
                  surgeQuery.isError ||
                  Boolean(d?.shortage_id) ||
                  (d?.dispatch_count ?? 0) > 0 ||
                  d?.status === 'matched' ||
                  (d?.live_offer_count ?? 0) > 0
                }
                onPress={() => dispatchMutation.mutate(c.id)}
              >
                {d?.status === 'matched'
                  ? 'Matched'
                  : d?.shortage_id
                    ? 'Campaign is managing this rescue'
                    : (d?.dispatch_count ?? 0) > 0
                      ? 'Unpaid discovery completed'
                      : 'Find opponent now'}
              </AppButton>
            </View>
          )
        })}
      </SurfaceCard>

      <SurfaceCard>
        <View style={styles.sectionTitleRow}>
          <ShieldCheck color={colors.greenDark} size={22} />
          <View style={styles.flex}>
            <Text style={styles.title}>Participation qualification</Text>
            <Text style={styles.copy}>
              Accepting an offer is never enough. Result proof must clear agreement or adjudication before Surge can
              unlock a reward.
            </Text>
          </View>
        </View>
        {qualifications.length === 0 ? (
          <Text style={styles.empty}>No accepted Surge match has entered result qualification yet.</Text>
        ) : null}
        {qualifications.map((q) => (
          <View key={q.id} style={styles.offerCard}>
            <View style={styles.readyTop}>
              <Badge tone={qualificationTone(q.status)}>{qualificationLabel(q.status)}</Badge>
              <Text style={styles.readyTime}>{q.room_code}</Text>
            </View>
            <Text style={styles.offerTitle}>{q.title || q.game_name || 'Surge match'}</Text>
            <Text style={styles.copy}>{qualificationCopy(q.status, q.qualification_source)}</Text>
          </View>
        ))}
      </SurfaceCard>

      <SurfaceCard>
        <View style={styles.sectionTitleRow}>
          <Banknote color={colors.greenDark} size={22} />
          <View style={styles.flex}>
            <Text style={styles.title}>Reward entitlements</Text>
            <Text style={styles.copy}>
              A paid offer creates exactly one entitlement only after participation qualifies. CoinGecko locks the exact
              lamports; Solana payout must send that locked amount without repricing.
            </Text>
          </View>
        </View>
        <Text style={styles.label}>Solana devnet wallet</Text>
        <Text style={styles.copy}>
          Approve the connection, then the Skillsroom wallet-control message when your wallet opens again. Return after
          both approvals. To switch accounts, disconnect, select the account in your wallet, then reconnect.
        </Text>
        <Text selectable style={styles.copy}>
          {connectedAddress ?? 'Connect a wallet to receive a qualified reward.'}
        </Text>
        <AppButton
          variant="secondary"
          loading={walletBusy}
          disabled={payoutMutation.isPending}
          onPress={() => void connectWallet()}
        >
          {connectedAddress ? 'Reconnect wallet' : 'Connect wallet'}
        </AppButton>
        {connectedAddress ? (
          <AppButton
            variant="secondary"
            loading={walletBusy}
            disabled={payoutMutation.isPending}
            onPress={() => void disconnectWallet()}
          >
            Disconnect wallet
          </AppButton>
        ) : null}
        {connectedAddress && wallet.chain !== 'solana:devnet' ? (
          <AppButton
            variant="secondary"
            disabled={walletBusy || payoutMutation.isPending}
            onPress={() => setCluster('solana:devnet')}
          >
            Use Solana devnet
          </AppButton>
        ) : null}
        {rewardEntitlements.length === 0 ? (
          <Text style={styles.empty}>No paid qualified Surge activity has earned a reward yet.</Text>
        ) : null}
        {rewardEntitlements.map((e) => {
          const automatic = surgeQuery.data?.autonomous_settlements?.find(item => item.entitlement_id === e.id)
          const held = Boolean(e.authorization_status && e.authorization_status !== 'eligible')
          let payoutProblem: string | null = null
          try {
            payoutRecipient({
              selectedAddress: connectedAddress,
              chain: wallet.chain ?? null,
              status: e.status,
              boundAddress: e.wallet_address,
            })
          } catch (error) {
            payoutProblem = error instanceof Error ? error.message : 'Connect the reward wallet.'
          }
          const badge =
            e.status === 'pending_quote'
              ? 'PRICE NOT LOCKED'
              : e.status === 'quoted'
                ? 'COINGECKO QUOTED'
                : e.status === 'payout_pending'
                  ? 'SOLANA PENDING'
                  : e.status === 'paid'
                    ? 'SOLANA PAID'
                    : e.status.toUpperCase()
          return (
            <View key={e.id} style={styles.offerCard}>
              <View style={styles.readyTop}>
                <Badge tone={e.status === 'pending_quote' || e.status === 'payout_pending' ? 'amber' : 'green'}>
                  {badge}
                </Badge>
                <Text style={styles.readyTime}>{e.room_code}</Text>
              </View>
              <Text style={styles.offerTitle}>{rewardUsd(e.reference_reward_usd)} reference reward</Text>
              {automatic ? <FormNotice tone={automatic.state === 'held' ? 'warning' : 'info'} message={settlementMessage(automatic.state, automatic.reason)} /> : null}
              {held ? (
                <FormNotice
                  tone="warning"
                  message={`Reward authorization is ${e.authorization_status}. No new payout can be sent; an existing signature can still be reconciled.`}
                />
              ) : null}
              {e.status === 'pending_quote' ? (
                <>
                  <Text style={styles.copy}>
                    {e.title || e.game_name || 'Qualified Surge match'} · earned, but SOL amount is not fixed yet.
                  </Text>
                  {!automatic ? <AppButton
                    loading={quoteMutation.isPending}
                    disabled={held || surgeQuery.isError || payoutMutation.isPending}
                    onPress={() => quoteMutation.mutate(e.id)}
                  >
                    Lock CoinGecko quote
                  </AppButton> : null}
                </>
              ) : e.status === 'cancelled' ? (
                <Text style={styles.copy}>This entitlement was cancelled. No payout is available.</Text>
              ) : (
                <>
                  <Text style={styles.copy}>
                    {quoteSol(e.reward_lamports)} SOL · ${Number(e.quote_price_usd || 0).toFixed(4)}/SOL ·{' '}
                    {e.reward_lamports} lamports
                  </Text>
                  <Text accessibilityRole="link" onPress={() => void Linking.openURL('https://www.coingecko.com/en/coins/solana')} style={styles.demandMeta}>
                    Data provided by CoinGecko ↗ · quote locked {timeLabel(e.quote_timestamp)}
                  </Text>
                  {e.status === 'quoted' && !automatic ? (
                    <>
                      {payoutProblem ? <Text style={styles.copy}>{payoutProblem}</Text> : null}
                      <AppButton
                        loading={payoutMutation.isPending}
                        disabled={
                          held ||
                          Boolean(payoutProblem) ||
                          walletBusy ||
                          surgeQuery.isError ||
                          quoteMutation.isPending ||
                          !networkStatus.data?.payouts_enabled
                        }
                        onPress={() => payoutMutation.mutate(e.id)}
                      >
                        Pay exact locked SOL
                      </AppButton>
                      {!networkStatus.data?.payouts_enabled && (
                        <Text style={styles.copy}>
                          New payouts are paused. Existing paid receipts remain available.
                        </Text>
                      )}
                    </>
                  ) : null}
                  {e.status === 'payout_pending' && !automatic ? (
                    <>
                      <Text style={styles.copy}>
                        Payout is pending. Retry checks the original reserved signature. An uncertain payment is held
                        for reconciliation.
                      </Text>
                      {payoutProblem ? <Text style={styles.copy}>{payoutProblem}</Text> : null}
                      <AppButton
                        loading={payoutMutation.isPending}
                        disabled={Boolean(payoutProblem) || walletBusy || surgeQuery.isError || quoteMutation.isPending}
                        onPress={() => payoutMutation.mutate(e.id)}
                      >
                        Resume same payout
                      </AppButton>
                    </>
                  ) : null}
                  {e.status === 'paid' ? (
                    <>
                      <Text style={styles.demandMeta}>Paid on Solana devnet · {timeLabel(e.paid_at)}</Text>
                      <Text selectable style={styles.signatureText}>
                        {e.transaction_signature}
                      </Text>
                    </>
                  ) : null}
                </>
              )}
            </View>
          )
        })}
      </SurfaceCard>

      <SurfaceCard>
        <View style={styles.sectionTitleRow}>
          <Clock3 color={colors.muted} size={21} />
          <View style={styles.flex}>
            <Text style={styles.title}>Surge law</Text>
            <Text style={styles.copy}>
              Competitive shortage → targeted offer → match formed → result + proof → agreement or adjudication →
              qualified → reward entitlement → CoinGecko pricing → Solana payout.
            </Text>
          </View>
        </View>
      </SurfaceCard>
    </AppScreen>
  )
}
function Chip({ active, label, onPress }: { active: boolean; label: string; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected: active }}
      style={[styles.chip, active && styles.chipActive]}
      onPress={onPress}
    >
      <Text style={[styles.chipText, active && styles.chipTextActive]}>{label}</Text>
    </Pressable>
  )
}
const styles = StyleSheet.create({
  hero: { gap: spacing.md },
  heroTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm },
  iconButton: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.1)',
  },
  heroTitle: { color: colors.white, fontSize: 30, lineHeight: 34, fontWeight: '900' },
  heroCopy: { color: '#D7E2EA', fontSize: 15, lineHeight: 22 },
  sectionTitleRow: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm },
  flex: { flex: 1 },
  title: { color: colors.ink, fontSize: 20, fontWeight: '900' },
  copy: { color: colors.muted, fontSize: 14, lineHeight: 20 },
  label: { color: colors.ink, fontSize: 12, fontWeight: '900', textTransform: 'uppercase', marginTop: spacing.sm },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginVertical: 8 },
  chip: {
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 9,
    backgroundColor: colors.white,
  },
  chipActive: { backgroundColor: colors.ink, borderColor: colors.ink },
  chipText: { color: colors.muted, fontSize: 13, fontWeight: '800' },
  chipTextActive: { color: colors.white },
  readyActive: { gap: spacing.sm, borderRadius: radius.lg, padding: spacing.md, backgroundColor: '#F1FFF7' },
  readyTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm },
  readyTime: { color: colors.muted, fontSize: 12, fontWeight: '800' },
  readyTitle: { color: colors.ink, fontSize: 18, fontWeight: '900' },
  offerCard: {
    gap: spacing.sm,
    borderTopWidth: 1,
    borderTopColor: colors.line,
    paddingTop: spacing.md,
    marginTop: spacing.md,
  },
  offerTitle: { color: colors.ink, fontSize: 17, fontWeight: '900' },
  actions: { flexDirection: 'row', gap: spacing.sm },
  challengeCard: {
    gap: spacing.sm,
    borderTopWidth: 1,
    borderTopColor: colors.line,
    paddingTop: spacing.md,
    marginTop: spacing.md,
  },
  demandMeta: { color: colors.greenDark, fontSize: 13, fontWeight: '900' },
  signatureText: { color: colors.muted, fontSize: 11, lineHeight: 16 },
  empty: { color: colors.muted, fontSize: 14, lineHeight: 20 },
  emptyPanel: { gap: spacing.sm },
})
