import * as SecureStore from 'expo-secure-store'
import type { UploadedEvidence } from '../../api/uploads'

const key = 'skillsroom.result-evidence-draft.v1'
export type EvidenceDraft = {
  id: string
  owner: string
  roomId: string
  at: number
  score: string
  link: string
  image: UploadedEvidence | null
}
let queue: Promise<unknown> = Promise.resolve()
function serial<T>(work: () => Promise<T>) {
  const next = queue.then(work, work)
  queue = next.catch(() => {})
  return next
}
async function read() {
  try {
    const d = JSON.parse((await SecureStore.getItemAsync(key)) ?? 'null') as EvidenceDraft | null
    if (!d) return null
    if (
      typeof d.owner !== 'string' ||
      typeof d.id !== 'string' ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(d.roomId) ||
      !Number.isFinite(d.at) ||
      Date.now() - d.at > 86400000 ||
      d.at > Date.now() + 60000 ||
      typeof d.score !== 'string' ||
      d.score.length > 80 ||
      typeof d.link !== 'string' ||
      d.link.length > 500
    )
      throw Error('Invalid evidence draft')
    if (
      d.image &&
      (d.image.context_type !== 'match_room' ||
        d.image.context_id !== d.roomId ||
        d.image.evidence_type !== 'screenshot' ||
        !['image/png', 'image/jpeg', 'image/webp'].includes(d.image.mime_type))
    )
      throw Error('Unrelated evidence draft')
    return d
  } catch {
    await SecureStore.deleteItemAsync(key)
    return null
  }
}
export function readEvidenceDraft(owner?: string) {
  return serial(async () => {
    const draft = await read()
    if (draft && owner && draft.owner !== owner) {
      return null
    }
    return draft
  })
}
export function clearOtherEvidenceDraft(owner: string, isCurrentOwner: () => boolean) {
  return serial(async () => {
    const draft = await read()
    if (draft && draft.owner !== owner && isCurrentOwner()) await SecureStore.deleteItemAsync(key)
  })
}
export function beginEvidenceDraft(owner: string, roomId: string, score: string, link: string) {
  return serial(async () => {
    const draft: EvidenceDraft = {
      id: `${Date.now()}:${Math.random()}`,
      owner,
      roomId,
      at: Date.now(),
      score,
      link,
      image: null,
    }
    await SecureStore.setItemAsync(key, JSON.stringify(draft))
    return draft
  })
}
export function saveEvidenceDraftImage(id: string, image: UploadedEvidence, isCurrentOwner: () => boolean) {
  return serial(async () => {
    const draft = await read()
    if (
      !draft ||
      draft.id !== id ||
      !isCurrentOwner() ||
      image.context_id !== draft.roomId ||
      image.context_type !== 'match_room'
    )
      return false
    await SecureStore.setItemAsync(key, JSON.stringify({ ...draft, image }))
    return true
  })
}
export function clearEvidenceDraft(expectedId?: string) {
  return serial(async () => {
    if (!expectedId || (await read())?.id === expectedId) await SecureStore.deleteItemAsync(key)
  })
}
