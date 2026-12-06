// The checks of a picture before it is sent (docs/api.md, "Images"): PNG, JPEG, WebP or GIF, at most 1 MB, never SVG.
// The server judges the bytes again; this only spares a person the wait, with the words of the server's own errors.

import { apiErrorText } from '@/i18n/apiErrors'
import { formatBytes } from '@/lib/bytes'

export const IMAGE_MAX_BYTES = 1 << 20
export const IMAGE_ACCEPT = 'image/png,image/jpeg,image/webp,image/gif'

const BY_EXTENSION: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  gif: 'image/gif',
}
const TYPES = new Set(Object.values(BY_EXTENSION))

// What the file is by its type, else (a system that does not name WebP, say) by its extension.
const typeOf = (f: File) => f.type || BY_EXTENSION[f.name.split('.').pop()?.toLowerCase() ?? ''] || ''

// The sentence to show for a file that will not be sent, or null when it may go.
export function imageProblem(f: File): string | null {
  if (!TYPES.has(typeOf(f))) return apiErrorText('image_type', {}) ?? ''
  if (f.size > IMAGE_MAX_BYTES) return apiErrorText('image_too_large', { limit: formatBytes(IMAGE_MAX_BYTES) }) ?? ''
  return null
}
