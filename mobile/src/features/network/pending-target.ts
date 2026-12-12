import * as SecureStore from 'expo-secure-store'
import { parseSurgeTarget, targetUri } from './targets'
const key = 'skillsroom.surge.navigation-state.v1'
type State = { seen: string[]; handled: string[]; pending: { uri: string; owner?: string; savedAt: number } | null }
const canonical = (uri: string) => targetUri(parseSurgeTarget(uri, Date.now(), true))
let queue: Promise<unknown> = Promise.resolve()
function serial<T>(action: () => Promise<T>): Promise<T> {
  const next = queue.then(action, action)
  queue = next.catch(() => {})
  return next
}
async function read(): Promise<State> {
  try {
    const raw = JSON.parse((await SecureStore.getItemAsync(key)) ?? 'null') as State | null
    return raw && Array.isArray(raw.seen)
      ? {
          seen: raw.seen.filter((v) => typeof v === 'string').slice(-100),
          handled: Array.isArray(raw.handled)
            ? raw.handled.filter((v) => typeof v === 'string' && v.length <= 700).slice(-100)
            : [],
          pending: raw.pending ?? null,
        }
      : { seen: [], handled: [], pending: null }
  } catch {
    return { seen: [], handled: [], pending: null }
  }
}
const write = (state: State) => SecureStore.setItemAsync(key, JSON.stringify(state))
export function rememberTarget(uri: string, owner?: string, initial = false) {
  return serial(async () => {
    uri = canonical(uri)
    const state = await read()
    if (initial && state.handled.includes(uri)) return false
    if (!initial) state.handled = state.handled.filter((value) => value !== uri)
    state.pending = { uri, owner, savedAt: Date.now() }
    await write(state)
    return true
  })
}
export function wasHandledTarget(uri: string) {
  return serial(async () => {
    try {
      return (await read()).handled.includes(canonical(uri))
    } catch {
      return false
    }
  })
}
export function rememberNotificationTarget(id: string, uri: string, owner?: string) {
  return serial(async () => {
    uri = canonical(uri)
    const state = await read()
    if (state.seen.includes(id)) return false
    state.handled = state.handled.filter((value) => value !== uri)
    state.seen = [...state.seen.slice(-99), id]
    state.pending = { uri, owner, savedAt: Date.now() }
    await write(state)
    return true
  })
}
export function readPendingTarget(userId: string) {
  return serial(async () => {
    const state = await read(),
      p = state.pending
    if (!p) return null
    try {
      if (
        typeof p.uri !== 'string' ||
        !Number.isFinite(p.savedAt) ||
        Date.now() - p.savedAt > 86400000 ||
        p.savedAt > Date.now() + 60000 ||
        (p.owner && p.owner !== userId)
      )
        throw Error('Invalid or unrelated target')
      const uri = canonical(p.uri)
      if (state.handled.includes(uri)) {
        state.pending = null
        await write(state)
        return null
      }
      return uri
    } catch {
      state.pending = null
      await write(state)
      return null
    }
  })
}
export function clearPendingTarget(expectedUri?: string) {
  return serial(async () => {
    const state = await read()
    let expected: string | undefined
    try {
      if (expectedUri) expected = canonical(expectedUri)
    } catch {
      if (state.pending?.uri === expectedUri) {
        state.pending = null
        await write(state)
      }
      return
    }
    if (expected) state.handled = [...state.handled.filter((uri) => uri !== expected).slice(-99), expected]
    let current: string | undefined
    try {
      if (state.pending) current = canonical(state.pending.uri)
    } catch {
      /* Invalid pending state can be cleared. */
    }
    if (!expected || current === expected) {
      state.pending = null
    }
    await write(state)
  })
}
