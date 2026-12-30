// A space whose attachments are on the server's disk, as the mock plays it (docs/api.md, "Attachments on the server's
// disk"): connecting or moving it needs the person's word that they stay.

import { Refusal } from '../kit.ts'
import type { SpaceData } from './model.ts'

export function stayRefusal(space: SpaceData | undefined, body: unknown): Refusal | null {
  const held = space?.apart
  if (!held || held.files === 0 || (body as { attachments?: unknown } | undefined)?.attachments === 'stay') return null
  return new Refusal(409, 'attachments_stay', 'the space has attachments on the server, which stay there', { ...held })
}
