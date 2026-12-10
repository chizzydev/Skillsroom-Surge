import { NativeModules } from 'react-native'

export async function beginWalletSession() {
  const session = NativeModules.SurgeWalletSession
  if (!session) throw new Error('Wallet connection is unavailable in this build. Update Skillsroom and try again.')
  await session.begin()
}

export async function endWalletSession() {
  await NativeModules.SurgeWalletSession?.end()
}
