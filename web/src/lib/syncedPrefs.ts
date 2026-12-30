// The person's own preferences, kept in their personal space (docs/api.md, "Preferences"): behind the PrefsStore
// interface (see prefsStore.ts), so the screens that read a column width or the tour's state do not know where it lives.
//
//   - Read once per session: after sign-in the server's copy is fetched once and put in this browser's storage; every
//     read after that is a synchronous read of what is there. Nothing is asked of the server again.
//   - Writes go to this browser's storage at once and to the server in batches (a quiet 2 seconds, never more than 15
//     seconds after the first), and the server commits them in one quiet commit of its own. Nothing is ever in a
//     database.
//   - Where there is no personal space, before sign-in, or offline, this browser's storage alone is the store, and the
//     writes made meanwhile go to the server when it can be reached.
//   - What this browser copied from one person's file is not left for the next person who signs in on it: it is taken
//     out at sign-out, and anything left is taken out when someone else signs in.
//   - What was written and not sent (offline, the tab closed, the session ended) is kept for that person alone: at their
//     next sign-in on this browser it wins over the file (it is newer than the file this browser last saw) and is sent.
//     Nobody else's sign-in reads it. A sign-out sends it first and then takes it away, sent or not (lib/leftBehind). What
//     is asked once stays here, under the person's id, and is sent at their next sign-in where the file lacks it.
//   - A write the server refuses for good (a 4xx: the file would be too large) is not tried again; this browser keeps it.

import { ApiError, api } from '@/api/client'
import { isAskedOnce } from './leftBehind'
import { onboardingKey } from './onboarding'
import { browserPrefs, setPrefsStore, type PrefsStore } from './prefsStore'

export interface PrefsApi {
  get(): Promise<{ personal: boolean; prefs: Record<string, unknown> }>
  patch(set: Record<string, unknown>): Promise<{ personal: boolean }>
}

export interface SyncedPrefs extends PrefsStore {
  // Fetches the person's file once and makes this browser's copy match it. Resolves when done; never rejects (offline
  // leaves the local copy as it is).
  hydrate(userId: string): Promise<void>
  // Sends what is waiting now.
  flush(): Promise<void>
  // Forgets who the session was (sign-out, or another person): nothing is sent, since the session may be gone or be
  // someone else's (a sign-out flushes first). What is waiting is kept for that person's next sign-in here, and this
  // browser's copy of their file is taken out.
  reset(): void
  // hydrated: the file was read; settled: an attempt to read it ended (read, or not: this browser's copy stands).
  status(): { hydrated: boolean; settled: boolean; personal: boolean; waiting: number }
  // Whether this device has the person's file as it was last read.
  has(userId: string): boolean
  // Called when the status changes.
  subscribe(fn: () => void): () => void
  // Asks for the file again now, when it could not be read before.
  retryHydrate(): Promise<void>
}

const MIRROR_KEY = 'pb.prefs.mirror'
// What one person wrote and has not sent yet, by key (null: a removal).
const unsentKey = (user: string) => `pb.prefs.unsent/${user}`
// What older versions kept in this browser alone, adopted into the person's file the first time they sign in.
// (The answers that are asked once stay here when a person signs out: only their own are theirs.)
const ADOPT_PREFIXES = ['pb.table.', 'pb.files.']
const isToAdopt = (key: string, user: string) =>
  key === onboardingKey(user) || ADOPT_PREFIXES.some((p) => key.startsWith(p))

interface Mirror {
  user: string
  keys: string[]
}

function readMirror(local: PrefsStore): Mirror | null {
  const v = local.read(MIRROR_KEY) as Partial<Mirror> | null
  return v && typeof v.user === 'string' && Array.isArray(v.keys) ? { user: v.user, keys: v.keys.map(String) } : null
}

function readUnsent(local: PrefsStore, user: string): Record<string, unknown> {
  const v = local.read(unsentKey(user))
  return v && typeof v === 'object' && !Array.isArray(v) ? { ...(v as Record<string, unknown>) } : {}
}

function writeUnsent(local: PrefsStore, user: string, set: Record<string, unknown>) {
  if (Object.keys(set).length === 0) local.remove(unsentKey(user))
  else local.write(unsentKey(user), set)
}

// A refusal that will not change by trying again: the server said no to this write. (426: once the app is updated.)
const refusedForGood = (e: unknown) =>
  e instanceof ApiError && e.status >= 400 && e.status < 500 && e.status !== 401 && e.status !== 426

function localKeys(): string[] {
  try {
    const out: string[] = []
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i)
      if (k) out.push(k)
    }
    return out
  } catch {
    return []
  }
}

export function createSyncedPrefs(o: {
  api: PrefsApi
  local?: PrefsStore
  quietMs?: number
  maxWaitMs?: number
  retryMs?: number
}): SyncedPrefs {
  const local = o.local ?? browserPrefs
  const quiet = o.quietMs ?? 2000
  const maxWait = o.maxWaitMs ?? 15_000
  const retry = o.retryMs ?? 30_000
  let user = ''
  let hydrated = false
  let settled = false
  let personal = false
  let hydrateTimer: ReturnType<typeof setTimeout> | null = null
  const listeners = new Set<() => void>()
  const changed = () => listeners.forEach((fn) => fn())
  // Written, and not on the server yet. null is a removal.
  let waiting: Record<string, unknown> = {}
  // On its way to the server.
  let inflight: Record<string, unknown> = {}
  // Written before the person was known: sent once hydration says where it goes.
  const early: Record<string, unknown> = {}
  let timer: ReturnType<typeof setTimeout> | null = null
  let first = 0
  let sending: Promise<void> | null = null

  const track = (key: string) => {
    if (!user || !personal) return
    const m = readMirror(local) ?? { user, keys: [] }
    if (m.user === user && !m.keys.includes(key)) local.write(MIRROR_KEY, { user, keys: [...m.keys, key] })
  }

  // What is waiting is remembered in this browser too, so a closed tab does not lose it.
  const noteUnsent = () => {
    if (user) writeUnsent(local, user, { ...inflight, ...waiting })
  }

  // A batch of someone who is not the session's person any more has arrived: it is not kept for them any longer.
  const arrived = (whose: string, set: Record<string, unknown>) => {
    const kept = readUnsent(local, whose)
    for (const [k, v] of Object.entries(set)) if (JSON.stringify(kept[k]) === JSON.stringify(v)) delete kept[k]
    writeUnsent(local, whose, kept)
  }

  const schedule = (ms = quiet) => {
    if (timer) clearTimeout(timer)
    const now = Date.now()
    if (first === 0) first = now
    timer = setTimeout(() => void store.flush(), Math.max(0, Math.min(ms, first + maxWait - now)))
  }

  const queue = (key: string, value: unknown) => {
    if (!hydrated) {
      early[key] = value
      return
    }
    if (!personal) {
      // What was not sent before is sent when the personal space is back: it follows what is set meanwhile.
      const kept = readUnsent(local, user)
      if (key in kept) writeUnsent(local, user, { ...kept, [key]: value })
      if (key in waiting) waiting[key] = value
      return
    }
    waiting[key] = value
    track(key)
    noteUnsent()
    schedule()
  }

  const store: SyncedPrefs = {
    read: (key) => local.read(key),
    write(key, value) {
      local.write(key, value)
      queue(key, value)
    },
    remove(key) {
      local.remove(key)
      queue(key, null)
    },
    async flush() {
      if (timer) clearTimeout(timer)
      timer = null
      first = 0
      if (sending) await sending.catch(() => undefined)
      const set = waiting
      if (!hydrated || !personal || Object.keys(set).length === 0) return
      const whose = user
      waiting = {}
      inflight = set
      sending = o.api
        .patch(set)
        .then((r) => {
          if (user !== whose) return arrived(whose, set)
          inflight = {}
          if (!r.personal) personal = false
          noteUnsent()
        })
        .catch((e: unknown) => {
          // Another person's by now: it stays kept for its own (reset), unless trying again could never help.
          if (user !== whose) return refusedForGood(e) ? arrived(whose, set) : undefined
          inflight = {}
          if (refusedForGood(e)) {
            // Trying again cannot help: this browser keeps it, the file does not get it.
            console.warn('a preference was refused by the server and is kept in this browser only', e)
            noteUnsent()
            return
          }
          // Not sent (offline, or the server is away): what came in meanwhile is newer, the rest waits to be tried again.
          waiting = { ...set, ...waiting }
          noteUnsent()
          schedule(retry)
        })
        .finally(() => {
          sending = null
        })
      await sending
    },
    async hydrate(userId) {
      if (user && user !== userId) store.reset()
      user = userId
      if (hydrateTimer) clearTimeout(hydrateTimer)
      hydrateTimer = null
      let answer: Awaited<ReturnType<PrefsApi['get']>>
      try {
        answer = await o.api.get()
      } catch {
        // This browser's copy stands for now; the file is asked for again in a while.
        settled = true
        changed()
        if (user === userId && !hydrated)
          hydrateTimer = setTimeout(() => {
            if (user === userId && !hydrated) void store.hydrate(userId)
          }, retry)
        return
      }
      if (user !== userId) return // signed out (or someone else signed in) meanwhile
      personal = answer.personal
      const mirror = readMirror(local)
      // What a person before copied here is not this person's.
      if (mirror && mirror.user !== userId) {
        for (const k of mirror.keys) if (!isAskedOnce(k)) local.remove(k)
        local.remove(MIRROR_KEY)
      }
      // What this person wrote here and did not send is newer than the file.
      const unsent = readUnsent(local, userId)
      // But for what was set again while the file was being read.
      for (const k of Object.keys(unsent)) if (k in early) unsent[k] = early[k]
      writeUnsent(local, userId, unsent)
      for (const [k, v] of Object.entries(unsent))
        if (v === null) local.remove(k)
        else local.write(k, v)
      if (personal) {
        const had = readMirror(local)
        const keys = new Set(had?.user === userId ? had.keys : [])
        // The first time on this browser: what older versions kept here goes into the file.
        const adopt: Record<string, unknown> = {}
        if (!had) {
          for (const k of localKeys())
            if (isToAdopt(k, userId) && !(k in answer.prefs)) {
              const v = local.read(k)
              if (v !== null) adopt[k] = v
            }
        }
        // The file wins, but for what was written here since (unsent, or a moment ago); what this browser had of it
        // that the file no longer has is gone.
        const newer = (k: string) => k in early || k in unsent
        for (const k of keys) if (!(k in answer.prefs) && !newer(k)) local.remove(k)
        for (const [k, v] of Object.entries(answer.prefs)) {
          if (newer(k)) continue
          local.write(k, v)
          keys.add(k)
        }
        for (const k of [...Object.keys(adopt), ...Object.keys(unsent), ...Object.keys(early)]) keys.add(k)
        local.write(MIRROR_KEY, { user: userId, keys: [...keys] })
        waiting = { ...waiting, ...adopt, ...unsent, ...early }
        noteUnsent()
      }
      for (const k of Object.keys(early)) delete early[k]
      hydrated = true
      settled = true
      changed()
      if (Object.keys(waiting).length > 0) schedule(0)
    },
    reset() {
      if (hydrateTimer) clearTimeout(hydrateTimer)
      hydrateTimer = null
      if (timer) clearTimeout(timer)
      timer = null
      if (user) {
        writeUnsent(local, user, { ...readUnsent(local, user), ...inflight, ...waiting, ...early })
        // Not in the mirror yet, so taken out here: the next person's first read would take them for their own.
        for (const k of Object.keys(early)) {
          if (!isAskedOnce(k)) local.remove(k)
          delete early[k]
        }
      }
      // This person's copy of their file goes with them.
      const mirror = readMirror(local)
      if (mirror && (mirror.user === user || user === '')) {
        for (const k of mirror.keys) if (!isAskedOnce(k)) local.remove(k)
        local.remove(MIRROR_KEY)
      }
      user = ''
      hydrated = false
      settled = false
      personal = false
      waiting = {}
      inflight = {}
      first = 0
      changed()
    },
    status: () => ({ hydrated, settled, personal, waiting: Object.keys(waiting).length }),
    has: (userId) => readMirror(local)?.user === userId,
    subscribe(fn) {
      listeners.add(fn)
      return () => void listeners.delete(fn)
    },
    retryHydrate: () => (user && !hydrated ? store.hydrate(user) : Promise.resolve()),
  }
  return store
}

// The one the app uses: installed in place of the browser-only store, and sent whatever is waiting when the page is hidden
// or closed (best effort: this browser's copy has it anyway).
let installed: SyncedPrefs | null = null
export function installSyncedPrefs(): SyncedPrefs {
  if (installed) return installed
  const s = createSyncedPrefs({ api: { get: () => api.prefs(), patch: (set) => api.patchPrefs(set) } })
  installed = s
  setPrefsStore(s)
  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') void s.flush()
    })
    window.addEventListener('pagehide', () => void s.flush())
  }
  if (typeof window !== 'undefined') {
    // Back online: the file is asked for at once if it could not be read, and what waits is sent.
    window.addEventListener('online', () => {
      const st = s.status()
      if (st.settled && !st.hydrated) void s.retryHydrate()
      else void s.flush()
    })
  }
  return s
}
export const syncedPrefs = (): SyncedPrefs | null => installed
