// An app's own updates as the web shows them (docs/design/apps.md §7.9; the state is fixed in PetalBook-Desktop,
// docs/updates.md).
// The app looks, downloads and installs; the web only says that a version is ready, asks for the restart, and keeps the
// person's place over it. A browser and an app without the calls (one from a store, one for iOS, an older one) show
// nothing of it (lib/shell, hasUpdates).

import { useSyncExternalStore } from 'react'
import { toast } from 'sonner'
import { workUnderWay, type Work } from '@/api/exchange'
import { flushAllSaves } from '@/editor/saveController'
import { tup } from '@/i18n/update'
import { hasUpdates, onAppFocus, onUpdateChanged, restartToUpdate, shellNow, updateCall } from './shell'
import { watchTyping, type Typed } from './typedText'

export interface UpdateState {
  mode: 'self' | 'tell'
  step: 'none' | 'checking' | 'available' | 'downloading' | 'ready'
  version: string
  next: string | null
  progress: number | null
  checkedAt: number | null
  problem: 'offline' | 'refused' | 'space' | 'failed' | null
  metered: boolean
  returnedFrom: string | null
  // The address of what is new in `next`, where the app's list names one.
  news: string | null
}

// Where a version is got by hand: the official download page, for every platform.
export const MANUAL_URL = 'https://petalbook.app/download/'

const STEPS = ['none', 'checking', 'available', 'downloading', 'ready'] as const
const PROBLEMS = ['offline', 'refused', 'space', 'failed'] as const

// What the app sent, or null: not a state, or an app with no updater (`off`), of which nothing is shown.
export function updateStateOf(payload: unknown): UpdateState | null {
  const s = (payload ?? {}) as Record<string, unknown>
  const mode = s.mode === 'self' || s.mode === 'tell' ? s.mode : null
  const step = STEPS.find((x) => x === s.step)
  if (!mode || !step || typeof s.version !== 'string') return null
  const text = (v: unknown) => (typeof v === 'string' && v !== '' ? v : null)
  const number = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null)
  const news = text(s.news)
  return {
    mode,
    step,
    version: s.version,
    next: text(s.next),
    progress: number(s.progress),
    checkedAt: number(s.checkedAt),
    problem: PROBLEMS.find((x) => x === s.problem) ?? null,
    metered: s.metered === true,
    returnedFrom: text(s.returnedFrom),
    news: news?.startsWith('https://') ? news : null,
  }
}

// `unsent`: text that was typed may be lost, and the person is asked. `front`: the app restarts only from the window in
// front, and this one is not.
export type RestartPhase = { at: 'idle' | 'restarting' | 'unsent' | 'front' } | { at: 'waiting'; work: Work[] }

export interface Update {
  state: UpdateState | null
  // Put off until the next start: no card and no dot.
  later: boolean
  restart: RestartPhase
  // A look the person asked for is under way.
  looking: boolean
}

const none: Update = { state: null, later: false, restart: { at: 'idle' }, looking: false }
let now = none
let laterFor: string | null = null
const listeners = new Set<() => void>()

function change(next: Partial<Omit<Update, 'later'>>) {
  const merged = { ...now, ...next }
  now = { ...merged, later: !!merged.state?.next && merged.state.next === laterFor }
  listeners.forEach((l) => l())
}

const subscribe = (notify: () => void) => {
  listeners.add(notify)
  return () => void listeners.delete(notify)
}
export const useUpdate = () => useSyncExternalStore(subscribe, () => now)
// Whether a version is ready and the person has not put it off.
export const useUpdateWaits = () => {
  const { state, later } = useUpdate()
  return state?.step === 'ready' && !later
}

// --- kept over a restart -----------------------------------------------------------------

const LATER = 'pb.update.later'
const SEEN = 'pb.update.seen'
const NEWS = 'pb.update.news'
const PLACE = 'pb.update.place:'
// A place noted longer ago than this is not gone back to: that start is an ordinary one.
const PLACE_MS = 5 * 60_000

function read(store: () => Storage, key: string): string | null {
  try {
    return store().getItem(key)
  } catch {
    return null
  }
}
function write(store: () => Storage, key: string, value: string | null) {
  try {
    if (value === null) store().removeItem(key)
    else store().setItem(key, value)
  } catch {
    // Not kept.
  }
}
const local = () => localStorage
const session = () => sessionStorage

const parts = (v: string) => v.split('.').map(Number)
export function newer(a: string, b: string): boolean {
  const [x, y] = [parts(a), parts(b)]
  for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0)
  return false
}

// The first state of a start: an update that has happened is said, once, in whichever window comes first.
function sayUpdated(version: string) {
  const before = read(local, SEEN)
  if (before === version) return
  write(local, SEEN, version)
  if (!before || !newer(version, before)) return
  let news: string | null = null
  try {
    const kept = JSON.parse(read(local, NEWS) ?? 'null') as { version?: unknown; news?: unknown } | null
    if (kept?.version === version && typeof kept.news === 'string') news = kept.news
  } catch {
    // None.
  }
  write(local, NEWS, null)
  toast.success(tup.updated(version), {
    id: 'app-updated',
    duration: 10_000,
    ...(news ? { action: { label: tup.news, onClick: () => window.open(news, '_blank', 'noreferrer') } } : {}),
  })
}

function notePlace() {
  const at = { y: window.scrollY, at: Date.now() }
  write(local, PLACE + window.location.pathname, JSON.stringify(at))
}

// Goes back to where the page was scrolled to when the app restarted, as soon as the page is long enough again. The
// person's own first move ends it.
export function restorePlace(): () => void {
  const path = window.location.pathname
  const key = PLACE + path
  type Place = { y?: unknown; at?: unknown } | null
  let place = null as Place
  try {
    place = JSON.parse(read(local, key) ?? 'null') as Place
  } catch {
    // None.
  }
  const y = typeof place?.y === 'number' ? place.y : 0
  // A link to a heading says where to go itself.
  if (window.location.hash) return () => {}
  if (!(y > 0) || !(Date.now() - Number(place?.at) <= PLACE_MS)) {
    write(local, key, null)
    return () => {}
  }
  const moves = ['wheel', 'touchstart', 'keydown', 'pointerdown'] as const
  let tries = 0
  const halt = () => {
    clearInterval(timer)
    moves.forEach((name) => window.removeEventListener(name, done, true))
  }
  // Only now is it used up: a following that is stopped before it got there leaves the place for the next.
  const done = () => {
    halt()
    write(local, key, null)
  }
  const timer = setInterval(() => {
    if (window.location.pathname !== path || ++tries > 100) return done()
    const far = document.documentElement.scrollHeight - window.innerHeight
    window.scrollTo({ top: Math.min(y, Math.max(0, far)), behavior: 'instant' })
    if (far >= y) done()
  }, 100)
  moves.forEach((name) => window.addEventListener(name, done, true))
  return halt
}

// --- following the app -------------------------------------------------------------------

function take(payload: unknown) {
  const state = updateStateOf(payload)
  if (state) {
    sayUpdated(state.version)
    if (state.next && state.news) write(local, NEWS, JSON.stringify({ version: state.next, news: state.news }))
  }
  change({ state })
}

export const WAIT = { poll: 300, save: 8_000, refused: 15_000 }

// Starts following the app, in an app that updates itself. Returns how to stop.
export function installAppUpdate(): () => void {
  if (!hasUpdates()) return () => {}
  const shell = shellNow()
  now = none
  laterFor = read(session, LATER)
  const stopPlace = restorePlace()
  typing = watchTyping()
  // What the app last said of this window; before that, what the page itself knows.
  appFocused = null
  const offFocus = onAppFocus((focused) => {
    appFocused = focused
    if (focused) wake()
  })
  const focused = () => {
    appFocused = true
    wake()
  }
  window.addEventListener('focus', focused)
  const off = onUpdateChanged(take)
  let told = false
  const offFirst = onUpdateChanged(() => (told = true))
  void updateCall('update.state').then((state) => {
    // What the app said meanwhile is newer than this answer.
    if (!told && shell === shellNow()) take(state)
  })

  // The other windows hear of what was put off, and a window opened later asks them.
  const others = typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel('pb.update')
  others?.addEventListener('message', (e: MessageEvent) => {
    const version = (e.data as { later?: unknown } | null)?.later
    if (typeof version === 'string') putOff(version)
    else if (laterFor) others.postMessage({ later: laterFor })
  })
  others?.postMessage({ ask: true })
  channel = others

  // A window that is closed, for a restart or otherwise, waits for what is on its way: the app asks again for a few
  // seconds, and then the person. (An editor's unsent text does the same by itself.)
  const leaving = (e: BeforeUnloadEvent) => {
    const waits = now.state?.step === 'ready'
    // A desktop app also asks the page, by an event of its own, whether it holds anything unsent: that is no restart.
    if (waits && e.isTrusted) notePlace()
    if (workUnderWay().every((w) => w === 'save') && !(waits && unsentTyped())) return
    e.preventDefault()
    e.returnValue = ''
  }
  window.addEventListener('beforeunload', leaving)

  return () => {
    off?.()
    offFirst?.()
    stopPlace()
    window.removeEventListener('beforeunload', leaving)
    offFocus?.()
    window.removeEventListener('focus', focused)
    typing?.stop()
    typing = null
    others?.close()
    channel = null
    attempt++
    wake()
    now = none
  }
}

let channel: BroadcastChannel | null = null

function putOff(version: string) {
  if (laterFor === version) return
  laterFor = version
  write(session, LATER, version)
  change({})
}

export function later() {
  const version = now.state?.next
  if (!version) return
  putOff(version)
  channel?.postMessage({ later: version })
}

export async function checkForUpdate() {
  if (now.looking) return
  change({ looking: true })
  const answer = updateStateOf(await updateCall('update.check'))
  change({ looking: false, ...(answer ? { state: answer } : {}) })
}

export const downloadUpdate = async () => {
  const answer = updateStateOf(await updateCall('update.download'))
  if (answer) change({ state: answer })
}

// Counts the restarts asked for, so that one that was called off does nothing more.
let attempt = 0
const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms))

let typing: ReturnType<typeof watchTyping> | null = null
// The typed text the person said a restart may discard.
let agreed: Typed | null = null
const unsentTyped = () => [...(typing?.unsent() ?? [])].some(([field, text]) => agreed?.get(field) !== text)

let appFocused: boolean | null = null
const inFront = () => appFocused ?? document.hasFocus()

// A restart that stands still until the person answers, comes back to the window, or calls it off.
let wake: () => void = () => {}
const paused = () => new Promise<void>((done) => (wake = done))

export function cancelRestart() {
  attempt++
  agreed = null
  change({ restart: { at: 'idle' } })
  wake()
}

export function restartAnyway() {
  agreed = typing?.unsent() ?? null
  wake()
}

// Unsent text is sent first, what is on its way is waited for and named, what the page cannot send itself is asked
// about, and then the app is asked to restart. It asks about downloads and about other windows itself.
export async function restart() {
  if (now.restart.at !== 'idle') return
  const mine = ++attempt
  const off = () => mine !== attempt
  agreed = null
  while (!off()) {
    change({ restart: { at: 'restarting' } })
    await Promise.race([flushAllSaves().catch(() => {}), sleep(WAIT.save)])
    // Quiet twice in a row: several files go up one after another.
    for (let quiet = 0; quiet < 2 && !off();) {
      const work = workUnderWay()
      quiet = work.length === 0 ? quiet + 1 : 0
      if (work.length > 0) change({ restart: { at: 'waiting', work } })
      if (quiet < 2) await sleep(WAIT.poll)
    }
    if (off()) return
    if (unsentTyped()) {
      change({ restart: { at: 'unsent' } })
      await paused()
      continue
    }
    change({ restart: { at: 'restarting' } })
    notePlace()
    try {
      await restartToUpdate()
    } catch (e) {
      if (off()) return
      // Not in front: the person is elsewhere. It is asked for again when they are back.
      if ((e as { code?: unknown } | null)?.code === 'denied' && !inFront()) {
        change({ restart: { at: 'front' } })
        await paused()
        continue
      }
      toast.error(tup.restartFailed, { id: 'app-restart' })
      return change({ restart: { at: 'idle' } })
    }
    // Still here: a window was kept open, and the restart is off.
    await sleep(WAIT.refused)
    if (off()) return
    agreed = null
    return change({ restart: { at: 'idle' } })
  }
}
