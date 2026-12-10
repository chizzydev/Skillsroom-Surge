import * as SecureStore from 'expo-secure-store'
import { interruptedWalletHandoff, type WalletHandoff } from './wallet-handoff-state'

const KEY = 'skillsroom.surge.wallet_handoff'
let sequence = 0

export async function beginWalletHandoff(userId: string, operation: WalletHandoff['operation']) {
  const record = JSON.stringify({ userId, operation, startedAt: Date.now(), requestId: ++sequence })
  // Persist before opening another app. Contains no authorization token, signature or secret.
  await SecureStore.setItemAsync(KEY, record)
  return record
}

export async function finishWalletHandoff(record: string) {
  if ((await SecureStore.getItemAsync(KEY)) === record) await SecureStore.deleteItemAsync(KEY)
}

export async function consumeInterruptedWalletHandoff(userId: string) {
  const raw = await SecureStore.getItemAsync(KEY)
  if (raw !== null) await SecureStore.deleteItemAsync(KEY)
  return interruptedWalletHandoff(raw, userId, Date.now())
}
