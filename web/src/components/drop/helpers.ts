// Small decisions of the drop area that the page and its tests share.

// A text that is one http or https address is a link; anything else is a text. (The server judges again.)
export function asLink(text: string): string | null {
  const t = text.trim()
  if (t === '' || /\s/.test(t) || t.length > 2048 || !/^https?:\/\/[^/?#]/i.test(t)) return null
  try {
    const u = new URL(t)
    return (u.protocol === 'http:' || u.protocol === 'https:') && u.hostname !== '' ? t : null
  } catch {
    return null
  }
}

// An address safe to put in an anchor: http or https only, whatever the server held.
export function safeHref(url: string | undefined): string | null {
  return url && asLink(url) !== null ? url : null
}

// The pictures a file may be shown as (by the type of its bytes, as the server decides it may be inline).
export const SHOWN_TYPES = ['image/png', 'image/jpeg', 'image/gif', 'image/webp']
export const isShown = (type: string | undefined) => type !== undefined && SHOWN_TYPES.includes(type)

const DAY = 24 * 3_600_000

// Whether a new choice keeps items for less long than the old one (0 is never).
export const isShorter = (oldDays: number, newDays: number) => newDays !== 0 && (oldDays === 0 || newDays < oldDays)

// How many of the listed items a shorter expiry deletes at once. The server counts an unpinned item's days from when it was
// made or last unpinned, so that start is read back from the item (its expiry less the old days; with no expiry, when it was
// made). A longer choice, and never, delete nothing.
export function expiringNow(
  items: { pinned: boolean; expires: string | null; created: string }[],
  oldDays: number,
  newDays: number,
  now: number,
): number {
  if (!isShorter(oldDays, newDays)) return 0
  let n = 0
  for (const it of items) {
    if (it.pinned) continue
    const fresh = it.expires !== null && oldDays > 0 ? Date.parse(it.expires) - oldDays * DAY : Date.parse(it.created)
    if (fresh + newDays * DAY <= now) n++
  }
  return n
}

const pad = (n: number) => String(n).padStart(2, '0')

// The name of a pasted picture: browsers call every one "image.png".
export function pastedName(f: File, now = new Date()): string {
  const generic = /^image\.(png|jpe?g|gif|webp)$/i.test(f.name) || f.name === ''
  if (!generic) return f.name
  const ext = f.type.split('/')[1]?.replace('jpeg', 'jpg') || 'png'
  const stamp = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`
  return `pasted-${stamp}.${ext}`
}

// Whether a drag carries files (or anything to drop in), so that the page can show where to let go.
export function dragCarries(dt: DataTransfer | null): boolean {
  if (!dt) return false
  const types = Array.from(dt.types ?? [])
  return types.includes('Files') || types.includes('text/uri-list') || types.includes('text/plain')
}
