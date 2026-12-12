import { readEvidenceDraft } from '../features/uploads/evidence-draft'
import { wasHandledTarget } from '../features/network/pending-target'

export async function redirectSystemPath({ path, initial }: { path: string; initial: boolean }) {
  // Android may replay the Activity's old notification intent after a picker kills its process.
  // Auth bootstrap validates the persisted owner before the runtime bridge restores the room.
  if (initial && (await readEvidenceDraft().catch(() => null))) return '/'
  if (initial && (await wasHandledTarget(path))) return '/'
  return path
}
