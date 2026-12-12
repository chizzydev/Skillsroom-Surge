import * as Haptics from 'expo-haptics'
import * as SecureStore from 'expo-secure-store'
const key = 'skillsroom.surge.haptics.v1'
let last = 0
export const hapticsEnabled = async () => (await SecureStore.getItemAsync(key)) !== 'off'
export const setHapticsEnabled = async (value: boolean) => SecureStore.setItemAsync(key, value ? 'on' : 'off')
export async function rescueHaptic(kind: 'offer' | 'accepted' | 'expired') {
  if (!(await hapticsEnabled())) return
  // Claim the shared budget after the asynchronous preference read, without another await.
  const now = Date.now()
  if (now - last < 3000) return
  last = now
  await Haptics.notificationAsync(
    kind === 'accepted'
      ? Haptics.NotificationFeedbackType.Success
      : kind === 'expired'
        ? Haptics.NotificationFeedbackType.Warning
        : Haptics.NotificationFeedbackType.Success,
  ).catch(() => {})
}
