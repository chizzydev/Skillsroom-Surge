import { beginWalletHandoff, finishWalletHandoff } from './wallet-handoff'
import { beginWalletSession, endWalletSession } from './wallet-session'
import type { WalletHandoff } from './wallet-handoff-state'

export async function runWalletOperation<T>(
  userId: string,
  operation: WalletHandoff['operation'],
  action: () => Promise<T>,
): Promise<T> {
  const handoff = await beginWalletHandoff(userId, operation)
  let protectedSession = false
  try {
    await beginWalletSession()
    protectedSession = true
    return await action()
  } finally {
    if (protectedSession) await endWalletSession().catch(() => {})
    await finishWalletHandoff(handoff).catch(() => {})
  }
}
