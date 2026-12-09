import { NativeModules, Platform } from 'react-native'
import { createMMKV } from 'react-native-mmkv'
import { launchWitness, transitionWitness, type WitnessEvent, type WitnessState } from './witness-state'

const KEY = 'completion-metadata-v1'
const listeners = new Set<() => void>()
let state: WitnessState | null = null
let failure: string | null = null
let storage: ReturnType<typeof createMMKV> | null = null

try {
  if (Platform.OS !== 'android') throw new Error('The E5B physical witness requires Android.')
  const processId: unknown = NativeModules.SurgeProcessSession?.processId
  if (typeof processId !== 'string' || !processId) throw new Error('Native Android process identity is unavailable.')
  storage = createMMKV({ id: 'surge-e5b-witness' })
  const raw = storage.getString(KEY)
  const next = launchWitness(raw ? JSON.parse(raw) : null, processId)
  storage.set(KEY, JSON.stringify(next.metadata))
  state = next
} catch (error) {
  failure = error instanceof Error ? error.message : String(error)
}

// Initialized once from the root provider, never on foreground events or route mounts.
export const witnessStore = {
  subscribe(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener) } },
  getSnapshot: () => state,
  getError: () => failure,
  dispatch(event: WitnessEvent) {
    if (!state || !storage) throw new Error(failure ?? 'Witness storage is unavailable.')
    const next = transitionWitness(state, event)
    // A failed durable write must not expose a completion PASS.
    storage.set(KEY, JSON.stringify(next.metadata))
    state = next
    listeners.forEach(listener => listener())
  },
  clear() {
    if (!storage) throw new Error(failure ?? 'Witness storage is unavailable.')
    storage.remove(KEY)
    state = null
    failure = 'Witness metadata cleared. A cold app launch is required.'
    listeners.forEach(listener => listener())
    // Do not turn a corrupt or failed bootstrap into a relaunch proof in this process.
    throw new Error('Witness metadata cleared. Force-stop and cold-launch Skillsroom Surge to start again.')
  },
}
