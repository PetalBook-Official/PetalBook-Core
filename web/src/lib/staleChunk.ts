// After a deploy, a page that was already open asks for chunk files whose
// hashed names the new build no longer has. Fetching the new index.html fixes
// it, so the first such failure reloads the page, once.
//
// A browser says the same of a chunk that is gone and of one that no answer came for. Without an answer a reload would
// put the browser's own error page in the app's place, with everything on it: so the server is asked first
// (recoverIfGone), and only when it answers is the page loaded again.

import { connection } from '@/api/exchange'
import { flushAllSaves } from '@/editor/saveController'
import { inShell } from './shell'

export const RELOAD_KEY = 'petalbook.staleChunkReload'
// A second chunk failure this soon after a reload means the chunk is really
// missing; reloading again would loop.
export const RELOAD_WINDOW_MS = 10_000
// How long a pending save may hold the reload up.
const FLUSH_WAIT_MS = 4_000

// Chrome, Firefox and Safari word the same failure differently.
const CHUNK_ERROR =
  /error loading dynamically imported module|Failed to fetch dynamically imported module|Importing a module script failed|Unable to preload CSS/i

export function isChunkLoadError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : typeof error === 'string' ? error : ''
  return CHUNK_ERROR.test(message)
}

// Replaceable by tests.
export const env = {
  reload: () => window.location.reload(),
  // In an app the code is in its package: no server is needed for it.
  served: (): Promise<boolean> => (inShell() ? Promise.resolve(true) : connection.sure()),
}

interface Deps {
  storage?: Pick<Storage, 'getItem' | 'setItem'> | null
  reload?: () => void
  // Stores whatever is typed and unsaved.
  flush?: () => Promise<unknown>
  now?: () => number
}

let pending = false

export function resetStaleChunkForTests() {
  pending = false
}

function sessionStore(): Deps['storage'] {
  try {
    return window.sessionStorage
  } catch {
    return null
  }
}

// True when the page is being reloaded (or already is): the caller should show
// nothing and let it happen. False when a reload was just tried, so the failure
// is real and the person should be told.
export function recoverFromStaleChunk(deps: Deps = {}): boolean {
  if (pending) return true
  const storage = deps.storage === undefined ? sessionStore() : deps.storage
  const now = (deps.now ?? Date.now)()
  let last = NaN
  try {
    last = Number(storage?.getItem(RELOAD_KEY))
  } catch {
    // no storage: treated as not yet reloaded
  }
  if (Number.isFinite(last) && last > 0 && now - last < RELOAD_WINDOW_MS) return false
  try {
    storage?.setItem(RELOAD_KEY, String(now))
  } catch {
    // Without a flag the guard cannot work; do not risk a loop.
    return false
  }
  reloadKeepingWork(deps)
  return true
}

// What becomes of a chunk that could not be read. `away`: the server does not answer, and the chunk can be asked for again
// when it does. `reloading`: the page is loaded again, and nothing is to be shown. `missing`: that was just tried.
export type Fate = 'away' | 'reloading' | 'missing'
export async function recoverIfGone(): Promise<Fate> {
  if (pending) return 'reloading'
  if (!(await env.served())) return 'away'
  return recoverFromStaleChunk() ? 'reloading' : 'missing'
}

// Reloads the page (its address as it is) once what is typed is stored: for a chunk that a reload is the only way to
// ask for again, the browser keeping a failed import of it for as long as the page lives.
export function reloadKeepingWork(deps: Pick<Deps, 'reload' | 'flush'> = {}) {
  pending = true
  const reload = deps.reload ?? (() => env.reload())
  const flush = deps.flush ?? flushAllSaves
  // Typing is stored first; a save that fails or hangs must not stop the reload.
  const settled = Promise.resolve()
    .then(flush)
    .catch(() => undefined)
  const timeout = new Promise<void>((r) => setTimeout(r, FLUSH_WAIT_MS))
  void Promise.race([settled, timeout]).then(() => reload())
}

// What the reads failed with that nobody asked for yet.
const missed = new WeakSet<object>()

// Reads a chunk before anyone asks for it. A failure says nothing and does nothing: the page on the screen is whole
// without it, and the chunk is read again when it is asked for. Never rejects.
export function readAhead(load: () => Promise<unknown>): Promise<void> {
  return load().then(
    () => undefined,
    (error: unknown) => {
      if (typeof error === 'object' && error !== null) missed.add(error)
    },
  )
}

// Vite reports a failed dynamic import on window, whoever made it, and then hands the same error to the caller. One that
// was only read ahead is known once the error has reached that caller.
export function installStaleChunkHandler() {
  window.addEventListener('vite:preloadError', (event) => {
    const error = (event as Event & { payload?: unknown }).payload
    setTimeout(() => {
      if (typeof error !== 'object' || error === null || !missed.has(error)) void recoverIfGone()
    })
  })
}
