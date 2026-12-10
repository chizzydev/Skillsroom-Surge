import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import vm from 'node:vm'
import ts from 'typescript'
import { payoutRecipient } from '../src/features/surge/payout-recipient.ts'
import { surgeRulesets } from '../src/features/surge/catalog.ts'
import { interruptedWalletHandoff } from '../src/features/surge/wallet-handoff-state.ts'

const handoff = { userId: 'player-a', operation: 'connect', startedAt: 1000 }
assert.deepEqual(interruptedWalletHandoff(JSON.stringify(handoff), 'player-a', 2000), handoff)
assert.equal(interruptedWalletHandoff(JSON.stringify(handoff), 'player-b', 2000), null)
assert.equal(interruptedWalletHandoff(JSON.stringify(handoff), 'player-a', 100), null)
assert.equal(interruptedWalletHandoff(JSON.stringify(handoff), 'player-a', 901001), null)
for (const raw of [null, '{broken', '{}', 'null', JSON.stringify({ ...handoff, operation: 'paid' })]) {
  assert.equal(interruptedWalletHandoff(raw, 'player-a', 2000), null)
}

const secureStorage = new Map()
const handoffExports = {}
const handoffSource = await readFile(new URL('../src/features/surge/wallet-handoff.ts', import.meta.url), 'utf8')
vm.runInNewContext(
  ts.transpileModule(handoffSource, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText,
  {
    exports: handoffExports,
    require: (specifier) => {
      if (specifier === './wallet-handoff-state') return { interruptedWalletHandoff }
      assert.equal(specifier, 'expo-secure-store')
      return {
        getItemAsync: async (key) => secureStorage.get(key) ?? null,
        setItemAsync: async (key, value) => {
          secureStorage.set(key, value)
        },
        deleteItemAsync: async (key) => {
          secureStorage.delete(key)
        },
      }
    },
  },
)
const interruptedRecord = await handoffExports.beginWalletHandoff('player-a', 'connect')
assert.deepEqual(Object.keys(JSON.parse(interruptedRecord)).sort(), ['operation', 'requestId', 'startedAt', 'userId'])
assert.equal((await handoffExports.consumeInterruptedWalletHandoff('player-a')).operation, 'connect')

const operationExports = {}
const lifecycle = []
let failProtection = false
const operationSource = await readFile(new URL('../src/features/surge/wallet-operation.ts', import.meta.url), 'utf8')
vm.runInNewContext(
  ts.transpileModule(operationSource, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText,
  {
    exports: operationExports,
    require: (specifier) => {
      if (specifier === './wallet-handoff')
        return {
          beginWalletHandoff: async () => {
            lifecycle.push('persist')
            return 'record'
          },
          finishWalletHandoff: async () => {
            lifecycle.push('clear')
          },
        }
      assert.equal(specifier, './wallet-session')
      return {
        beginWalletSession: async () => {
          lifecycle.push('protect')
          if (failProtection) throw new Error('protection unavailable')
        },
        endWalletSession: async () => {
          lifecycle.push('stop')
        },
      }
    },
  },
)
assert.equal(
  await operationExports.runWalletOperation('player-a', 'connect', async () => {
    lifecycle.push('wallet')
    return 'selected'
  }),
  'selected',
)
assert.deepEqual(lifecycle, ['persist', 'protect', 'wallet', 'stop', 'clear'])
lifecycle.length = 0
await assert.rejects(
  operationExports.runWalletOperation('player-a', 'connect', async () => {
    lifecycle.push('wallet')
    throw new Error('cancelled')
  }),
  /cancelled/,
)
assert.deepEqual(lifecycle, ['persist', 'protect', 'wallet', 'stop', 'clear'])
lifecycle.length = 0
failProtection = true
await assert.rejects(
  operationExports.runWalletOperation('player-a', 'connect', async () => {
    lifecycle.push('wallet')
  }),
  /protection unavailable/,
)
assert.deepEqual(lifecycle, ['persist', 'protect', 'clear'])

const nativeExports = {}
const nativeModules = {}
const nativeSource = await readFile(new URL('../src/features/surge/wallet-session.ts', import.meta.url), 'utf8')
vm.runInNewContext(
  ts.transpileModule(nativeSource, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText,
  {
    exports: nativeExports,
    require: (specifier) => {
      assert.equal(specifier, 'react-native')
      return { NativeModules: nativeModules }
    },
  },
)
await assert.rejects(nativeExports.beginWalletSession(), /unavailable in this build/)
await nativeExports.endWalletSession()
let nativeCalls = 0
nativeModules.SurgeWalletSession = {
  begin: async () => {
    nativeCalls++
  },
  end: async () => {
    nativeCalls++
  },
}
await nativeExports.beginWalletSession()
await nativeExports.endWalletSession()
assert.equal(nativeCalls, 2)
assert.equal(await handoffExports.consumeInterruptedWalletHandoff('player-a'), null)
const completedRecord = await handoffExports.beginWalletHandoff('player-a', 'disconnect')
await handoffExports.finishWalletHandoff(completedRecord)
assert.equal(await handoffExports.consumeInterruptedWalletHandoff('player-a'), null)
await handoffExports.beginWalletHandoff('player-a', 'connect')
assert.equal(await handoffExports.consumeInterruptedWalletHandoff('player-b'), null)
assert.equal(secureStorage.size, 0)
const oldRecord = await handoffExports.beginWalletHandoff('player-a', 'connect')
await handoffExports.beginWalletHandoff('player-a', 'connect')
await handoffExports.finishWalletHandoff(oldRecord)
assert.equal((await handoffExports.consumeInterruptedWalletHandoff('player-a')).operation, 'connect')

const catalog = {
  games: [{ id: 'game-a', slug: 'free-fire', name: 'Free Fire' }],
  rulesets: [
    { slug: 'standard', game_id: 'game-a', title: 'Standard match' },
    { slug: 'wrong-game', game_id: 'game-b', title: 'Other game' },
  ],
}
assert.deepEqual(surgeRulesets(catalog, 'free-fire'), [{ slug: 'standard', name: 'Standard match' }])
assert.deepEqual(surgeRulesets(catalog, 'missing'), [])
assert.deepEqual(surgeRulesets(undefined, 'free-fire'), [])

const walletA = '11111111111111111111111111111111'
const walletB = 'So11111111111111111111111111111111111111112'
const input = { selectedAddress: walletA, chain: 'solana:devnet', status: 'quoted' }
assert.equal(payoutRecipient(input), walletA)
assert.throws(() => payoutRecipient({ ...input, selectedAddress: null }), /Connect/)
assert.throws(() => payoutRecipient({ ...input, selectedAddress: 'not-an-address' }))
for (const chain of [null, 'solana:mainnet', 'solana:testnet']) {
  assert.throws(() => payoutRecipient({ ...input, chain }), /devnet/)
}
for (const status of ['pending_quote', 'paid', 'cancelled', 'unknown']) {
  assert.throws(() => payoutRecipient({ ...input, status }), /locked/)
}
assert.throws(() => payoutRecipient({ ...input, boundAddress: walletB }), /another wallet/)
assert.throws(() => payoutRecipient({ ...input, status: 'payout_pending' }), /no bound wallet/)
assert.equal(payoutRecipient({ ...input, status: 'payout_pending', boundAddress: walletA }), walletA)
assert.throws(() => payoutRecipient({ ...input, status: 'payout_pending', boundAddress: walletB }), /another wallet/)
// Simulates an account switch after the button was rendered: use the current selection.
assert.equal(payoutRecipient({ ...input, selectedAddress: walletB }), walletB)

// Exercise the actual TypeScript API exports with only the shared authenticated transport replaced.
const calls = []
const source = await readFile(new URL('../src/api/surge.ts', import.meta.url), 'utf8')
const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText
const exports = {}
vm.runInNewContext(compiled, {
  exports,
  require: (specifier) => {
    assert.equal(specifier, './client')
    return {
      apiRequest: async (path, options) => {
        calls.push(structuredClone({ path, options }))
        return { test: true }
      },
    }
  },
})
const ready = {
  game_slug: 'free-fire',
  platform: 'Mobile',
  region: 'Nigeria',
  skill_level: 'competitive',
  duration_minutes: 15,
}
await exports.getSurgeMe()
await exports.setReadyNow(ready)
await exports.cancelReadyNow()
await exports.dispatchChallengeSurge('challenge/a?b')
await exports.viewSurgeOffer('offer/a')
await exports.rejectSurgeOffer('offer/a')
await exports.acceptSurgeOffer('offer/a')
await exports.quoteSurgeRewardEntitlement('reward/a')
await exports.payoutSurgeRewardEntitlement('reward/a', walletA)
assert.equal(calls[0].path, '/surge/me')
assert.deepEqual(calls[1], { path: '/surge/ready', options: { method: 'POST', body: ready } })
assert.equal(calls[2].path, '/surge/ready/cancel')
assert.equal(calls[3].path, '/surge/challenges/challenge%2Fa%3Fb/dispatch')
assert.equal(calls[4].path, '/surge/offers/offer%2Fa/view')
assert.equal(calls[5].path, '/surge/offers/offer%2Fa/reject')
assert.equal(calls[6].path, '/surge/offers/offer%2Fa/accept')
assert.equal(calls[7].path, '/surge/reward-entitlements/reward%2Fa/quote')
assert.equal(calls[8].path, '/surge/reward-entitlements/reward%2Fa/payout')
assert.equal(calls[8].options.body.wallet_address, walletA)
assert.deepEqual(Object.keys(calls[8].options.body), ['wallet_address'])
for (const call of calls) assert.notEqual(call.options?.auth, false)
console.log('SURGE_MWA_RECIPIENT_GUARDS=PASS')
console.log('SURGE_AUTHENTICATED_API_CONTRACTS=PASS_9_ENDPOINTS')
console.log('SURGE_RAW_API_CATALOG=PASS')
console.log('SURGE_PROCESS_DEATH_HANDOFF_VALIDATION=PASS')
console.log('SURGE_NATIVE_PROTECTION_ORDER_AND_CLEANUP=PASS')
