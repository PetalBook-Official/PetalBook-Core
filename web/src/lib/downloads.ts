import { useSyncExternalStore } from 'react'
import { downloadsState, keepsDownloads, onDownloadsChanged, shellNow } from './shell'

// What the shell says of its downloads (apps.md §7.7), kept for as long as the page: a top bar that is drawn anew has it
// in its first frame.
export interface Downloads {
  // 'idle': the list has something, nothing is under way and all of it has been looked at. 'none': the list is empty.
  state: 'none' | 'idle' | 'active' | 'paused' | 'attention' | 'done'
  // From 0 to 1; null while how much there is to come is not known.
  progress: number | null
}

const STATES: readonly string[] = ['none', 'idle', 'active', 'paused', 'attention', 'done']
const NONE: Downloads = { state: 'none', progress: null }

let of: object | null = null
let value = NONE
let stop: (() => void) | null = null
const listeners = new Set<() => void>()

// Only the two facts are taken, whatever else the payload holds.
function read(payload: unknown): Downloads | null {
  const { state, progress } = (payload ?? {}) as { state?: unknown; progress?: unknown }
  if (typeof state !== 'string' || !STATES.includes(state)) return null
  const known = typeof progress === 'number' && Number.isFinite(progress)
  return { state: state as Downloads['state'], progress: known ? Math.min(1, Math.max(0, progress)) : null }
}

function set(next: Downloads | null) {
  if (!next || (next.state === value.state && next.progress === value.progress)) return
  value = next
  listeners.forEach((l) => l())
}

// Follows the shell that is there, once: the events first, then the question, whose answer no event may have overtaken.
function follow() {
  const shell = shellNow()
  if (shell === of) return
  stop?.()
  stop = null
  of = shell
  value = NONE
  if (!keepsDownloads()) return
  let heard = false
  stop = onDownloadsChanged((payload) => {
    const next = read(payload)
    if (!next) return
    heard = true
    set(next)
  })
  void downloadsState().then((payload) => {
    if (!heard && of === shell) set(read(payload))
  })
}

function subscribe(notify: () => void) {
  listeners.add(notify)
  follow()
  return () => void listeners.delete(notify)
}

export const useDownloads = () => useSyncExternalStore(subscribe, () => (shellNow() === of ? value : NONE))
