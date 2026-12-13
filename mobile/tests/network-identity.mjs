import assert from 'node:assert/strict'
import vm from 'node:vm'
import { readFile } from 'node:fs/promises'
import ts from 'typescript'

const source = await readFile(new URL('../src/features/surge/verified-wallet.ts', import.meta.url), 'utf8')
function harness(disconnectAction) {
  const storage = new Map(),
    calls = [],
    exports = {}
  let loseResponse = true,
    challengeCount = 0,
    signCount = 0
  const secure = {
    getItemAsync: async (key) => storage.get(key) ?? null,
    setItemAsync: async (key, value) => storage.set(key, value),
    deleteItemAsync: async (key) => storage.delete(key),
  }
  const apiRequest = async (path, options) => {
    calls.push({ path, options })
    if (path.endsWith('/authorization')) return { authorizations: [] }
    if (path.endsWith('/challenge'))
      return {
        id: `nonce-${++challengeCount}`,
        message: 'server-owned domain and nonce',
        expires_at: new Date(Date.now() + 300000).toISOString(),
        recovery_token: 'opaque capability',
      }
    if (path.endsWith('/verify')) {
      if (loseResponse) {
        loseResponse = false
        throw new Error('Response lost after server commit')
      }
      return {
        authorization_id: 'same-logical-grant',
        identity_id: 'linked-account',
        wallet_address: 'wallet-a',
        chain: 'solana:devnet',
        expires_at: new Date(Date.now() + 3600000).toISOString(),
      }
    }
    if (path.endsWith('/disconnect')) return disconnectAction ? disconnectAction() : { revoked_count: 1 }
    throw new Error(`Unexpected endpoint ${path}`)
  }
  const context = {
    exports,
    TextEncoder,
    Date,
    require: (name) => {
      if (name === 'expo-secure-store') return secure
      if (name === '@solana/kit')
        return { getBase64Decoder: () => ({ decode: (bytes) => Buffer.from(bytes).toString('base64') }) }
      assert.equal(name, '../../api/client')
      return { apiRequest }
    },
  }
  const load = () => {
    const moduleExports = {}
    vm.runInNewContext(ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText, {
      ...context,
      exports: moduleExports,
    })
    return moduleExports
  }
  const input = {
    userId: 'skillsroom-account-a',
    address: 'wallet-a',
    chain: 'solana:devnet',
    sign: async () => {
      signCount++
      return new Uint8Array(64).fill(7)
    },
  }
  return {
    load,
    input,
    calls,
    storage,
    get challengeCount() {
      return challengeCount
    },
    get signCount() {
      return signCount
    },
  }
}
const h = harness()
await assert.rejects(h.load().verifySelectedWallet(h.input), /Response lost/)
assert.equal(h.signCount, 1)
assert.equal(h.storage.size, 1)
const recovered = await h.load().verifySelectedWallet(h.input)
assert.equal(recovered.authorization_id, 'same-logical-grant')
assert.equal(h.signCount, 1)
assert.equal(h.challengeCount, 1)
assert.equal(h.storage.size, 0)
const verifies = h.calls.filter((c) => c.path.endsWith('/verify'))
assert.deepEqual(structuredClone(verifies[0].options.body), structuredClone(verifies[1].options.body))
await h.load().disconnectVerifiedWallet()
assert.equal(h.storage.size, 0)
const switched = harness()
await assert.rejects(switched.load().verifySelectedWallet(switched.input))
await switched.load().verifySelectedWallet({ ...switched.input, userId: 'skillsroom-account-b' })
assert.equal(switched.challengeCount, 2)
assert.equal(switched.signCount, 2)
console.log('NETWORK_WALLET_SECURE_LOST_RESPONSE_RECOVERY=PASS')
console.log('NETWORK_WALLET_ACCOUNT_SWITCH_AND_DISCONNECT=PASS')
let completeRevocation
const revoking = harness(() => new Promise((resolve) => { completeRevocation = resolve }))
const proofKey = 'skillsroom.network.wallet-proof.v1'
revoking.storage.set(proofKey, 'previous-owner-proof')
const pendingRevocation = revoking.load().disconnectVerifiedWallet()
await new Promise((resolve) => setImmediate(resolve))
revoking.storage.set(proofKey, 'newer-owner-proof')
completeRevocation({ revoked_count: 1 })
await pendingRevocation
assert.equal(revoking.storage.get(proofKey), 'newer-owner-proof')
const failedRevocation = harness(async () => { throw new Error('server offline') })
failedRevocation.storage.set(proofKey, 'stale-proof')
await assert.rejects(failedRevocation.load().disconnectVerifiedWallet(), /server offline/)
assert.equal(failedRevocation.storage.has(proofKey), false)
console.log('NETWORK_WALLET_REVOCATION_FAILURE_AND_NEWER_OWNER_PROOF_FENCE=PASS')
