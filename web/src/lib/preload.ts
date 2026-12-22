import type { ComponentType } from 'react'
import { readAhead } from './staleChunk'

// The settings dialog and the administration are chunks of their own. Reading one when a person clicks makes the click
// wait, so it is read before: when a pointer or the keyboard reaches a way in (and the settings once the app is idle after
// its first load). Not on a connection that says it is saving data or is as slow as 2g: there a chunk is read when it is
// asked for.

interface Connection {
  saveData?: boolean
  effectiveType?: string
}

// Whether this connection can spare a read nobody asked for yet.
export function mayPreload(): boolean {
  if (navigator.onLine === false) return false
  const c = (navigator as { connection?: Connection }).connection
  if (!c) return true
  return c.saveData !== true && !/(^|-)2g$/.test(c.effectiveType ?? '')
}

type Chunk = { default: ComponentType }

export const chunks = {
  settings: () => import('@/components/settings/SettingsRoute'),
  admin: (): Promise<Chunk> => import('@/components/admin/AdminRoute'),
}

// One chunk read ahead. The read is shared by the route's lazy() and by every earlier call; a failed one is let go so a
// later one can try. The component once read is handed over as it is: one that is there when it is drawn is drawn at
// once, while one that has to be waited for (React.lazy) shows its fallback first, and the browser's reveal of what was
// waited for is held back for a moment.
function ahead<T extends Chunk>(read: () => Promise<T>) {
  let pending: Promise<T> | null = null
  let ready: T['default'] | null = null
  const load = (): Promise<T> => {
    const now = read()
    pending = now
    now.then(
      (m) => {
        // Nothing at all while the page is being reloaded for a build that is gone (lib/staleChunk).
        ready = (m as T | undefined)?.default ?? null
      },
      () => {
        if (pending === now) pending = null
      },
    )
    return now
  }
  return {
    load,
    ready: () => ready,
    // Ahead of the click: a no-op on a connection that should not.
    preload: () => {
      if (pending || !mayPreload()) return
      void readAhead(load)
    },
  }
}

const settings = ahead(() => chunks.settings())
export const settingsReady = (): ComponentType | null => settings.ready()
export const loadSettings = () => settings.load()
export const preloadSettings = (): void => settings.preload()

// For a way into the settings: spread on the link or button.
export const settingsPreload = { onPointerEnter: preloadSettings, onFocus: preloadSettings }

// The administration's code, not its data: pointing at a menu costs the server nothing. It is not read at start, as most
// people never open it.
const admin = ahead(() => chunks.admin())
export const adminReady = (): ComponentType | null => admin.ready()
export const loadAdmin = () => admin.load()
export const preloadAdmin = (): void => admin.preload()

// For a way into the administration (a finger has no hover: its touch is the first sign of it).
export const adminPreload = { onPointerEnter: preloadAdmin, onPointerDown: preloadAdmin, onFocus: preloadAdmin }

// When the app is idle; the timeout is the most it waits for the browser to be. Returns what calls it off.
function whenIdle(run: () => void, timeout: number): () => void {
  const w = window as {
    requestIdleCallback?: (f: () => void, o?: { timeout: number }) => number
    cancelIdleCallback?: (id: number) => void
  }
  if (typeof w.requestIdleCallback === 'function') {
    const id = w.requestIdleCallback(run, { timeout })
    return () => w.cancelIdleCallback?.(id)
  }
  const id = window.setTimeout(run, 1500)
  return () => window.clearTimeout(id)
}

export const preloadSettingsWhenIdle = (timeout = 3000) => whenIdle(preloadSettings, timeout)
export const preloadAdminWhenIdle = (timeout = 3000) => whenIdle(preloadAdmin, timeout)
