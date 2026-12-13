/** Server revocation and local provider state must not depend on wallet-app cleanup. */
export async function revokeWalletSession(input: {
  revokeServer: () => Promise<void>
  deauthorizeWallet: () => Promise<void>
  clearLocalWallet: () => Promise<void>
}) {
  let walletCleanupComplete = false
  try {
    await input.revokeServer()
    try {
      await input.deauthorizeWallet()
      walletCleanupComplete = true
    } catch {
      // Server revocation already succeeded; an offline/cancelled wallet cannot undo it.
    }
  } finally {
    await input.clearLocalWallet()
  }
  return { serverRevoked: true, walletCleanupComplete }
}
