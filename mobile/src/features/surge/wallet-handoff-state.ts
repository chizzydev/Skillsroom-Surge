export type WalletHandoff = { userId: string; operation: 'connect' | 'disconnect'; startedAt: number }

export function interruptedWalletHandoff(raw: string | null, userId: string, now: number): WalletHandoff | null {
  if (!raw) return null
  try {
    const value = JSON.parse(raw) as Partial<WalletHandoff>
    if (value.userId !== userId || (value.operation !== 'connect' && value.operation !== 'disconnect')) return null
    if (typeof value.startedAt !== 'number' || !Number.isFinite(value.startedAt)) return null
    if (value.startedAt > now || now - value.startedAt > 15 * 60_000) return null
    return { userId, operation: value.operation, startedAt: value.startedAt }
  } catch {
    return null
  }
}
