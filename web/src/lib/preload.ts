import { connection } from '@/api/exchange'
import { chunk, mayReadAhead } from './chunk'
import { inShell } from './shell'

// The pages are chunks of their own. Reading one when a person clicks makes the click wait, and is not possible once the
// connection has gone, so it is read before (lib/chunk, `ahead`): the usual ones after each other once the app is idle
// after its first page (readUsualWhenIdle), the administration when a pointer or the keyboard reaches a way in.

export const chunks = {
  home: () => import('@/components/home/HomePage'),
  // The editor drags in Tiptap, ProseMirror and the Markdown pipeline.
  page: () => import('@/pages/PageEditor'),
  table: () => import('@/components/table/TableView'),
  viewTools: () => import('@/components/views/ViewTools'),
  settings: () => import('@/components/settings/SettingsRoute'),
  admin: () => import('@/components/admin/AdminRoute'),
}

export const HomePage = chunk(() => chunks.home())
export const PageEditor = chunk(() => chunks.page())
export const TableView = chunk(() => chunks.table())
export const ViewTools = chunk(() => chunks.viewTools())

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

// What the person did last, and how long after it nothing is read: what is read is also run, and a key pressed meanwhile
// would wait for that.
export const usualPace = { calm: 1_000, look: 250, longest: 10_000 }
const HANDS = ['keydown', 'pointerdown', 'wheel', 'touchmove'] as const
// The first page is still being read.
const WAITING = '[data-slot="code-wait"], [data-slot="page-fallback"], main [data-skeleton]'

// Reads the code of the usual pages (the home page, a document with its editor, the lists' table and tools, the settings;
// the lists and the search are in the app itself): one after the other, each when the browser is idle and the person has
// done nothing for a moment, and not before the first page is there. Not on a connection that is to be spared. When the
// connection goes, the rest is read when it is back. In an app the code is in the package, and only the settings are read,
// so that they open at once.
export function readUsualWhenIdle(): () => void {
  if (inShell()) return preloadSettingsWhenIdle()
  const left = [HomePage, PageEditor, TableView, ViewTools, SettingsRoute]
  const began = performance.now()
  let touched = -Infinity
  let off = () => {}
  const onHand = () => void (touched = performance.now())
  HANDS.forEach((e) => window.addEventListener(e, onHand, { capture: true, passive: true }))
  const stop = () => {
    off()
    off = () => {}
    HANDS.forEach((e) => window.removeEventListener(e, onHand, true))
  }
  const later = () => {
    const timer = setTimeout(next, usualPace.look)
    off = () => clearTimeout(timer)
  }
  const next = () => {
    while (left[0]?.ready()) left.shift()
    if (left.length === 0) return stop()
    const now = performance.now()
    const drawn = document.querySelector(WAITING) === null || now - began > usualPace.longest
    if (!drawn || now - touched < usualPace.calm) return later()
    off = whenIdle(read, 3000)
  }
  const read = () => {
    // Somebody typed while the browser was waited for.
    if (performance.now() - touched < usualPace.calm) return later()
    const [part] = left
    let on = true
    off = () => void (on = false)
    const failed = () => void (off = connection.onBack(next))
    if (navigator.onLine === false) return failed()
    if (!mayReadAhead()) return stop()
    void part.quietly().then(async () => {
      if (on && part.ready()) return later()
      // Gone with a build that is over: that is found out when it is asked for.
      const reached = await connection.sure()
      if (on) (reached ? stop : failed)()
    })
  }
  off = whenIdle(next, 3000)
  return stop
}
