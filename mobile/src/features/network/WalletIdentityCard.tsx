import { useEffect, useState } from 'react'
import { Text } from 'react-native'
import { transact, useMobileWallet } from '@wallet-ui/react-native-kit'
import { SeekerConnect } from '@solana-mobile/seeker-connect-react-native'
import { apiRequest } from '../../api/client'
import { plainApiError } from '../../api/errors'
import { SurfaceCard } from '../../components/ui/SurfaceCard'
import { AppButton } from '../../components/ui/AppButton'
import { FormNotice } from '../../components/ui/FormNotice'
import { useAuthStore } from '../../store/auth-store'
import { runWalletOperation } from '../surge/wallet-operation'
import { disconnectVerifiedWallet, verifySelectedWallet } from '../surge/verified-wallet'
import { revokeWalletSession } from '../surge/wallet-revocation'
import { networkStyles as s } from './network-ui'
import { useClock, useLiveNetwork } from './use-live-network'

type Authorization = { authorization_id: string; wallet_address: string; chain: string; expires_at: string }
let configured: Promise<void> | null = null
async function seeker() {
  configured ??= SeekerConnect.configure({
    identity: { name: 'Skillsroom Surge', uri: 'https://skillsroom.xyz', icon: 'favicon.ico' },
    chain: 'solana:devnet',
  }).catch((e) => {
    configured = null
    throw e
  })
  await configured
  return SeekerConnect
}
export function WalletIdentityCard() {
  const wallet = useMobileWallet(),
    userId = useAuthStore((state) => state.user?.id),
    now = useClock()
  const [busy, setBusy] = useState(false),
    [notice, setNotice] = useState<string | null>(null),
    [availability, setAvailability] = useState('checking')
  const q = useLiveNetwork('identity', () =>
    apiRequest<{ authorizations: Authorization[] }>('/network/wallet/authorization'),
  )
  const seekerStatus = useLiveNetwork('seeker', () =>
    apiRequest<{
      verification: {
        status: string
        wallet_address: string
        checked_at: string
        expires_at: string
        review_recommended: boolean
      } | null
      fresh: boolean
    }>('/network/wallet/seeker'),
  )
  const active = q.data?.authorizations.filter((a) => Date.parse(a.expires_at) > now) ?? []
  const seekerCurrent = Boolean(
    seekerStatus.data?.fresh &&
    active.some((a) => a.wallet_address === seekerStatus.data?.verification?.wallet_address),
  )
  useEffect(() => {
    let live = true
    void seeker()
      .then((s) => s.walletAvailability())
      .then((a) => {
        if (live) setAvailability(a)
      })
      .catch(() => {
        if (live) setAvailability('unavailable')
      })
    return () => {
      live = false
    }
  }, [])
  async function connect(direct = false) {
    if (!userId || busy) return
    setBusy(true)
    setNotice(null)
    try {
      await runWalletOperation(userId, 'connect', async () => {
        if (direct) {
          const sc = await seeker(),
            auth = await sc.connect(),
            account = auth.accounts[0]
          if (!account || auth.chain !== 'solana:devnet') throw Error('Select a devnet wallet account.')
          await verifySelectedWallet({
            userId: userId!,
            address: account.address,
            chain: auth.chain,
            force: true,
            sign: async (message) => {
              const signatures = await sc.signMessages([account.address], [message])
              const current = await sc.restore()
              if (current?.accounts[0]?.address !== account.address || !signatures[0])
                throw Error('Wallet account changed. Reconnect before verifying.')
              return signatures[0]
            },
          })
        } else {
          await wallet.connect()
          const address = wallet.store.$selectedAccount.get()?.address?.toString()
          if (!address) throw Error('Choose a wallet account.')
          await verifySelectedWallet({
            userId: userId!,
            address,
            chain: wallet.chain ?? 'solana:devnet',
            force: true,
            sign: async (message) => {
              const signature = await wallet.signMessages(message)
              if (wallet.store.$selectedAccount.get()?.address?.toString() !== address)
                throw Error('Wallet account changed. Reconnect before verifying.')
              return signature
            },
          })
        }
      })
      await Promise.all([q.refetch(), seekerStatus.refetch()])
      setNotice('Signature verified. This session’s reward destination is now linked to your Skillsroom account.')
    } catch (e) {
      setNotice(
        plainApiError(e, 'Wallet connection was cancelled or unavailable. Your Skillsroom account is unchanged.'),
      )
    } finally {
      setBusy(false)
    }
  }
  async function disconnect() {
    if (!userId || busy) return
    const token = wallet.store.$authToken.get()
    setBusy(true)
    setNotice(null)
    try {
      const outcome = await runWalletOperation(userId, 'disconnect', () => revokeWalletSession({
        revokeServer: disconnectVerifiedWallet,
        deauthorizeWallet: async () => {
          await seeker()
            .then((s) => s.disconnect())
            .catch(() => {})
          if (token)
            await transact(async (session) => {
              await session.deauthorize({ auth_token: token })
            })
        },
        clearLocalWallet: async () => {
          if (useAuthStore.getState().user?.id === userId && wallet.store.$authToken.get() === token)
            await wallet.disconnect()
        },
      }))
      await Promise.all([q.refetch(), seekerStatus.refetch()])
      setNotice(outcome.walletCleanupComplete
        ? 'Wallet authorization revoked. Connect another account whenever you are ready.'
        : 'Skillsroom authorization revoked and local wallet connection cleared. Wallet-side cleanup did not finish; reconnect to choose an account.')
    } catch (e) {
      await Promise.all([q.refetch(), seekerStatus.refetch()])
      setNotice(plainApiError(e, 'Server authorization is checked before every payout. Retry wallet deauthorization.'))
    } finally {
      setBusy(false)
    }
  }
  return (
    <SurfaceCard>
      <Text style={s.title}>Your verified wallet</Text>
      <Text style={s.copy}>
        Approve two requests in your wallet: first the connection, then the Skillsroom wallet-control message when it
        opens again. Return here after both approvals. This does not send a transaction. To change accounts, disconnect
        below, select the other account in your wallet, then reconnect.
      </Text>
      {active.map((a) => (
        <SurfaceCard key={a.authorization_id}>
          <Text style={s.strong}>Signature verified · {a.chain === 'solana:devnet' ? 'Devnet' : 'Mainnet'}</Text>
          <Text selectable style={s.code}>
            {a.wallet_address}
          </Text>
          <Text style={s.copy}>Verified reward destination until {new Date(a.expires_at).toLocaleString()}</Text>
        </SurfaceCard>
      ))}
      {!active.length && (
        <Text style={s.copy}>
          {q.isError
            ? 'Verification status unavailable. Reconnect before requesting a reward.'
            : 'No active verified destination for this session.'}
        </Text>
      )}
      {notice && <FormNotice tone="info" message={notice} />}
      <AppButton loading={busy} onPress={() => void connect()}>
        Connect / reconnect wallet
      </AppButton>
      {availability === 'certified' && (
        <AppButton variant="dark" disabled={busy} onPress={() => void connect(true)}>
          Connect with Seeker
        </AppButton>
      )}
      <Text style={s.code}>
        {availability === 'certified'
          ? 'Seeker wallet is available. Server signature verification is still required.'
          : availability === 'other'
            ? 'Standard wallet detected. Use MWA here; no certified Seeker wallet was reported.'
            : availability === 'none'
              ? 'Seeker Connect found no wallet. You can still try standard MWA.'
              : availability === 'checking'
                ? 'Checking wallet support…'
                : 'Seeker support could not be checked. Standard MWA remains available.'}
      </Text>
      <AppButton variant="secondary" disabled={busy} onPress={() => void disconnect()}>
        Disconnect & revoke authorization
      </AppButton>
      <Text style={s.copy}>
        Wallet connection is separate from Seeker Genesis Token verification. No device trust is inferred from the phone
        model.
      </Text>
      <Text style={s.strong}>
        {seekerCurrent && seekerStatus.data?.verification?.status === 'verified'
          ? 'Seeker ownership verified on mainnet'
          : seekerCurrent && seekerStatus.data?.verification?.status === 'not_held'
            ? 'No Seeker Genesis Token found in this wallet'
            : 'Seeker ownership has not been checked recently'}
      </Text>
      {seekerStatus.data?.verification?.review_recommended && (
        <FormNotice
          tone="info"
          message="This Seeker token was observed with another Skillsroom account recently. An operator can review the recorded history. Ordinary play remains available."
        />
      )}
      <AppButton
        variant="secondary"
        disabled={busy || !active.length}
        onPress={() => {
          setBusy(true)
          void apiRequest('/network/wallet/seeker', { method: 'POST', body: {} })
            .then(() => seekerStatus.refetch())
            .catch((e) =>
              setNotice(plainApiError(e, 'Could not check Seeker ownership. Ordinary play is still available.')),
            )
            .finally(() => setBusy(false))
        }}
      >
        Check Seeker ownership
      </AppButton>
      <Text style={s.code}>
        Read-only mainnet Token-2022 check, bound to your verified wallet. No transfer, fee or Seeker-only reward is
        requested.
      </Text>
    </SurfaceCard>
  )
}
