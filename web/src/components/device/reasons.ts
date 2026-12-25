import { tk } from '@/i18n/kept'
import { formatBytes } from '@/lib/bytes'
import type { Copy, DeviceItem } from '@/lib/deviceCopies'

const isStuck = (x: DeviceItem) => !!x.held || x.kind === 'unreadable'

/** Why the server does not have it, for an item that does not go by itself; '' for the others. */
export function whyHeld({ held, kind, limit }: DeviceItem): string {
  const { why } = tk
  if (kind === 'unreadable') return why.unreadable
  switch (held) {
    case undefined:
    case '':
      return ''
    case 'too_large':
      return limit ? why.tooLarge(formatBytes(limit)) : why.tooLargeUnknown
    case 'name':
      return why.name
    case 'not_a_page':
      return why.notAPage
    case 'not_an_ordinary_file':
      return why.notAFile
    case 'with_a_held_file':
      return why.withHeld
    default:
      return why.refused
  }
}

/** Why changes of a space do not go by themselves; '' when they do. `stays`: why it could not be handed back. */
export function reasonOf(copy: Copy, items: readonly DeviceItem[], stays: string | undefined): string {
  const stuck = items.filter(isStuck)
  const n = Math.max(stuck.length, copy.held)
  if (n > 1) return tk.why.several(n)
  if (n === 1) return stuck[0] ? whyHeld(stuck[0]) : tk.why.refused
  if (copy.state === 'readonly' && copy.unsent > 0) return tk.why.readonly
  return stays === 'window' ? tk.why.window : ''
}

/** The name of a page or file by where it is. */
export const nameAt = (path: string | undefined): string =>
  path ? path.slice(path.lastIndexOf('/') + 1).replace(/\.md$/i, '') : tk.list.unnamed
