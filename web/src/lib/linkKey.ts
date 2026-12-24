// The key of a link, after the `#` of `/l/{link}#{key}` (docs/api.md, "Sharing one page, and links"). It goes into the
// body of one request and nowhere else: no query, no title, no return address, no log. Only while the person is away
// from the link's page to sign in does it wait in this device's session storage, for an hour at most, and it is taken
// out again when the link is opened.

const KEY = 'pb.link'
const TARGET = 'pb.link.page:'
export const KEY_WAITS_MS = 3600_000

interface Waiting {
  link: string
  key: string
  at: number
}

const storage = (): Storage | null => {
  try {
    return window.sessionStorage
  } catch {
    return null
  }
}

function waiting(): Waiting | null {
  try {
    const v = JSON.parse(storage()?.getItem(KEY) ?? 'null') as Waiting | null
    return v && typeof v.key === 'string' ? v : null
  } catch {
    return null
  }
}

// What the address has after the `#`; else what waited here for this link.
export function linkKey(link: string, now = Date.now()): string {
  const hash = typeof window === 'undefined' ? '' : window.location.hash.replace(/^#/, '')
  if (hash) return hash
  const v = waiting()
  return v && v.link === link && now - v.at < KEY_WAITS_MS ? v.key : ''
}

export function keepLinkKey(link: string, key: string, now = Date.now()): void {
  if (!key) return
  try {
    storage()?.setItem(KEY, JSON.stringify({ link, key, at: now } satisfies Waiting))
  } catch {
    // Without storage the page asks for the link again after the sign-in.
  }
}

export const dropLinkKey = (): void => storage()?.removeItem(KEY)

// Which page a link led to, which is no secret: the link's page reads it again where the address has lost its key (after
// a sign-in), without opening the link a second time.
export function keepLinkTarget(link: string, space: string, page: string): void {
  try {
    storage()?.setItem(TARGET + link, JSON.stringify([space, page]))
  } catch {
    // Nothing to do without storage.
  }
}

export function linkTarget(link: string): { space: string; page: string } | null {
  try {
    const v = JSON.parse(storage()?.getItem(TARGET + link) ?? 'null') as [string, string] | null
    return v ? { space: v[0], page: v[1] } : null
  } catch {
    return null
  }
}
