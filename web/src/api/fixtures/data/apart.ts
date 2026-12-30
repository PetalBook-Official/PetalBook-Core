// A space whose attachments are on the server's disk, as the mock plays it (docs/api.md, "Attachments on the server's
// disk"): connecting or moving it needs the person's word that they stay, and a repository connected for them later gets
// them by itself.

import { Refusal } from '../kit.ts'
import type { AssetMove } from '../../types.ts'
import type { SpaceData } from './model.ts'

export function stayRefusal(space: SpaceData | undefined, body: unknown): Refusal | null {
  const held = space?.apart
  if (
    !held ||
    held.files === 0 ||
    held.attachments === 'move' ||
    (body as { attachments?: unknown } | undefined)?.attachments === 'stay'
  )
    return null
  return new Refusal(409, 'attachments_stay', 'the space has attachments on the server, which stay there', {
    files: held.files,
    bytes: held.bytes,
  })
}

// The move into an attachment repository, begun: of the files on the disk, or of the one a space has in its own files.
export const movingIn = (space: SpaceData): AssetMove => ({
  direction: 'in',
  state: 'copying',
  files: space.apart?.files ?? 1,
  filesDone: 0,
  bytes: space.apart?.bytes ?? 3,
  bytesDone: 0,
  error: '',
})
