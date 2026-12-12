import Constants from 'expo-constants'
import * as Device from 'expo-device'
import * as Notifications from 'expo-notifications'
import { AndroidImportance } from 'expo-notifications'
import * as SecureStore from 'expo-secure-store'
import { Platform } from 'react-native'
import { registerMobilePushDevice, unregisterMobilePushDevice } from '../../api/notifications'

const PUSH_TOKEN_KEY = 'skillsroom.expoPushToken'
const DISABLED_KEY = 'skillsroom.pushDeliveryDisabled'
let readingNativeToken = 0
let observedDuringRead: Notifications.DevicePushToken | null = null
let lastNativeFingerprint: string | null = null
const nativeFingerprint = (token: Notifications.DevicePushToken) => `${token.type}:${JSON.stringify(token.data)}`
export async function registerRotatedPushDevice(token: Notifications.DevicePushToken, isCurrentAccount = () => true) {
  if (!isCurrentAccount()) return null
  if (readingNativeToken) {
    observedDuringRead = token
    return null
  }
  const fingerprint = nativeFingerprint(token)
  if (fingerprint === lastNativeFingerprint) return null
  lastNativeFingerprint = fingerprint
  try {
    return await registerCurrentPushDevice(false, isCurrentAccount, token)
  } catch (error) {
    if (lastNativeFingerprint === fingerprint) lastNativeFingerprint = null
    throw error
  }
}

let generation = 0
let mutations: Promise<unknown> = Promise.resolve()
function serialize<T>(work: () => Promise<T>): Promise<T> {
  const next = mutations.catch(() => undefined).then(work)
  mutations = next.catch(() => undefined)
  return next
}
async function bounded<T>(work: (signal: AbortSignal) => Promise<T>) {
  const controller = new AbortController()
  let timeout: ReturnType<typeof setTimeout> | undefined
  const expired = new Promise<never>((_, reject) => {
    timeout = setTimeout(() => {
      controller.abort()
      reject(new Error('The device update timed out. Try again.'))
    }, 15000)
  })
  try {
    return await Promise.race([work(controller.signal), expired])
  } finally {
    if (timeout !== undefined) clearTimeout(timeout)
  }
}
const INSTALLATION_ID_KEY = 'skillsroom.installationId'

function makeInstallationId() {
  return `sr_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 12)}`
}

async function installationId() {
  const existing = await SecureStore.getItemAsync(INSTALLATION_ID_KEY)
  if (existing) return existing
  const next = makeInstallationId()
  await SecureStore.setItemAsync(INSTALLATION_ID_KEY, next)
  return next
}
export const currentInstallationId = installationId

function expoProjectId() {
  return (
    Constants.easConfig?.projectId ??
    Constants.expoConfig?.extra?.eas?.projectId ??
    process.env.EXPO_PUBLIC_EAS_PROJECT_ID
  )
}

async function ensureAndroidChannel() {
  if (Platform.OS !== 'android') return
  await Notifications.setNotificationChannelAsync('skillsroom-updates', {
    name: 'Skillsroom updates',
    importance: AndroidImportance.HIGH,
    vibrationPattern: [0, 250, 250, 250],
    lightColor: '#19c37d',
  })
}

function isGrantedPermission(value: unknown) {
  const permission = value as { granted?: unknown; status?: unknown }
  return permission.granted === true || permission.status === 'granted'
}

async function permissionGranted(requestPermission: boolean) {
  const current = await Notifications.getPermissionsAsync()
  if (isGrantedPermission(current)) return true
  if (!requestPermission) return false
  const requested = await Notifications.requestPermissionsAsync()
  return isGrantedPermission(requested)
}

export async function registerCurrentPushDevice(
  requestPermission = false,
  isCurrentAccount = () => true,
  suppliedNativeToken?: Notifications.DevicePushToken,
) {
  if (Platform.OS !== 'android' && Platform.OS !== 'ios') return null
  if (!Device.isDevice) return null

  const started = generation
  if (!isCurrentAccount() || (!requestPermission && (await SecureStore.getItemAsync(DISABLED_KEY)) === 'true'))
    return null
  await ensureAndroidChannel()
  if (!(await permissionGranted(requestPermission))) return null

  const projectId = expoProjectId()
  if (!projectId) throw new Error('This build is missing its Surge Expo project linkage.')
  let nativeToken = suppliedNativeToken
  if (!nativeToken) {
    readingNativeToken++
    try {
      const fetched = await Notifications.getDevicePushTokenAsync()
      nativeToken = observedDuringRead ?? fetched
    } finally {
      readingNativeToken--
      if (!readingNativeToken) observedDuringRead = null
    }
  }
  lastNativeFingerprint = nativeFingerprint(nativeToken)
  const token = await Notifications.getExpoPushTokenAsync({ projectId, devicePushToken: nativeToken })
  const pushToken = token.data
  return serialize(async () => {
    if (generation !== started || !isCurrentAccount()) return null
    const device = await bounded(async (signal) =>
      registerMobilePushDevice(
        {
          push_token: pushToken,
          platform: Platform.OS as 'android' | 'ios',
          installation_id: await installationId(),
          device_id: Device.modelId ?? Device.deviceName ?? undefined,
          app_version: Constants.expoConfig?.version,
          enabled: true,
        },
        signal,
      ),
    )
    if (generation !== started || !isCurrentAccount()) return null
    await SecureStore.setItemAsync(PUSH_TOKEN_KEY, pushToken)
    if (requestPermission) await SecureStore.deleteItemAsync(DISABLED_KEY)
    return device
  })
}

export async function unregisterCurrentPushDevice(rememberPreference = false) {
  generation++
  if (rememberPreference) await SecureStore.setItemAsync(DISABLED_KEY, 'true')
  return serialize(async () => {
    const pushToken = await SecureStore.getItemAsync(PUSH_TOKEN_KEY)
    if (!pushToken) return null
    try {
      return await bounded((signal) => unregisterMobilePushDevice(pushToken, signal))
    } finally {
      await SecureStore.deleteItemAsync(PUSH_TOKEN_KEY)
    }
  })
}
