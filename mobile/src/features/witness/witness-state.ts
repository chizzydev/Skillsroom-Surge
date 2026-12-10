// Pure state machine. Only completed, non-secret proof metadata crosses launches.
export const MESSAGE_ID = 'skillsroom-surge/E5B-R1A/wallet-proof/v1'
export const WITNESS_MESSAGE = 'Skillsroom Surge E5B-R1A wallet witness\nmessage-id=' + MESSAGE_ID + '\nThis message proves wallet control only. It authorizes no transaction.'

type Completion = {
  processId: string
  session: number
  publicKeyPreview: string
  messageId: typeof MESSAGE_ID
  signatureDigest: string
}
export type WitnessMetadata = {
  version: 1
  lastProcessId: string
  launchCount: number
  sessionCount: number
  relaunchCount: number
  completion: Completion | null
}
export type WitnessState = {
  metadata: WitnessMetadata
  phase: 'idle' | 'connected' | 'signed' | 'disconnected'
  publicKey: string | null
  publicKeyPreview: string | null
  signatureDigest: string | null
  relaunch: boolean
}
export type WitnessEvent =
  | { type: 'begin' }
  | { type: 'connected'; publicKey: string }
  | { type: 'signed'; signatureDigest: string }
  | { type: 'disconnected' }

export function truncateKey(value: string) {
  return value.slice(0, 8) + '…' + value.slice(-8)
}

export function readMetadata(value: unknown): WitnessMetadata | null {
  if (!value || typeof value !== 'object') return null
  const m = value as WitnessMetadata
  if (m.version !== 1 || typeof m.lastProcessId !== 'string' || !m.lastProcessId ||
      ![m.launchCount, m.sessionCount, m.relaunchCount].every(n => Number.isSafeInteger(n) && n >= 0) ||
      m.launchCount < 1 || m.relaunchCount >= m.launchCount) return null
  let completion: Completion | null = null
  if (m.completion !== null) {
    const c = m.completion
    if (!c || typeof c.processId !== 'string' || !c.processId || c.messageId !== MESSAGE_ID ||
        !Number.isSafeInteger(c.session) || c.session < 1 || c.session !== m.sessionCount ||
        typeof c.publicKeyPreview !== 'string' || !/^[1-9A-HJ-NP-Za-km-z]{8}…[1-9A-HJ-NP-Za-km-z]{8}$/.test(c.publicKeyPreview) ||
        typeof c.signatureDigest !== 'string' || !/^[a-f0-9]{64}$/.test(c.signatureDigest)) return null
    completion = { processId: c.processId, session: c.session, publicKeyPreview: c.publicKeyPreview,
      messageId: MESSAGE_ID, signatureDigest: c.signatureDigest }
  }
  // Explicit whitelist; never retain arbitrary fields from storage or wallet responses.
  return { version: 1, lastProcessId: m.lastProcessId, launchCount: m.launchCount,
    sessionCount: m.sessionCount, relaunchCount: m.relaunchCount, completion }
}

export function launchWitness(value: unknown, processId: string): WitnessState {
  if (!processId) throw new Error('Native Android process identity is unavailable; cold launch proof is blocked.')
  const previous = readMetadata(value)
  if (value != null && !previous) throw new Error('Witness metadata is invalid. Clear witness metadata and repeat the proof.')
  const cold = previous?.lastProcessId !== processId
  const completion = previous?.completion ?? null
  const relaunch = completion !== null && completion.processId !== processId
  const metadata: WitnessMetadata = {
    version: 1, lastProcessId: processId,
    launchCount: (previous?.launchCount ?? 0) + (cold ? 1 : 0),
    sessionCount: previous?.sessionCount ?? 0,
    relaunchCount: (previous?.relaunchCount ?? 0) + (cold && relaunch ? 1 : 0),
    completion,
  }
  return { metadata, phase: completion ? 'disconnected' : 'idle', publicKey: null,
    publicKeyPreview: completion?.publicKeyPreview ?? null,
    signatureDigest: completion?.signatureDigest ?? null, relaunch }
}

export function transitionWitness(state: WitnessState, event: WitnessEvent): WitnessState {
  switch (event.type) {
    case 'begin':
      return { ...state, phase: 'idle', publicKey: null, publicKeyPreview: null,
        signatureDigest: null, relaunch: false,
        metadata: { ...state.metadata, sessionCount: state.metadata.sessionCount + 1, completion: null, relaunchCount: 0 } }
    case 'connected':
      if (state.phase !== 'idle' || state.metadata.sessionCount < 1 ||
          !/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(event.publicKey)) throw new Error('A fresh wallet authorization is required.')
      return { ...state, phase: 'connected', publicKey: event.publicKey, publicKeyPreview: truncateKey(event.publicKey) }
    case 'signed':
      if (state.phase !== 'connected' || !state.publicKey || !/^[a-f0-9]{64}$/.test(event.signatureDigest)) {
        throw new Error('Connect and verify the wallet signature before advancing.')
      }
      return { ...state, phase: 'signed', signatureDigest: event.signatureDigest }
    case 'disconnected':
      if (state.phase !== 'signed' || !state.publicKeyPreview || !state.signatureDigest) {
        throw new Error('Connect and sign before completing deauthorization.')
      }
      return { ...state, phase: 'disconnected', publicKey: null, metadata: { ...state.metadata,
        completion: { processId: state.metadata.lastProcessId, session: state.metadata.sessionCount,
          publicKeyPreview: state.publicKeyPreview, messageId: MESSAGE_ID, signatureDigest: state.signatureDigest } } }
  }
}

export function witnessTokens(state: WitnessState): string[] {
  return [
    'E5B_CONNECT=' + (state.phase !== 'idle' ? 'PASS' : 'PENDING'),
    'E5B_SIGN=' + (['signed', 'disconnected'].includes(state.phase) ? 'PASS' : 'PENDING'),
    'E5B_DISCONNECT=' + (state.phase === 'disconnected' ? 'PASS' : 'PENDING'),
    'E5B_RELAUNCH=' + (state.relaunch ? 'PASS' : 'PENDING'),
  ]
}

// MWA specifies message || 64-byte Ed25519 signature. Some compatible wallet paths return
// the bare 64-byte signature. Accept either representation, then require the caller to
// cryptographically verify the extracted signature against the exact witness message.
export function extractWitnessSignature(signedPayload: Uint8Array, message: Uint8Array): Uint8Array {
  if (!(signedPayload instanceof Uint8Array)) {
    throw new Error('Wallet returned an invalid signed payload or changed the witness message.')
  }

  if (signedPayload.length === 64) return signedPayload.slice()

  if (signedPayload.length === message.length + 64 &&
      message.every((byte, index) => signedPayload[index] === byte)) {
    return signedPayload.slice(message.length)
  }

  throw new Error('Wallet returned an invalid signed payload or changed the witness message.')
}
