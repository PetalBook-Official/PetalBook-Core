// Where a space's attachments are (docs/api.md, "Attachments on the server's disk"), and what follows from it.

import { ApiError } from '@/api/client'

// The word as the server says it, or 'other' for one this page does not know. Nothing said: files of the space.
export function placeOf(assets: string | undefined): 'space' | 'repository' | 'bucket' | 'disk' | 'other' {
  if (assets === undefined) return 'space'
  return assets === 'space' || assets === 'repository' || assets === 'bucket' || assets === 'disk' ? assets : 'other'
}

// Whether a removed file stays in the history of a repository. Where it does not (the server's disk, the bucket, or a
// place this page does not know) it is deleted for good after 30 days, and that is said before it is removed. The same
// goes for files that were removed there before the attachments moved to a repository (`removedBytes`): they did not
// follow.
export const keptInHistory = (storage: { assets?: string; removedBytes?: number } | undefined) =>
  !storage?.removedBytes && ['space', 'repository'].includes(placeOf(storage?.assets))

export interface StayingFiles {
  files: number
  bytes: number
}

// The refusal that asks for the person's word: the space has attachments on the server, which stay there.
export function attachmentsStay(e: unknown): StayingFiles | null {
  if (!(e instanceof ApiError) || e.code !== 'attachments_stay') return null
  const b = (e.body ?? {}) as { files?: unknown; bytes?: unknown }
  return { files: typeof b.files === 'number' ? b.files : 0, bytes: typeof b.bytes === 'number' ? b.bytes : 0 }
}
