// Viewing the app as a person (docs/api.md, "Viewing as a person"). An administrator opens a view from the person's
// page; it opens in a new tab at `/as/<id>`. That tab, and only that tab, sends the header PetalBook-View-As: <id> on
// every request, and the server answers it as the person, read only.
//
// The id lives in the tab's sessionStorage, which no other tab sees, and is read once when the tab loads
// (`startViewAs`, called before the app is drawn): nothing sets it while the app renders, and the API client adds the
// header in the one place that adds the scope's (api/client.ts). Leaving the view clears it and goes back to the
// console page it was started from (kept beside the id as `?back=` of the entry address).

export const VIEW_AS_HEADER = 'PetalBook-View-As'
const KEY = 'petalbook.viewAs'
const BACK_KEY = 'petalbook.viewAs.back'
// Where leaving goes when the view's start did not say: the console (the page of a person is the console's too).
const FALLBACK = '/admin'
// An address of the console, of the site or of an organization's path (`/o/<slug>/admin/...`); nothing else is kept,
// so the entry address cannot send the administrator anywhere else.
const CONSOLE = /^(\/o\/[^/?#]+)?\/admin(\/[^/\\?#][^?#]*)?(\?[^#]*)?$/
const RESOLVED = /^(\/o\/[^/]+)?\/admin(\/|$)/
// The address the console opens: `/as/<id>`.
const ENTRY = /^\/as\/([A-Za-z0-9_-]{1,80})\/?$/

let current: string | null = null
let returnTo: string | null = null

// The address when it is the console's and stays so once the browser has resolved it: no `.` or `..` segment (raw or
// percent-encoded), no encoded or backslash separator, and the resolved path still under `/admin` or `/o/<slug>/admin`.
function consoleAddress(v: string | null): string | null {
  if (!v || v.startsWith('//') || !CONSOLE.test(v) || /%2f|%5c|\\/i.test(v)) return null
  const path = v.split(/[?#]/, 1)[0]
  if (path.split('/').some((seg) => ['.', '..'].includes(seg.replace(/%2e/gi, '.')))) return null
  try {
    return RESOLVED.test(new URL(v, window.location.origin).pathname) ? v : null
  } catch {
    return null
  }
}

// The console page this view was started from (the person's page, in the scope it was opened in), or the console.
export function viewAsReturn(): string {
  try {
    return consoleAddress(window.sessionStorage.getItem(BACK_KEY)) ?? returnTo ?? FALLBACK
  } catch {
    return returnTo ?? FALLBACK
  }
}

// The entry address of a view started from the console page `back`.
export function viewAsEntry(id: string, back: string): string {
  const to = consoleAddress(back)
  return `/as/${encodeURIComponent(id)}${to ? `?back=${encodeURIComponent(to)}` : ''}`
}

// Leaves the view's tab for the console page `back`: the console tab that opened it, when it is still open and ours,
// is taken there and shown and this tab closes; otherwise (a tab the browser will not let a page close, or one opened
// without its opener) this tab goes there itself. The administrator's own session is what the console then uses; a
// session that really ended is sent to sign in by the console, which comes back to this page.
export function leaveView(back: string, win: Window = window): void {
  try {
    const opener = win.opener as Window | null
    if (opener && !opener.closed && opener.location.origin === win.location.origin) {
      opener.location.assign(back)
      opener.focus()
      win.close()
      return
    }
  } catch {
    // Another origin's window: this tab goes there itself.
  }
  win.close()
  if (!win.closed) win.location.replace(back)
}

// Reads the tab's view, taking it from the address first when the tab was opened at `/as/<id>` (the address then
// becomes `/`, so a reload stays in the view without the id in the address). Called once, before the app is drawn.
export function startViewAs(loc: Pick<Location, 'pathname'> & { search?: string } = window.location): string | null {
  const m = ENTRY.exec(loc.pathname)
  const back = m ? consoleAddress(new URLSearchParams(loc.search ?? '').get('back')) : null
  try {
    if (m) {
      window.sessionStorage.setItem(KEY, m[1])
      if (back) window.sessionStorage.setItem(BACK_KEY, back)
      else window.sessionStorage.removeItem(BACK_KEY)
      window.history.replaceState(null, '', '/')
    }
    current = window.sessionStorage.getItem(KEY)
  } catch {
    // No storage (a private window that refuses it): the view lives as long as this page.
    current = m ? m[1] : null
    returnTo = back
    if (m) window.history.replaceState(null, '', '/')
  }
  if (current) {
    document.documentElement.dataset.viewAs = ''
    freezeSharedStorage()
  } else delete document.documentElement.dataset.viewAs
  return current
}

// localStorage is shared with the administrator's own tabs: what the person's state would write there (last space,
// recents, sidebar, preferences) must not reach them. In a view tab every write to it is dropped; reads still work.
// sessionStorage (the tab's own) is untouched. Undone by `forgetViewAs`.
let unfreeze: (() => void) | null = null
function freezeSharedStorage(): void {
  if (unfreeze) return
  try {
    const local = window.localStorage
    const proto = Object.getPrototypeOf(local) as Storage
    const { setItem, removeItem, clear } = proto
    const guard = <A extends unknown[]>(fn: (this: Storage, ...a: A) => void) =>
      function (this: Storage, ...a: A) {
        if (this !== local) return fn.apply(this, a)
      }
    proto.setItem = guard(setItem)
    proto.removeItem = guard(removeItem)
    proto.clear = guard(clear)
    unfreeze = () => {
      proto.setItem = setItem
      proto.removeItem = removeItem
      proto.clear = clear
      unfreeze = null
    }
  } catch {
    // No storage: nothing to leak.
  }
}

// The id of this tab's view, or null when the tab is not one.
export const viewAsId = (): string | null => current

// The header every request of this tab carries.
export const viewAsHeaders = (): Record<string, string> => (current ? { [VIEW_AS_HEADER]: current } : {})

// Forgets this tab's view (the tab then is the administrator's own again).
export function forgetViewAs(): void {
  current = null
  returnTo = null
  try {
    window.sessionStorage.removeItem(KEY)
    window.sessionStorage.removeItem(BACK_KEY)
  } catch {
    // nothing kept
  }
  delete document.documentElement.dataset.viewAs
  unfreeze?.()
}

// Minutes left until `until`, at least 0.
export const minutesLeft = (until: string, now = Date.now()): number =>
  Math.max(0, Math.ceil((Date.parse(until) - now) / 60_000))
