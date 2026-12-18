import type { ComponentType } from 'react'

// The settings dialog is a chunk of its own. Reading it when a person clicks makes the click wait, so it is read
// before: once the app is idle after its first load, and when a pointer or the keyboard reaches a way in. Not on a
// connection that says it is saving data or is as slow as 2g: there the chunk is read when it is asked for.

interface Connection {
  saveData?: boolean
  effectiveType?: string
}

// Whether this connection can spare a read nobody asked for yet.
export function mayPreload(): boolean {
  const c = (navigator as { connection?: Connection }).connection
  if (!c) return true
  return c.saveData !== true && !/(^|-)2g$/.test(c.effectiveType ?? '')
}

// The one read, shared by the route's lazy() and by every earlier call; a failed read is let go so a later one can try.
let settings: Promise<unknown> | null = null
// The dialog once it is read. A component that is there when it is drawn is drawn at once: one that has to be waited for
// (React.lazy) shows its fallback first, and the browser's reveal of what was waited for is held back for a moment.
let ready: ComponentType | null = null
export const settingsReady = (): ComponentType | null => ready
export const chunks = { settings: () => import('@/components/settings/SettingsRoute') }
export function loadSettings(): ReturnType<typeof chunks.settings> {
  const read = chunks.settings()
  settings = read
  read.then(
    (m) => {
      ready = m.default
    },
    () => {},
  )
  read.catch(() => {
    if (settings === read) settings = null
  })
  return read
}

// Reads the settings chunk ahead of the click (a no-op on a connection that should not).
export function preloadSettings(): void {
  if (settings || !mayPreload()) return
  void loadSettings().catch(() => {})
}

// For a way into the settings: spread on the link or button.
export const settingsPreload = { onPointerEnter: preloadSettings, onFocus: preloadSettings }

// When the app is idle after its first load; the timeout is the most it waits for the browser to be.
export function preloadSettingsWhenIdle(timeout = 3000): () => void {
  const w = window as {
    requestIdleCallback?: (f: () => void, o?: { timeout: number }) => number
    cancelIdleCallback?: (id: number) => void
  }
  if (typeof w.requestIdleCallback === 'function') {
    const id = w.requestIdleCallback(preloadSettings, { timeout })
    return () => w.cancelIdleCallback?.(id)
  }
  const id = window.setTimeout(preloadSettings, 1500)
  return () => window.clearTimeout(id)
}
