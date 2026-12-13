import * as SecureStore from 'expo-secure-store'
import { getBase64Decoder } from '@solana/kit'
import { apiRequest } from '../../api/client'

const pendingKey = 'skillsroom.network.wallet-proof.v1'
type Intent = {
  userId: string
  address: string
  chain: string
  id: string
  message: string
  expires_at: string
  recovery_token: string
  signature?: string
}
type Authorization = {
  authorization_id: string
  identity_id: string
  wallet_address: string
  chain: string
  expires_at: string
}
export async function verifySelectedWallet(
  input: {
    userId: string
    address: string
    chain: string
    sign: (message: Uint8Array) => Promise<Uint8Array>
    force?: boolean
  },
  recoveryAttempt = 0,
): Promise<Authorization> {
  if (!input.force) {
    const current = await apiRequest<{ authorizations: Authorization[] }>('/network/wallet/authorization')
    const selected = current.authorizations.find(
      (a) =>
        a.wallet_address === input.address &&
        a.chain === input.chain &&
        new Date(a.expires_at).getTime() > Date.now() + 30_000,
    )
    if (selected) {
      await SecureStore.deleteItemAsync(pendingKey)
      return selected
    }
  }
  const stored = await SecureStore.getItemAsync(pendingKey)
  let pending: Intent | null = null
  try {
    pending = stored ? (JSON.parse(stored) as Intent) : null
  } catch {
    /* Replace invalid local intent. */
  }
  if (
    !pending ||
    typeof pending.id !== 'string' ||
    typeof pending.message !== 'string' ||
    typeof pending.recovery_token !== 'string' ||
    !Number.isFinite(new Date(pending.expires_at).getTime()) ||
    pending.userId !== input.userId ||
    pending.address !== input.address ||
    pending.chain !== input.chain ||
    new Date(pending.expires_at).getTime() <= Date.now()
  ) {
    const challenge = await apiRequest<{ id: string; message: string; expires_at: string; recovery_token: string }>(
      '/network/wallet/challenge',
      { method: 'POST', body: { address: input.address, chain: input.chain, purpose: 'link' } },
    )
    pending = { ...challenge, userId: input.userId, address: input.address, chain: input.chain }
    await SecureStore.setItemAsync(pendingKey, JSON.stringify(pending))
  }
  if (!pending.signature) {
    pending.signature = getBase64Decoder().decode(await input.sign(new TextEncoder().encode(pending.message)))
    await SecureStore.setItemAsync(pendingKey, JSON.stringify(pending))
  }
  let authorization: Authorization
  try {
    authorization = await apiRequest<Authorization>('/network/wallet/verify', {
      method: 'POST',
      body: { challengeId: pending.id, signature: pending.signature, recoveryToken: pending.recovery_token },
    })
  } catch (error) {
    if (
      recoveryAttempt === 0 &&
      [
        'WALLET_SESSION_MISMATCH',
        'WALLET_CHALLENGE_EXPIRED',
        'WALLET_AUTHORIZATION_REVOKED',
        'WALLET_PROOF_INVALID',
      ].includes((error as { code?: string }).code ?? '')
    ) {
      await SecureStore.deleteItemAsync(pendingKey)
      return verifySelectedWallet({ ...input, force: true }, 1)
    }
    throw error
  }
  await SecureStore.deleteItemAsync(pendingKey)
  return authorization
}
export async function disconnectVerifiedWallet() {
  const pending = await SecureStore.getItemAsync(pendingKey)
  try {
    await apiRequest('/network/wallet/disconnect', { method: 'POST', body: {} })
  } finally {
    if ((await SecureStore.getItemAsync(pendingKey)) === pending)
      await SecureStore.deleteItemAsync(pendingKey)
  }
}
