// Who is at a page among the windows on this device, so that a text that waits here is not sent beside an editor that
// saves it, nor by two windows at once.
//
// Where the browser has locks (navigator.locks) they are used: an editor shares the page's lock while it is open, and
// who sends takes it alone. The browser lets go of the locks of a window that is closed, that crashed or was killed. A
// window frozen in the background keeps its own: nobody waits for it, the text stays here and goes when the window
// wakes, or with an editor that opens the page, which saves whoever has the lock.
//
// Without locks (an address without https, an old web view) each window notes in the storage that it is there and
// says so again every 20 seconds. A window killed or frozen is taken to be gone after two and a half minutes: a hidden
// one is let run once a minute. Two that begin in the same moment see each other a moment later, and one gives way.
//
// None of this protects the text. A store names the draft it replaces and the server takes only one of two that name
// the same, and its mark proves that a text is the one the editor has (editMark.ts). This spares needless requests, and
// the question of a conflict with one's own text.

const PREFIX = 'pb.lock.'
export const beat = { every: 20_000, stale: 150_000, settle: 80 }
// The longest an editor that opens waits for a text that is on its way.
const WAIT_MOST = 4_000

export const pageOf = (ref: string) => `page/${ref}`

function browserLocks(): LockManager | null {
  try {
    return (globalThis.navigator as { locks?: LockManager } | undefined)?.locks ?? null
  } catch {
    return null
  }
}
const pause = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))

// --- notes in the storage -----------------------------------------------------

type Kind = 'open' | 'alone'
interface Note {
  kind: Kind
  id: string
}

function notes(name: string): Note[] {
  const found: Note[] = []
  try {
    const old: string[] = []
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i)
      if (!key?.startsWith(PREFIX)) continue
      const [of, kind, id] = key.slice(PREFIX.length).split('|')
      // (A clock can have been wrong either way.)
      if (!(Math.abs(Date.now() - Number(localStorage.getItem(key))) < beat.stale)) old.push(key)
      else if (of === name) found.push({ kind: kind as Kind, id })
    }
    old.forEach((key) => localStorage.removeItem(key))
  } catch {
    // Nothing can be read: nobody is known to be there.
  }
  return found
}

function note(name: string, kind: Kind): { id: string; release: () => void } {
  const id = Math.random().toString(36).slice(2, 12)
  const key = `${PREFIX}${name}|${kind}|${id}`
  const write = () => {
    try {
      localStorage.setItem(key, String(Date.now()))
    } catch {
      // No room: the others do not know of this one.
    }
  }
  const remove = () => {
    try {
      localStorage.removeItem(key)
    } catch {
      // It goes by its age.
    }
  }
  write()
  const timer = setInterval(write, beat.every)
  window.addEventListener('pagehide', remove)
  window.addEventListener('pageshow', write)
  return {
    id,
    release: () => {
      clearInterval(timer)
      window.removeEventListener('pagehide', remove)
      window.removeEventListener('pageshow', write)
      remove()
    },
  }
}

// --- what is asked ------------------------------------------------------------

// An editor is open, until the returned function is called.
export function hold(name: string): () => void {
  const locks = browserLocks()
  if (!locks) return note(name, 'open').release
  let release!: () => void
  const until = new Promise<void>((r) => (release = r))
  locks.request(PREFIX + name, { mode: 'shared' }, () => until).catch(() => undefined)
  return release
}

// Runs `fn` while nobody else is there; null, and it is not run, when somebody is.
export async function alone<T>(name: string, fn: () => Promise<T>): Promise<{ value: T } | null> {
  const locks = browserLocks()
  if (locks)
    return locks.request(PREFIX + name, { ifAvailable: true }, async (lock) => (lock ? { value: await fn() } : null))
  if (notes(name).length > 0) return null
  const mine = note(name, 'alone')
  try {
    await pause(beat.settle * (1 + Math.random()))
    if (notes(name).some((n) => n.kind === 'open' || n.id < mine.id)) return null
    return { value: await fn() }
  } finally {
    mine.release()
  }
}

// Once nobody sends the page's text any more, or after a while. For an editor, before it reads the page.
export async function settled(name: string): Promise<void> {
  const locks = browserLocks()
  if (!locks) {
    for (let ms = 0; ms < WAIT_MOST && notes(name).some((n) => n.kind === 'alone'); ms += 100) await pause(100)
    return
  }
  const late = new AbortController()
  const timer = setTimeout(() => late.abort(), WAIT_MOST)
  try {
    await locks.request(PREFIX + name, { mode: 'shared', signal: late.signal }, () => undefined)
  } catch {
    // Too long, or no locks after all.
  } finally {
    clearTimeout(timer)
  }
}
