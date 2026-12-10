import assert from 'node:assert/strict'
import { extractWitnessSignature } from '../src/features/witness/witness-state.ts'

const message = Uint8Array.from([1, 2, 3, 4, 5, 250])
const signature = Uint8Array.from({ length: 64 }, (_, index) => (index * 29 + 7) & 0xff)

const bare = extractWitnessSignature(signature, message)
assert.deepEqual([...bare], [...signature], 'bare 64-byte signature must be accepted')
assert.notEqual(bare, signature, 'extractor must return a copy for a bare signature')

const canonical = new Uint8Array(message.length + signature.length)
canonical.set(message, 0)
canonical.set(signature, message.length)
assert.deepEqual(
  [...extractWitnessSignature(canonical, message)],
  [...signature],
  'canonical MWA message||signature payload must return trailing signature',
)

const changedMessage = canonical.slice()
changedMessage[0] ^= 0xff
assert.throws(
  () => extractWitnessSignature(changedMessage, message),
  /invalid signed payload|changed the witness message/i,
  'changed message prefix must fail closed',
)

for (const length of [0, 1, 63, 65, message.length + 63, message.length + 65]) {
  assert.throws(
    () => extractWitnessSignature(new Uint8Array(length), message),
    /invalid signed payload|changed the witness message/i,
    `malformed signed payload length ${length} must fail closed`,
  )
}

console.log('E5B_SIGN_PAYLOAD_BARE_64=PASS')
console.log('E5B_SIGN_PAYLOAD_CANONICAL_MESSAGE_PLUS_64=PASS')
console.log('E5B_SIGN_PAYLOAD_CHANGED_MESSAGE_REJECTED=PASS')
console.log('E5B_SIGN_PAYLOAD_MALFORMED_LENGTHS_REJECTED=PASS')
console.log('E5B_SIGN_PAYLOAD_COMPAT_TEST=PASS')
