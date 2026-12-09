import { useMobileWallet } from '@wallet-ui/react-native-kit'
import { useEffect, useMemo, useState } from 'react'
import {
  ActivityIndicator,
  AppState,
  Linking,
  Pressable,
  SafeAreaView,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native'

type Quote = {
  network: string
  mint: string
  usd: number
  priceUsd: number
  tokenAmount: number
  h24VolumeUsd: number | null
  totalReserveUsd: number | null
  lastTradeTimestamp: number | null
  lastTradeAgeSeconds: number | null
  quoteVersion: string
  quotedAt: string
}

type RewardResult = {
  ok: boolean
  status: string
  rewardLamports: number
  bootstrapLamports: number
  totalTransferLamports: number
  recipientPreBalanceLamports: number
  recipientPostBalanceLamports: number
  recipientAccountExists: boolean
  rentMinimumLamports: number
  quoteVersion: string
  signature: string
  recipient: string
  lamports: number
  sol: number
  referenceUsd: number
  referencePriceUsd: number
  explorerUrl: string
}

const API_BASE =
  process.env.EXPO_PUBLIC_SURGE_API_BASE_URL?.replace(/\/$/, '') ??
  'http://10.0.2.2:8787'

function ActionButton({
  label,
  onPress,
  disabled,
}: {
  label: string
  onPress: () => void
  disabled?: boolean
}) {
  return (
    <Pressable
      accessibilityRole="button"
      disabled={disabled}
      onPress={onPress}
      style={[styles.button, disabled ? styles.buttonDisabled : null]}
    >
      <Text style={styles.buttonText}>{label}</Text>
    </Pressable>
  )
}

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.fact}>
      <Text style={styles.factLabel}>{label}</Text>
      <Text selectable style={styles.factValue}>
        {value}
      </Text>
    </View>
  )
}

export function SurgeE0Screen() {
  const { account, chain, identity, connect, disconnect, signMessages } = useMobileWallet()
  const [quote, setQuote] = useState<Quote | null>(null)
  const [reward, setReward] = useState<RewardResult | null>(null)
  const [signed, setSigned] = useState(false)
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  const address = useMemo(
    () => (account ? String(account.address) : null),
    [account],
  )

  useEffect(() => {
    console.info('[Surge MWA] account', { address, chain })
  }, [address, chain])

  async function connectWallet() {
    const started = Date.now()
    const log = (event: string, detail?: unknown) =>
      console.info('[Surge MWA]', event, { elapsedMs: Date.now() - started, detail })
    setBusy('connect')
    setError(null)
    log('connect.begin', { chain, identity, appState: AppState.currentState })
    const state = AppState.addEventListener('change', (next) => log('appState', next))
    const link = Linking.addEventListener('url', ({ url }) => log('returnLink.scheme', url.split(':')[0]))
    try {
      const result = await connect()
      log('connect.resolved', { address: String(result.address) })
    } catch (cause) {
      // Preserve native error codes, stack and non-enumerable Error fields.
      const details = cause && typeof cause === 'object'
        ? Object.fromEntries(Object.getOwnPropertyNames(cause).map((key) => [key, (cause as Record<string, unknown>)[key]]))
        : cause
      log('connect.rejected', details)
      console.error('[Surge MWA] connect error', cause)
      setError(cause instanceof Error ? cause.message : String(cause))
    } finally {
      log('connect.finished', { appState: AppState.currentState })
      state.remove()
      link.remove()
      setBusy(null)
    }
  }

  async function run(label: string, action: () => Promise<void>) {
    setBusy(label)
    setError(null)
    try {
      await action()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
    } finally {
      setBusy(null)
    }
  }

  const signProof = () =>
    run('sign', async () => {
      const payload = new TextEncoder().encode(
        `Skillsroom Surge E0 proof\nwallet=${address ?? 'unconnected'}\nnetwork=devnet`,
      )
      console.info('[Surge MWA] sign.begin', { address, chain })
      const signature = await signMessages(payload)
      console.info('[Surge MWA] sign.resolved', { address, chain, signatureBytes: signature.length })
      setSigned(true)
    })

  const loadQuote = () =>
    run('quote', async () => {
      const response = await fetch(`${API_BASE}/quote?usd=0.01`)
      const body = await response.json()
      if (!response.ok) {
        throw new Error(body?.error ?? `Quote failed with HTTP ${response.status}`)
      }
      setQuote(body as Quote)
    })

  const claimReward = () =>
    run('reward', async () => {
      if (!address) throw new Error('Connect a wallet first.')
      const response = await fetch(`${API_BASE}/reward`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ recipient: address, usd: 0.01 }),
      })
      const body = await response.json()
      if (!response.ok) {
        throw new Error(body?.error ?? `Reward failed with HTTP ${response.status}`)
      }
      setReward(body as RewardResult)
    })

  return (
    <SafeAreaView style={styles.safe}>
      <ScrollView contentContainerStyle={styles.container}>
        <View style={styles.eyebrow}>
          <Text style={styles.eyebrowText}>SKILLSROOM SURGE · E0</Text>
        </View>

        <Text style={styles.title}>Prove the critical path before we transplant the factory.</Text>
        <Text style={styles.subtitle}>
          Official Solana Mobile template → wallet proof → CoinGecko quote → real devnet reward.
        </Text>

        <View style={styles.card}>
          <Text style={styles.cardTitle}>1 · Mobile wallet</Text>
          <Fact label="Status" value={address ? 'CONNECTED' : 'NOT CONNECTED'} />
          {address ? <Fact label="Address" value={address} /> : null}
          {!address ? (
            <ActionButton label="Connect wallet" onPress={() => void connectWallet()} disabled={Boolean(busy)} />
          ) : (
            <>
              <ActionButton label="Sign E0 proof" onPress={signProof} disabled={Boolean(busy)} />
              <ActionButton label="Disconnect" onPress={() => void disconnect()} disabled={Boolean(busy)} />
            </>
          )}
          {signed ? <Text style={styles.pass}>SIGNED ✓</Text> : null}
        </View>

        <View style={styles.card}>
          <Text style={styles.cardTitle}>2 · CoinGecko market quote</Text>
          <Text style={styles.copy}>
            The backend converts a $0.01 reference incentive into SOL using CoinGecko onchain data.
            No CoinGecko API key is shipped in the APK.
          </Text>
          <ActionButton label="Load $0.01 quote" onPress={loadQuote} disabled={Boolean(busy)} />
          {quote ? (
            <>
              <Fact label="SOL price" value={`$${quote.priceUsd.toFixed(4)}`} />
              <Fact label="Quoted SOL" value={quote.tokenAmount.toFixed(9)} />
              <Fact
                label="Last trade age"
                value={
                  quote.lastTradeAgeSeconds == null
                    ? 'unknown'
                    : `${quote.lastTradeAgeSeconds}s`
                }
              />
              <Fact
                label="Tracked reserve"
                value={
                  quote.totalReserveUsd == null
                    ? 'unavailable'
                    : `$${quote.totalReserveUsd.toLocaleString()}`
                }
              />
              <Fact label="Quote version" value={quote.quoteVersion} />
              <Text style={styles.attribution}>Data by CoinGecko API</Text>
            </>
          ) : null}
        </View>

        <View style={styles.card}>
          <Text style={styles.cardTitle}>3 · Real devnet reward</Text>
          <Text style={styles.copy}>
            The manually funded E0 devnet payer transfers the freshly quoted reward. For a new or
            underfunded wallet, account rent bootstrap is funded separately from the reward.
          </Text>
          <ActionButton
            label="Claim devnet test reward"
            onPress={claimReward}
            disabled={Boolean(busy) || !address}
          />
          {reward ? (
            <>
              <Text style={styles.pass}>REWARD CONFIRMED ✓</Text>
              <Fact label="Economic reward (SOL)" value={(reward.rewardLamports / 1e9).toFixed(9)} />
              <Fact label="Account bootstrap (SOL)" value={(reward.bootstrapLamports / 1e9).toFixed(9)} />
              <Fact label="Total transferred (SOL)" value={(reward.totalTransferLamports / 1e9).toFixed(9)} />
              <Fact label="Pre-balance (lamports)" value={String(reward.recipientPreBalanceLamports)} />
              <Fact label="Post-balance (lamports)" value={String(reward.recipientPostBalanceLamports)} />
              <Fact label="Runtime rent minimum" value={String(reward.rentMinimumLamports)} />
              <Fact label="Account existed before" value={String(reward.recipientAccountExists)} />
              <Fact label="Payout quote version" value={reward.quoteVersion} />
              <Fact label="Payout status" value={reward.status} />
              <Fact label="Signature" value={reward.signature} />
              <Fact label="Explorer" value={reward.explorerUrl} />
            </>
          ) : null}
        </View>

        {busy ? (
          <View style={styles.busy}>
            <ActivityIndicator />
            <Text style={styles.copy}>Running {busy}…</Text>
          </View>
        ) : null}

        {error ? (
          <View style={styles.errorBox}>
            <Text style={styles.errorTitle}>E0 BLOCKED</Text>
            <Text selectable style={styles.errorText}>
              {error}
            </Text>
          </View>
        ) : null}

        <Text style={styles.footer}>
          E0 is a feasibility witness, not the final product. The next gate is the full Skillsroom
          Surge vertical: Ready Now → targeted Match Surge → play qualification → funded reward.
        </Text>
      </ScrollView>
    </SafeAreaView>
  )
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: '#07090d' },
  container: { padding: 20, gap: 16, paddingBottom: 40 },
  eyebrow: {
    alignSelf: 'flex-start',
    borderWidth: 1,
    borderColor: '#344054',
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  eyebrowText: { color: '#a7f3d0', fontSize: 11, fontWeight: '800', letterSpacing: 1.1 },
  title: { color: '#f8fafc', fontSize: 31, lineHeight: 36, fontWeight: '900' },
  subtitle: { color: '#aab4c3', fontSize: 16, lineHeight: 24 },
  card: {
    backgroundColor: '#111620',
    borderRadius: 20,
    padding: 18,
    borderWidth: 1,
    borderColor: '#222b3a',
    gap: 12,
  },
  cardTitle: { color: '#f8fafc', fontSize: 20, fontWeight: '800' },
  copy: { color: '#aab4c3', fontSize: 14, lineHeight: 20 },
  button: {
    backgroundColor: '#dcff63',
    borderRadius: 14,
    paddingVertical: 13,
    paddingHorizontal: 16,
    alignItems: 'center',
  },
  buttonDisabled: { opacity: 0.45 },
  buttonText: { color: '#111827', fontWeight: '900', fontSize: 15 },
  fact: { gap: 3, paddingTop: 4 },
  factLabel: { color: '#7c8799', fontSize: 11, fontWeight: '800', textTransform: 'uppercase' },
  factValue: { color: '#e5e7eb', fontSize: 13, lineHeight: 18 },
  pass: { color: '#86efac', fontSize: 14, fontWeight: '900' },
  attribution: { color: '#9ca3af', fontSize: 11 },
  busy: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 4 },
  errorBox: {
    backgroundColor: '#2a1114',
    borderColor: '#7f1d1d',
    borderWidth: 1,
    borderRadius: 16,
    padding: 14,
    gap: 6,
  },
  errorTitle: { color: '#fca5a5', fontWeight: '900' },
  errorText: { color: '#fecaca', lineHeight: 19 },
  footer: { color: '#788496', fontSize: 12, lineHeight: 18, paddingHorizontal: 4 },
})