import assert from 'node:assert/strict'
import vm from 'node:vm'
import { readFile, readdir } from 'node:fs/promises'
import ts from 'typescript'
const base = new URL('../', import.meta.url)
async function loadSource(
  path,
  requireMock = () => {
    throw Error('Unexpected import')
  },
  globals = {},
) {
  const source = await readFile(new URL(path, base), 'utf8'),
    exports = {}
  vm.runInNewContext(
    ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } })
      .outputText,
    {
      exports,
      require: requireMock,
      URL,
      Date,
      Promise,
      BigInt,
      setTimeout,
      clearTimeout,
      setInterval,
      clearInterval,
      AbortController,
      ...globals,
    },
  )
  return exports
}
const targets = await loadSource('src/features/network/targets.ts')
class ReleaseApiError extends Error { constructor(message, status, code) { super(message); this.status = status; this.code = code } }
const releaseErrors = await loadSource('src/api/errors.ts', () => ({ ApiError: ReleaseApiError }), { Error, TypeError })
assert.equal(releaseErrors.plainApiError(new Error('java.util.concurrent.CancellationException')), "Request cancelled. You can try again when you're ready.")
assert.equal(releaseErrors.plainApiError(new Error('com.wallet.NativeException: private native diagnostic'), 'Reconnect your wallet.'), 'Reconnect your wallet.')
assert.equal(releaseErrors.plainApiError(new Error('Wallet account changed. Reconnect before verifying.')), 'Wallet account changed. Reconnect before verifying.')
assert.equal(releaseErrors.plainApiError(new ReleaseApiError('provider error', 0)), 'Skillsroom is not reachable right now. Check your connection and try again.')
assert.equal(releaseErrors.plainApiError(new ReleaseApiError('denied', 401, 'INVALID_CREDENTIALS')), 'Email, username, or password is incorrect.')
assert.equal(releaseErrors.plainApiError(new Error('Local association cancelled by user'), 'Wallet request cancelled or unavailable.'), 'Wallet request cancelled or unavailable.')
assert.equal(releaseErrors.plainApiError(new Error('ck3: Unable to connect to websocket server'), 'Wallet cleanup did not finish.'), 'Wallet cleanup did not finish.')
const unavailableWallet = Object.assign(new Error('android.content.ActivityNotFoundException: association=synthetic-test-only'), { code: 'ERROR_WALLET_NOT_FOUND' })
assert.equal(releaseErrors.plainApiError(unavailableWallet), 'No compatible wallet is available. Install or enable a Solana wallet, then reconnect.')
console.log('RELEASE_CANCELLATION_NATIVE_DIAGNOSTIC_AND_NETWORK_ERRORS=PASS')
const revocation = await loadSource('src/features/surge/wallet-revocation.ts')
const revocationEvents = []
assert.deepEqual(JSON.parse(JSON.stringify(await revocation.revokeWalletSession({
  revokeServer: async () => { revocationEvents.push('server') },
  deauthorizeWallet: async () => { revocationEvents.push('wallet'); throw new Error('synthetic wallet timeout') },
  clearLocalWallet: async () => { revocationEvents.push('local') },
}))), { serverRevoked: true, walletCleanupComplete: false })
assert.deepEqual(revocationEvents, ['server', 'wallet', 'local'])
revocationEvents.length = 0
await assert.rejects(revocation.revokeWalletSession({
  revokeServer: async () => { revocationEvents.push('server'); throw new Error('synthetic server offline') },
  deauthorizeWallet: async () => { revocationEvents.push('wallet') },
  clearLocalWallet: async () => { revocationEvents.push('local') },
}), /synthetic server offline/)
assert.deepEqual(revocationEvents, ['server', 'local'])
assert.deepEqual(JSON.parse(JSON.stringify(await revocation.revokeWalletSession({
  revokeServer: async () => {}, deauthorizeWallet: async () => {}, clearLocalWallet: async () => {},
}))), { serverRevoked: true, walletCleanupComplete: true })
console.log('RELEASE_REVOCATION_CLEARS_LOCAL_STATE_DURING_WALLET_OR_SERVER_FAILURE=PASS')
const target = {
  kind: 'shortage',
  id: 'a46dc921-250f-4ce4-8da9-565b3b5dad20',
  expiresAt: new Date(Date.now() + 60000).toISOString(),
  environment: 'devnet',
  version: '1',
}
const uri = targets.targetUri(target)
const remote = { metadata: { offer_id: target.id, expires_at: target.expiresAt, environment: 'devnet', version: 1 } }
assert.equal(targets.parseSurgeTarget(targets.targetFromNotification(remote)).kind, 'offer')
assert.throws(() => targets.targetFromNotification({ metadata: { ...remote.metadata, environment: 'mainnet' } }))
assert.throws(() => targets.targetFromNotification({ metadata: { ...remote.metadata, version: 2 } }))
assert.equal(targets.targetFromNotification({}), null)

assert.equal(targets.parseSurgeTarget(uri).id, target.id)
for (const bad of [
  uri.replace('skillsroom-surge:', 'https:'),
  uri.replace('target?', 'arbitrary?'),
  uri + '&url=https://evil.invalid',
  uri + '&kind=offer',
  uri.replace('devnet', 'mainnet'),
  uri.replace('version=1', 'version=2'),
  uri.replace(target.id, '../wallet'),
  uri.replace('skillsroom-surge://target', 'skillsroom-surge://user@target'),
])
  assert.throws(() => targets.parseSurgeTarget(bad))
assert.throws(
  () => targets.parseSurgeTarget(targets.targetUri({ ...target, expiresAt: new Date(Date.now() - 1).toISOString() })),
  /expired/,
)
assert.throws(
  () =>
    targets.parseSurgeTarget(
      targets.targetUri({ ...target, expiresAt: new Date(Date.now() + 2 * 86400000).toISOString() }),
    ),
  /invalid expiry/,
)
console.log('SURGE_TARGET_EXACT_SCHEME_ENVIRONMENT_VERSION_EXPIRY=PASS')
const storage = new Map(),
  secure = {
    getItemAsync: async (key) => storage.get(key) ?? null,
    setItemAsync: async (key, value) => {
      await Promise.resolve()
      storage.set(key, value)
    },
    deleteItemAsync: async (key) => storage.delete(key),
  }
const loader = () =>
  loadSource('src/features/network/pending-target.ts', (name) => {
    if (name === 'expo-secure-store') return secure
    assert.equal(name, './targets')
    return targets
  })
let pending = await loader()
const attempts = await Promise.all(
  Array.from({ length: 8 }, () => pending.rememberNotificationTarget('remote-message-1', uri, 'player-a')),
)
assert.equal(attempts.filter(Boolean).length, 1)
pending = await loader()
assert.equal(await pending.readPendingTarget('player-a'), uri)
assert.equal(await pending.rememberNotificationTarget('remote-message-1', uri, 'player-a'), false)
const newer = targets.targetUri({ ...target, id: '2b06b9f1-20c5-45bc-8bf7-6b30ca8c76a0' })
await pending.rememberTarget(newer, 'player-a')
await pending.clearPendingTarget(uri)
assert.equal(await pending.readPendingTarget('player-a'), newer)
assert.equal(await pending.readPendingTarget('player-b'), null)
await pending.rememberTarget(uri, 'player-a')
await pending.clearPendingTarget()
assert.equal(await pending.readPendingTarget('player-a'), null)
console.log('SURGE_PENDING_TARGET_RACE_RESTART_ACCOUNT_SWITCH_CLEAR=PASS')
await pending.rememberTarget(uri, 'player-a')
await pending.clearPendingTarget(uri)
pending = await loader()
assert.equal(await pending.wasHandledTarget(uri), true)
assert.equal(await pending.rememberTarget(uri, 'player-a', true), false)
assert.equal(await pending.readPendingTarget('player-a'), null)
const reordered = new URL(uri)
reordered.searchParams.sort()
assert.equal(await pending.rememberTarget(reordered.toString(), 'player-a', true), false)
assert.equal(await pending.rememberTarget(uri, 'player-a'), true)
assert.equal(await pending.readPendingTarget('player-a'), uri)
await pending.clearPendingTarget('skillsroom-surge://target?kind=invalid')
assert.equal(await pending.readPendingTarget('player-a'), uri)
await pending.clearPendingTarget()
console.log('SURGE_INITIAL_TARGET_REPLAY_DEDUP_CANONICAL_CLEAR_AND_EXPLICIT_RETRY=PASS')
const routes = []
async function walk(dir, prefix = '') {
  for (const item of await readdir(new URL(dir + '/', base), { withFileTypes: true })) {
    const path = dir + '/' + item.name
    if (item.isDirectory()) await walk(path, prefix + item.name + '/')
    else if (item.name.endsWith('.tsx') && !item.name.startsWith('_'))
      routes.push({
        file: path,
        path: (prefix + item.name.replace(/\.tsx$/, '')).replace(/\([^/]+\)\//g, '').replace(/\/index$/, ''),
      })
  }
}
await walk('src/app')
const grouped = new Map()
for (const row of routes) {
  const old = grouped.get(row.path)
  assert.equal(old, undefined, `Route collision: ${row.path}: ${old} and ${row.file}`)
  grouped.set(row.path, row.file)
}
for (const name of ['home', 'play', 'radar', 'activity', 'profile', 'target', 'scan', 'receipt', 'operator'])
  assert(grouped.has(name), `Missing route ${name}`)
assert.equal(routes.filter((r) => r.file.endsWith('/index.tsx')).length, 1)
console.log(`SURGE_SINGLE_ROUTE_ROOT_NO_COLLISIONS=PASS_${routes.length}_ROUTES`)
let logoutCalls = 0,
  tokenClears = 0,
  cacheClears = 0,
  state
const auth = await loadSource('src/store/auth-store.ts', (name) => {
  if (name === 'zustand')
    return {
      create: (init) => {
        state = init(
          (p) => Object.assign(state, p),
          () => state,
        )
        return { getState: () => state }
      },
    }
  if (name === '../api/auth')
    return {
      logout: async () => {
        logoutCalls++
        throw Error('Offline')
      },
    }
  if (name === '../api/client') return { ApiError: class extends Error {}, setAuthFailureHandler: () => {} }
  if (name === '../api/session')
    return {
      clearStoredTokens: async () => {
        tokenClears++
      },
    }
  if (name === '../features/notifications/pushRegistration')
    return {
      unregisterCurrentPushDevice: async () => {
        throw Error('Unregister is offline')
      },
    }
  if (name === '../features/network/pending-target') return { clearPendingTarget: async () => {} }
  if (name === '../features/uploads/evidence-draft') return { clearEvidenceDraft: async () => {} }
  if (name === '../features/network/widget') return { setWidgetOwner: async () => {} }
  if (name === '../providers/query-client')
    return {
      queryClient: {
        clear: () => {
          cacheClears++
        },
      },
    }
  if (name === './admin-step-up-store') return { useAdminStepUpStore: { getState: () => ({ clearStepUp: () => {} }) } }
  throw Error(`Unexpected dependency ${name}`)
})
Object.assign(state, { user: { id: 'player-a' }, isSignedIn: true })
await auth.useAuthStore.getState().signOut()
assert.equal(logoutCalls, 1)
assert.equal(tokenClears, 1)
assert.equal(cacheClears, 1)
assert.equal(state.user, null)
assert.equal(state.isSignedIn, false)
const widget = await readFile(new URL('native/surge-widget/SurgeWidgetProvider.kt', base), 'utf8')
assert.match(widget, /Snapshot is stale/)
assert.match(widget, /snapshot/)
assert.match(widget, /FLAG_IMMUTABLE/)
assert.match(widget, /epoch\(uri.getQueryParameter\("expires"\)\) > System.currentTimeMillis/)
console.log('SURGE_LOGOUT_TOKEN_CLEAR_AND_WIDGET_STALE_TARGET_GUARDS=PASS')

// Responses from a previous account must never overwrite tokens or log the new account out.
let currentTokens = { accessToken: 'account-a', refreshToken: 'refresh-a' },
  tokenWrites = 0,
  tokenDeletes = 0,
  authFailures = 0
const pendingHttp = []
const client = await loadSource(
  'src/api/client.ts',
  (name) => {
    if (name === '../config/env') return { env: { apiBaseUrl: 'https://isolated.invalid' } }
    if (name === './session')
      return {
        getStoredTokens: async () => ({ ...currentTokens }),
        setStoredTokens: async (a, r) => {
          tokenWrites++
          currentTokens = { accessToken: a, refreshToken: r }
        },
        clearStoredTokens: async () => {
          tokenDeletes++
          currentTokens = { accessToken: null, refreshToken: null }
        },
      }
    throw Error(name)
  },
  { fetch: () => new Promise((resolve) => pendingHttp.push(resolve)) },
)
client.setAuthFailureHandler(() => authFailures++)
async function nextRequest() {
  for (let i = 0; i < 30 && !pendingHttp.length; i++) await Promise.resolve()
  assert.ok(pendingHttp.length)
  return pendingHttp.shift()
}
const response = (status, data) => ({
  status,
  ok: status === 200,
  headers: { get: () => 'application/json' },
  json: async () => data,
})
const oldRequest = client.apiRequest('/owned')
const oldResponse = await nextRequest()
currentTokens = { accessToken: 'account-b', refreshToken: 'refresh-b' }
oldResponse(response(401, { error: { code: 'SESSION_ENDED' } }))
await assert.rejects(oldRequest, (e) => e.code === 'AUTH_ACCOUNT_CHANGED')
assert.equal(authFailures, 0)
for (const status of [200, 401]) {
  currentTokens = { accessToken: 'account-a', refreshToken: 'refresh-a' }
  const refreshing = client.refreshAccessToken(),
    deliver = await nextRequest()
  currentTokens = { accessToken: 'account-b', refreshToken: 'refresh-b' }
  deliver(response(status, { data: { access_token: 'late-a', refresh_token: 'late-refresh-a' } }))
  assert.equal(await refreshing, null)
  assert.equal(currentTokens.accessToken, 'account-b')
}
assert.equal(tokenWrites, 0)
assert.equal(tokenDeletes, 0)
assert.equal(authFailures, 0)
console.log('SURGE_STALE_AUTH_RESPONSE_AND_REFRESH_ACCOUNT_SWITCH=PASS')

// Permission/token retrieval may finish after logout; device mutations must preserve the latest owner.
const pushTimeouts = new Map()
let nextPushTimeout = 0
const pushPrefs = new Map(),
  registrationCalls = [],
  unregisterCalls = []
let deviceToken = 'ExpoPushToken[current]',
  finishToken = null,
  finishRegistration = null,
  delayToken = true,
  owner = 'a'
const registration = await loadSource(
  'src/features/notifications/pushRegistration.ts',
  (name) => {
    if (name === 'expo-constants')
      return {
        __esModule: true,
        default: { easConfig: { projectId: 'isolated-test-project' }, expoConfig: { version: 'test' } },
      }
    if (name === 'expo-device') return { isDevice: true, modelId: 'lab-device' }
    if (name === 'react-native') return { Platform: { OS: 'android' } }
    if (name === 'expo-secure-store')
      return {
        getItemAsync: async (k) => pushPrefs.get(k) ?? null,
        setItemAsync: async (k, v) => {
          pushPrefs.set(k, v)
        },
        deleteItemAsync: async (k) => {
          pushPrefs.delete(k)
        },
      }
    if (name === 'expo-notifications')
      return {
        AndroidImportance: { HIGH: 4 },
        setNotificationChannelAsync: async () => {},
        getPermissionsAsync: async () => ({ granted: true }),
        getDevicePushTokenAsync: async () => ({ type: 'android', data: 'native-current' }),
        getExpoPushTokenAsync: async () =>
          delayToken
            ? new Promise((resolve) => {
                finishToken = resolve
              })
            : { data: deviceToken },
      }
    if (name === '../../api/notifications')
      return {
        registerMobilePushDevice: async (input) => {
          registrationCalls.push(input.push_token)
          if (input.push_token === 'ExpoPushToken[pending]')
            return new Promise((resolve) => {
              finishRegistration = resolve
            })
          return { id: input.push_token }
        },
        unregisterMobilePushDevice: async (token) => {
          unregisterCalls.push(token)
          return null
        },
      }
    throw Error(name)
  },
  {
    setTimeout: (fn) => {
      const id = ++nextPushTimeout
      pushTimeouts.set(id, fn)
      return id
    },
    clearTimeout: (id) => pushTimeouts.delete(id),
  },
)
async function flushUntil(check) {
  for (let i = 0; i < 60 && !check(); i++) await new Promise((resolve) => setTimeout(resolve, 0))
  assert.ok(check())
}
const abandoned = registration.registerCurrentPushDevice(false, () => owner === 'a')
await flushUntil(() => finishToken)
await registration.unregisterCurrentPushDevice()
owner = 'b'
finishToken({ data: 'ExpoPushToken[old]' })
assert.equal(await abandoned, null)
assert.equal(registrationCalls.length, 0)
delayToken = false
await registration.registerCurrentPushDevice(false, () => owner === 'b')
assert.equal(pushPrefs.get('skillsroom.expoPushToken'), 'ExpoPushToken[current]')
deviceToken = 'ExpoPushToken[pending]'
const pendingRegistration = registration.registerCurrentPushDevice(false, () => owner === 'b')
await flushUntil(() => finishRegistration)
const removing = registration.unregisterCurrentPushDevice()
owner = 'c'
deviceToken = 'ExpoPushToken[new-owner]'
const latest = registration.registerCurrentPushDevice(false, () => owner === 'c')
finishRegistration({ id: 'pending' })
await Promise.all([pendingRegistration, removing, latest])
assert.equal(pushPrefs.get('skillsroom.expoPushToken'), 'ExpoPushToken[new-owner]')
assert.deepEqual(unregisterCalls, ['ExpoPushToken[current]'])
await registration.unregisterCurrentPushDevice(true)
const count = registrationCalls.length
assert.equal(await registration.registerCurrentPushDevice(false, () => true), null)
assert.equal(registrationCalls.length, count)
await registration.registerCurrentPushDevice(true, () => true)
assert.equal(registrationCalls.length, count + 1)
console.log('SURGE_PUSH_DELAYED_TOKEN_LOGOUT_ROTATION_AND_OPT_OUT=PASS')

finishRegistration = null
deviceToken = 'ExpoPushToken[pending]'
const stalled = registration.registerCurrentPushDevice(false, () => true)
await flushUntil(() => finishRegistration)
const logoutWhileStalled = registration.unregisterCurrentPushDevice()
assert.equal(pushTimeouts.size, 1)
;[...pushTimeouts.values()][0]()
await assert.rejects(stalled, (e) => e.message.includes('timed out'))
await logoutWhileStalled
finishRegistration({ id: 'late-after-timeout' })
await new Promise((resolve) => setTimeout(resolve, 0))
assert.equal(pushPrefs.get('skillsroom.expoPushToken'), undefined)
console.log('SURGE_PUSH_OFFLINE_DEADLINE_CANNOT_BLOCK_LOGOUT=PASS')

currentTokens = { accessToken: 'account-a', refreshToken: 'refresh-a' }
const ordinary = client.apiRequest('/owned', { method: 'POST', body: { action: 'same-account' } })
;(await nextRequest())(response(401, { error: { code: 'TOKEN_EXPIRED' } }))
;(await nextRequest())(response(200, { data: { access_token: 'renewed-a', refresh_token: 'renewed-refresh-a' } }))
;(await nextRequest())(response(200, { data: { accepted: true } }))
assert.deepEqual(JSON.parse(JSON.stringify(await ordinary)), { accepted: true })
assert.equal(currentTokens.accessToken, 'renewed-a')
assert.equal(tokenWrites, 1)
assert.equal(authFailures, 0)
currentTokens = { accessToken: 'account-b', refreshToken: 'refresh-b' }
await assert.rejects(
  client.apiRequest('/owned', { method: 'POST', expectedAccessToken: 'renewed-a' }),
  (e) => e.code === 'AUTH_ACCOUNT_CHANGED',
)
assert.equal(pendingHttp.length, 0)
console.log('SURGE_NORMAL_AUTH_REFRESH_AND_PINNED_MUTATION_RETRY=PASS')

const jwt = (sub, sid, iat) =>
  'header.' + Buffer.from(JSON.stringify({ iss: 'skillsroom', sub, sid, iat })).toString('base64url') + '.signature'
const beforeRotation = jwt('player-a', 'same-session', 1),
  afterRotation = jwt('player-a', 'same-session', 2)
currentTokens = { accessToken: beforeRotation, refreshToken: 'before-rotation' }
const sibling = client.apiRequest('/owned')
const siblingResponse = await nextRequest()
currentTokens = { accessToken: afterRotation, refreshToken: 'after-rotation' }
siblingResponse(response(401, { error: { code: 'EXPIRED' } }))
;(await nextRequest())(response(200, { data: { accepted: true } }))
assert.equal((await sibling).accepted, true)
assert.equal(authFailures, 0)
assert.equal(currentTokens.accessToken, afterRotation)
currentTokens = { accessToken: jwt('player-b', 'other-session', 2), refreshToken: 'refresh-b' }
await assert.rejects(
  client.apiRequest('/owned', { expectedAccessToken: afterRotation }),
  (e) => e.code === 'AUTH_ACCOUNT_CHANGED',
)
console.log('SURGE_CONCURRENT_SAME_SESSION_ROTATION_RETRIES_WITHOUT_CROSS_ACCOUNT_REPLAY=PASS')

currentTokens = { accessToken: afterRotation, refreshToken: 'after-rotation' }
const pinnedSameAccount = client.apiRequest('/owned', { expectedAccessToken: beforeRotation })
;(await nextRequest())(response(200, { data: { accepted: true } }))
assert.equal((await pinnedSameAccount).accepted, true)
currentTokens = { accessToken: 'account-a', refreshToken: 'refresh-a' }
const expiredSession = client.apiRequest('/owned')
;(await nextRequest())(response(401, { error: { code: 'EXPIRED' } }))
;(await nextRequest())(response(401, { error: { code: 'SESSION_REVOKED' } }))
await assert.rejects(expiredSession, (e) => e.status === 401)
assert.equal(authFailures, 1)
assert.equal(tokenDeletes, 1)
assert.equal(currentTokens.accessToken, null)
console.log('SURGE_REVOKED_CURRENT_SESSION_SIGNS_OUT_WITHOUT_BLOCKING_NORMAL_ROTATION=PASS')

// SDK58 emits onDevicePushToken even for an explicit read. It must not recursively enroll.
let rotations,
  nativeReads = 0,
  expoEnrollments = 0,
  backendEnrollments = 0
const rotatePrefs = new Map()
rotations = await loadSource('src/features/notifications/pushRegistration.ts', (name) => {
  if (name === 'expo-constants') return { __esModule: true, default: { easConfig: { projectId: 'isolated' } } }
  if (name === 'expo-device') return { isDevice: true }
  if (name === 'react-native') return { Platform: { OS: 'android' } }
  if (name === 'expo-secure-store')
    return {
      getItemAsync: async (k) => rotatePrefs.get(k) ?? null,
      setItemAsync: async (k, v) => rotatePrefs.set(k, v),
      deleteItemAsync: async (k) => rotatePrefs.delete(k),
    }
  if (name === 'expo-notifications')
    return {
      AndroidImportance: { HIGH: 4 },
      setNotificationChannelAsync: async () => {},
      getPermissionsAsync: async () => ({ granted: true }),
      getDevicePushTokenAsync: async () => {
        nativeReads++
        const t = { type: 'android', data: 'native-1' }
        void rotations.registerRotatedPushDevice(t)
        return t
      },
      getExpoPushTokenAsync: async (options) => {
        assert.ok(options.devicePushToken)
        expoEnrollments++
        return { data: 'ExpoPushToken[' + options.devicePushToken.data + ']' }
      },
    }
  if (name === '../../api/notifications')
    return {
      registerMobilePushDevice: async () => {
        backendEnrollments++
        return { id: 'device' }
      },
      unregisterMobilePushDevice: async () => null,
    }
  throw Error(name)
})
await rotations.registerCurrentPushDevice(false)
for (let i = 0; i < 8; i++) await rotations.registerRotatedPushDevice({ type: 'android', data: 'native-1' })
assert.equal(nativeReads, 1)
assert.equal(expoEnrollments, 1)
assert.equal(backendEnrollments, 1)
await Promise.all(
  Array.from({ length: 8 }, () => rotations.registerRotatedPushDevice({ type: 'android', data: 'native-2' })),
)
for (let i = 0; i < 8; i++) await rotations.registerRotatedPushDevice({ type: 'android', data: 'native-2' })
assert.equal(nativeReads, 1)
assert.equal(expoEnrollments, 2)
assert.equal(backendEnrollments, 2)
console.log('SURGE_SDK58_TOKEN_READ_EVENT_NO_RECURSION_GENUINE_ROTATION_ONCE=PASS')

const draftLoader = () =>
  loadSource('src/features/uploads/evidence-draft.ts', (name) => {
    assert.equal(name, 'expo-secure-store')
    return secure
  })
let drafts = await draftLoader()
const draftA = await drafts.beginEvidenceDraft('player-a', target.id, '', '')
const proofImage = {
  context_type: 'match_room',
  context_id: target.id,
  evidence_type: 'screenshot',
  mime_type: 'image/png',
  url: '/evidence/test',
  sha256: 'a'.repeat(64),
  byte_size: 100,
  file_name: 'test.png',
}
assert.equal(await drafts.saveEvidenceDraftImage(draftA.id, proofImage, () => true), true)
drafts = await draftLoader()
assert.equal((await drafts.readEvidenceDraft('player-a')).image.sha256, proofImage.sha256)
assert.equal(await drafts.readEvidenceDraft('player-b'), null)
assert.equal((await drafts.readEvidenceDraft('player-a')).id, draftA.id)
const draftB = await drafts.beginEvidenceDraft('player-b', target.id, 'optional score', '')
assert.equal(await drafts.saveEvidenceDraftImage(draftA.id, proofImage, () => true), false)
await drafts.clearEvidenceDraft(draftA.id)
assert.equal((await drafts.readEvidenceDraft('player-b')).id, draftB.id)
await drafts.clearOtherEvidenceDraft('player-a', () => false)
assert.equal((await drafts.readEvidenceDraft('player-b')).id, draftB.id)
await drafts.clearOtherEvidenceDraft('player-a', () => true)
assert.equal(await drafts.readEvidenceDraft('player-b'), null)
await drafts.beginEvidenceDraft('player-a', target.id, '', '')
const draftKey = 'skillsroom.result-evidence-draft.v1'
const expiredDraft = JSON.parse(storage.get(draftKey))
expiredDraft.at = Date.now() - 86400001
storage.set(draftKey, JSON.stringify(expiredDraft))
assert.equal(await drafts.readEvidenceDraft('player-a'), null)
assert.equal(storage.has(draftKey), false)
console.log('SURGE_EVIDENCE_DRAFT_RESTART_OWNER_STALE_CALLBACK_AND_EXPIRY=PASS')

let uploadToken = 'account-a',
  switchedAt = 'initiate',
  puts = 0,
  completions = 0
const uploads = await loadSource('src/api/uploads.ts', (name) => {
  if (name === 'expo-file-system/legacy')
    return {
      FileSystemUploadType: { BINARY_CONTENT: 0 },
      createUploadTask: () => ({ cancelAsync: async () => {}, uploadAsync: async () => {
        puts++
        if (switchedAt === 'put') uploadToken = 'account-b'
        return { status: 200 }
      } }),
    }
  if (name === '../config/env') return { env: { apiBaseUrl: 'http://127.0.0.1:4100' } }
  if (name === './session') return { getStoredTokens: async () => ({ accessToken: uploadToken }) }
  if (name === './client')
    return {
      ApiError: class extends Error {},
      sameSession: (a, b) => a === b,
      refreshAccessToken: async () => null,
      apiRequest: async (path, options) => {
        assert.equal(options.expectedAccessToken, 'account-a')
        if (uploadToken !== options.expectedAccessToken) throw Error('Account changed')
        if (path.endsWith('/complete')) {
          completions++
          return { evidence: proofImage }
        }
        if (switchedAt === 'initiate') uploadToken = 'account-b'
        return { upload: { id: target.id, upload_url: `/evidence/uploads/${target.id}/content` } }
      },
    }
  throw Error(name)
})
const uploadInput = {
  context_type: 'match_room',
  context_id: target.id,
  uri: 'file:///test.png',
  mime_type: 'image/png',
}
await assert.rejects(uploads.uploadEvidenceFile(uploadInput), /account changed/i)
assert.equal(puts, 0)
uploadToken = 'account-a'
switchedAt = 'put'
await assert.rejects(uploads.uploadEvidenceFile(uploadInput), /account changed/i)
assert.equal(puts, 1)
assert.equal(completions, 0)
uploadToken = 'account-a'
switchedAt = 'none'
assert.equal((await uploads.uploadEvidenceFile(uploadInput)).sha256, proofImage.sha256)
assert.equal(completions, 1)
console.log('SURGE_UPLOAD_CHAIN_ACCOUNT_PINNED_BEFORE_PUT_AND_COMPLETE=PASS')

const initialIntent = await loadSource('src/app/+native-intent.ts', (name) => {
  if (name === '../features/network/pending-target') return pending
  assert.equal(name, '../features/uploads/evidence-draft')
  return drafts
})
await drafts.beginEvidenceDraft('player-a', target.id, '', '')
assert.equal(await initialIntent.redirectSystemPath({ path: uri, initial: true }), '/')
assert.equal(await initialIntent.redirectSystemPath({ path: uri, initial: false }), uri)
await drafts.clearEvidenceDraft()
assert.equal(await initialIntent.redirectSystemPath({ path: uri, initial: true }), uri)
console.log('SURGE_PICKER_RESTART_SUPPRESSES_STICKY_INITIAL_INTENT_ONLY=PASS')
await pending.rememberTarget(uri, 'player-a')
await pending.clearPendingTarget(uri)
assert.equal(await initialIntent.redirectSystemPath({ path: uri, initial: true }), '/')
assert.equal(await initialIntent.redirectSystemPath({ path: uri, initial: false }), uri)
assert.equal(
  await initialIntent.redirectSystemPath({ path: 'skillsroom-surge://e5b-witness', initial: true }),
  'skillsroom-surge://e5b-witness',
)
console.log('SURGE_HANDLED_INITIAL_LINK_CANNOT_OVERRIDE_NEW_NATIVE_ROUTE=PASS')

// Concurrent notification and acceptance callbacks share one haptic budget.
let hapticNow = 10000,
  hapticPreference = 'on',
  pulses = 0
const hapticWaiters = []
let delayPreference = true
const urgency = await loadSource(
  'src/features/network/urgency.ts',
  (name) => {
    if (name === 'expo-secure-store')
      return {
        getItemAsync: async () =>
          delayPreference ? new Promise((resolve) => hapticWaiters.push(resolve)) : hapticPreference,
        setItemAsync: async (_key, value) => {
          hapticPreference = value
        },
      }
    if (name === 'expo-haptics')
      return {
        NotificationFeedbackType: { Success: 'success', Warning: 'warning' },
        notificationAsync: async () => {
          pulses++
        },
      }
    throw Error('Unexpected urgency import: ' + name)
  },
  {
    Date: class extends Date {
      static now() {
        return hapticNow
      }
    },
  },
)
const simultaneousHaptics = [urgency.rescueHaptic('offer'), urgency.rescueHaptic('accepted')]
await Promise.resolve()
for (const resolve of hapticWaiters) resolve('on')
await Promise.all(simultaneousHaptics)
assert.equal(pulses, 1, 'Concurrent preference reads must not permit duplicate urgency pulses')
delayPreference = false
hapticNow += 3001
await urgency.setHapticsEnabled(false)
await urgency.rescueHaptic('expired')
assert.equal(pulses, 1, 'Opt-out must suppress haptics')
await urgency.setHapticsEnabled(true)
await urgency.rescueHaptic('expired')
assert.equal(pulses, 2, 'A new pulse is allowed after the bound and explicit opt-in')
console.log('SURGE_CONCURRENT_HAPTIC_BUDGET_AND_PERSISTED_OPT_OUT=PASS')

// Reapplying prebuild must retain reboot rebasing on an existing receiver.
const widgetManifest = { application: [{ receiver: [] }] }
const widgetPluginModule = { exports: {} }
vm.runInNewContext(await readFile(new URL('plugins/withSurgeWidget.cjs', base), 'utf8'), {
  module: widgetPluginModule,
  require(name) {
    if (name === '@expo/config-plugins')
      return {
        withAndroidManifest(config, apply) {
          apply({ modResults: { manifest: widgetManifest } })
          return config
        },
        withMainApplication(config) {
          return config
        },
        withDangerousMod(config) {
          return config
        },
      }
    if (name === 'node:fs' || name === 'node:path') return {}
    throw Error('Unexpected config import: ' + name)
  },
})
widgetPluginModule.exports({})
widgetPluginModule.exports({})
assert.equal(
  widgetManifest['uses-permission'].filter((p) => p.$['android:name'] === 'android.permission.RECEIVE_BOOT_COMPLETED')
    .length,
  1,
)
const rebootReceiver = widgetManifest.application[0].receiver
assert.equal(rebootReceiver.length, 1)
assert.equal(rebootReceiver[0].$['android:exported'], 'false')
for (const name of [
  'android.appwidget.action.APPWIDGET_UPDATE',
  'android.intent.action.BOOT_COMPLETED',
  'android.intent.action.MY_PACKAGE_REPLACED',
])
  assert.equal(
    rebootReceiver[0]['intent-filter'].flatMap((f) => f.action).filter((a) => a.$['android:name'] === name).length,
    1,
  )
console.log('SURGE_WIDGET_BOOT_PACKAGE_REBASE_CONFIG_IDEMPOTENCY=PASS')

const releaseTargets = await loadSource('src/features/network/targets.ts', undefined, {
  process: { env: { EXPO_PUBLIC_SURGE_APP_SCHEME: 'skillsroom-surge-championship' } },
})
const releaseUri = releaseTargets.targetUri(target)
assert.ok(releaseUri.startsWith('skillsroom-surge-championship://target?'))
assert.equal(releaseTargets.parseSurgeTarget(releaseUri).id, target.id)
assert.throws(() => releaseTargets.parseSurgeTarget(uri))
console.log('RELEASE_SCHEME_ISOLATED_FROM_HISTORICAL_APPLICATIONS=PASS')

const deadlineCallbacks = []
let deadlineCleanups = 0
const bounded = await loadSource('src/api/client.ts', (name) => {
  if (name === '../config/env') return { env: { apiBaseUrl: 'https://release.invalid' } }
  if (name === './session') return {}
  throw Error(name)
}, {
  fetch: (_url, options) => new Promise((_resolve, reject) => {
    options.signal.addEventListener('abort', () => reject(Error('request aborted')))
    if (options.signal.aborted) reject(Error('request aborted'))
  }),
  setTimeout: (fn) => { deadlineCallbacks.push(fn); return deadlineCallbacks.length },
  clearTimeout: () => { deadlineCleanups++ },
})
const releaseStalledRequest = bounded.boundedApiFetch('https://release.invalid')
deadlineCallbacks.shift()()
await assert.rejects(releaseStalledRequest, /request aborted/)
const callerCancellation = new AbortController()
const cancelled = bounded.boundedApiFetch('https://release.invalid', { signal: callerCancellation.signal })
callerCancellation.abort()
await assert.rejects(cancelled, /request aborted/)
assert.equal(deadlineCleanups, 2)
console.log('RELEASE_API_TIMEOUT_AND_CALLER_CANCELLATION=PASS')

const uploadDeadlines=[]
let nativeCancellations=0, timedOutCompletions=0
const stalledUpload=await loadSource('src/api/uploads.ts',(name)=>{
  if(name==='expo-file-system/legacy')return {FileSystemUploadType:{BINARY_CONTENT:0},createUploadTask:()=>({uploadAsync:()=>new Promise(()=>{}),cancelAsync:async()=>{nativeCancellations++}})}
  if(name==='../config/env')return {env:{apiBaseUrl:'https://release.invalid'}}
  if(name==='./session')return {getStoredTokens:async()=>({accessToken:'one-session'})}
  if(name==='./client')return {ApiError:Error,sameSession:(a,b)=>a===b,apiRequest:async(path)=>{
    if(path==='/evidence/uploads')return {upload:{id:target.id,upload_url:`/evidence/uploads/${target.id}/content`}}
    timedOutCompletions++;return {}
  }}
  throw Error(name)
},{setTimeout:(fn)=>{uploadDeadlines.push(fn);return 1},clearTimeout:()=>{}})
const pendingUpload=stalledUpload.uploadEvidenceFile({context_type:'match_room',context_id:target.id,uri:'file:///fixture.png',mime_type:'image/png'})
for(let i=0;i<20&&!uploadDeadlines.length;i++)await Promise.resolve()
assert.equal(uploadDeadlines.length,1)
uploadDeadlines.shift()()
await assert.rejects(pendingUpload,/Upload timed out/)
assert.equal(nativeCancellations,1)
assert.equal(timedOutCompletions,0)
console.log('RELEASE_UPLOAD_DEADLINE_CANCELS_NATIVE_TASK_NO_AUTO_COMPLETE=PASS')
