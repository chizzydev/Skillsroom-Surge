export type SurgeTarget = {
  kind: 'offer' | 'shortage' | 'room'
  id: string
  expiresAt: string
  environment: 'devnet'
  version: '1'
}
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
export const targetScheme = typeof process !== 'undefined' && process.env.EXPO_PUBLIC_SURGE_APP_SCHEME === 'skillsroom-surge-championship'
  ? 'skillsroom-surge-championship' : 'skillsroom-surge'
export function parseSurgeTarget(input: string, now = Date.now(), allowExpired = false): SurgeTarget {
  if (input.length > 700) throw new Error('This rescue code is too long.')
  let url: URL
  try {
    url = new URL(input)
  } catch {
    throw new Error('This is not a Skillsroom rescue code.')
  }
  if (
    url.protocol !== `${targetScheme}:` ||
    url.hostname !== 'target' ||
    !['', '/'].includes(url.pathname) ||
    url.username ||
    url.password ||
    url.hash
  )
    throw new Error('Only Skillsroom rescue codes can be opened here.')
  const allowed = ['kind', 'id', 'expires', 'environment', 'version']
  for (const key of url.searchParams.keys())
    if (!allowed.includes(key) || url.searchParams.getAll(key).length !== 1)
      throw new Error('This rescue code has unsupported fields.')
  const kind = url.searchParams.get('kind'),
    id = url.searchParams.get('id') ?? '',
    expiresAt = url.searchParams.get('expires') ?? ''
  if (
    !['offer', 'shortage', 'room'].includes(kind ?? '') ||
    !uuid.test(id) ||
    url.searchParams.get('environment') !== 'devnet' ||
    url.searchParams.get('version') !== '1'
  )
    throw new Error('This rescue code is unsupported.')
  const expires = Date.parse(expiresAt)
  if (!Number.isFinite(expires) || (expires <= now && !allowExpired))
    throw new Error('This rescue code has expired. Open Radar for current opportunities.')
  if (expires > now + 24 * 60 * 60 * 1000) throw new Error('This rescue code has an invalid expiry.')
  return { kind: kind as SurgeTarget['kind'], id, expiresAt, environment: 'devnet', version: '1' }
}
export function targetUri(target: SurgeTarget) {
  return `${targetScheme}://target?kind=${target.kind}&id=${encodeURIComponent(target.id)}&expires=${encodeURIComponent(target.expiresAt)}&environment=devnet&version=1`
}

export function targetFromNotification(data: Record<string, unknown>, now = Date.now()) {
  const metadata = (data.metadata && typeof data.metadata === 'object' ? data.metadata : data) as Record<
    string,
    unknown
  >
  if (typeof metadata.offer_id !== 'string' || typeof metadata.expires_at !== 'string') return null
  if (metadata.environment !== 'devnet' || metadata.version !== 1) throw Error('Unsupported notification environment or version.')
  const uri = targetUri({
    kind: 'offer',
    id: metadata.offer_id,
    expiresAt: metadata.expires_at,
    environment: 'devnet',
    version: '1',
  })
  parseSurgeTarget(uri, now, true)
  return uri
}
