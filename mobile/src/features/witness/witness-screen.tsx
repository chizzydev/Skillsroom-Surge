import { address, getPublicKeyFromAddress, signatureBytes, verifySignature } from '@solana/kit'
import { transact, useMobileWallet } from '@wallet-ui/react-native-kit'
import { useRef, useState, useSyncExternalStore } from 'react'
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { createHash } from 'react-native-quick-crypto'
import { extractWitnessSignature, MESSAGE_ID, WITNESS_MESSAGE, witnessTokens } from './witness-state'
import { witnessStore } from './witness-store'

export function WitnessScreen() {
  const wallet = useMobileWallet()
  const state = useSyncExternalStore(witnessStore.subscribe, witnessStore.getSnapshot)
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const inFlight = useRef(false)

  async function run(label: string, action: () => Promise<void>) {
    if (inFlight.current) return
    inFlight.current = true
    setBusy(label)
    setError(null)
    try { await action() }
    catch (cause) { setError(label + ': ' + (cause instanceof Error ? cause.message : String(cause))) }
    finally { inFlight.current = false; setBusy(null) }
  }

  async function connect() {
    witnessStore.dispatch({ type: 'begin' })
    // Force a new wallet authorization, rather than awarding proof for cached UI state.
    if (wallet.store.$authToken.get()) {
      const token = wallet.store.$authToken.get()!
      await transact(async session => { await session.deauthorize({ auth_token: token }) })
      await wallet.disconnect()
    }
    const selected = await wallet.connect()
    address(selected.address) // Validate the actual 32-byte Solana public key.
    witnessStore.dispatch({ type: 'connected', publicKey: String(selected.address) })
  }

  async function sign() {
    const current = witnessStore.getSnapshot()
    if (!current?.publicKey || current.phase !== 'connected') throw new Error('Connect this witness session first.')
    const publicKey = current.publicKey
    if (String(wallet.store.$selectedAccount.get()?.address) !== publicKey) throw new Error('Wallet account changed; start a new session.')
    const message = new TextEncoder().encode(WITNESS_MESSAGE)
    const signedPayload = await wallet.signMessages(message)
    const signature = extractWitnessSignature(signedPayload, message)
    // Signing can reauthorize. Check the result still belongs to the connected account.
    if (String(wallet.store.$selectedAccount.get()?.address) !== publicKey) throw new Error('Wallet changed account while signing; start a new session.')
    const key = await getPublicKeyFromAddress(address(publicKey))
    if (!(await verifySignature(key, signatureBytes(signature), message))) throw new Error('Ed25519 witness signature verification failed.')
    const signatureDigest = createHash('sha256').update(signature).digest('hex')
    witnessStore.dispatch({ type: 'signed', signatureDigest })
  }

  async function disconnect() {
    const current = witnessStore.getSnapshot()
    if (current?.phase !== 'signed') throw new Error('Connect and sign before disconnecting.')
    if (String(wallet.store.$selectedAccount.get()?.address) !== current.publicKey) throw new Error('Wallet account changed; start a new session.')
    const token = wallet.store.$authToken.get()
    if (!token) throw new Error('No wallet authorization remains to deauthorize; start a new session.')
    // The hook disconnect alone only clears local state in this E0 adapter version.
    await transact(async session => { await session.deauthorize({ auth_token: token }) })
    await wallet.disconnect()
    if (wallet.store.$authToken.get() || wallet.store.$selectedAccount.get()) throw new Error('Wallet authorization was not cleared.')
    witnessStore.dispatch({ type: 'disconnected' })
  }

  const failure = error ?? witnessStore.getError()
  return (
    <SafeAreaView style={styles.page}>
      <ScrollView contentContainerStyle={styles.content}>
        <Text accessibilityRole="header" style={styles.title}>Skillsroom Surge</Text>
        <Text style={styles.copy}>E5B-R1A · Physical wallet witness</Text>
        <View style={styles.proofs}>
          {state ? witnessTokens(state).map(token => (
            <Text key={token} accessible accessibilityLabel={token} style={styles.token}>{token}</Text>
          )) : <Text style={styles.failure}>Witness initialization failed. No proof is available.</Text>}
        </View>
        <Text selectable style={styles.copy}>Public key: {state?.publicKeyPreview ?? 'not connected'}</Text>
        <Text selectable style={styles.copy}>Message ID: {MESSAGE_ID}</Text>
        <Text selectable style={styles.copy}>Signature SHA-256: {state?.signatureDigest ?? 'not signed'}</Text>
        <Text style={styles.copy}>Session: {state?.metadata.sessionCount ?? 0} · Launch: {state?.metadata.launchCount ?? 0} · Relaunch: {state?.metadata.relaunchCount ?? 0}</Text>
        <Action label="1. Connect / select wallet" disabled={!state || Boolean(busy)} onPress={() => void run('Connect', connect)} />
        <Action label="2. Sign E5B witness message" disabled={state?.phase !== 'connected' || Boolean(busy)} onPress={() => void run('Sign', sign)} />
        <Action label="3. Disconnect / deauthorize" disabled={state?.phase !== 'signed' || Boolean(busy)} onPress={() => void run('Disconnect', disconnect)} />
        <Text style={styles.copy}>After all three proofs pass, force-stop the app and cold-launch it, then open this deep link again. Backgrounding, returning from the wallet, and reloading JavaScript do not count.</Text>
        <Text selectable style={styles.message}>{WITNESS_MESSAGE}</Text>
        {busy ? <Text accessibilityLiveRegion="polite" style={styles.copy}>{busy} in progress…</Text> : null}
        {failure ? <Text accessible accessibilityLiveRegion="assertive" style={styles.failure}>E5B FAILURE: {failure}</Text> : null}
        <Action label="Clear witness metadata" disabled={Boolean(busy)} onPress={() => void run('Clear metadata', async () => { witnessStore.clear() })} />
      </ScrollView>
    </SafeAreaView>
  )
}

function Action({ label, disabled, onPress }: { label: string; disabled: boolean; onPress: () => void }) {
  return <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled }} disabled={disabled} onPress={onPress} style={[styles.button, disabled && styles.disabled]}>
    <Text style={styles.buttonText}>{label}</Text>
  </Pressable>
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: '#07090d' },
  content: { padding: 20, paddingBottom: 40, gap: 14 },
  title: { color: '#f8fafc', fontSize: 28, fontWeight: '900' },
  copy: { color: '#cbd5e1', fontSize: 14, lineHeight: 20 },
  proofs: { padding: 16, borderRadius: 12, backgroundColor: '#111620', gap: 8 },
  token: { color: '#dcff63', fontSize: 16, fontWeight: '800' },
  message: { color: '#94a3b8', fontSize: 12, lineHeight: 18 },
  failure: { color: '#fca5a5', fontSize: 14, lineHeight: 20 },
  button: { backgroundColor: '#dcff63', padding: 15, borderRadius: 12 },
  disabled: { opacity: 0.4 },
  buttonText: { color: '#111827', fontSize: 15, fontWeight: '800', textAlign: 'center' },
})
