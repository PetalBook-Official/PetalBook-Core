import { chunk } from './chunk'

// The settings dialog and the administration are chunks of their own. Reading one when a person clicks makes the click
// wait, so it is read before (lib/chunk, `ahead`): when a pointer or the keyboard reaches a way in, and the settings once
// the app is idle after its first load.

export const chunks = {
  settings: () => import('@/components/settings/SettingsRoute'),
  admin: () => import('@/components/admin/AdminRoute'),
}

export const SettingsRoute = chunk(() => chunks.settings())
export const preloadSettings = (): void => SettingsRoute.ahead()

// For a way into the settings: spread on the link or button.
export const settingsPreload = { onPointerEnter: preloadSettings, onFocus: preloadSettings }

// The administration's code, not its data: pointing at a menu costs the server nothing. It is not read at start, as most
// people never open it.
export const AdminRoute = chunk(() => chunks.admin())
export const preloadAdmin = (): void => AdminRoute.ahead()

// For a way into the administration (a finger has no hover: its touch is the first sign of it).
export const adminPreload = { onPointerEnter: preloadAdmin, onPointerDown: preloadAdmin, onFocus: preloadAdmin }

// When the app is idle; the timeout is the most it waits for the browser to be. Returns what calls it off.
export function whenIdle(run: () => void, timeout: number): () => void {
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
