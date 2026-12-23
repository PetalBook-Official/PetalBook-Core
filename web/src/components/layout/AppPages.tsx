import { memo, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import {
  UNSAFE_LocationContext as LocationContext,
  parsePath,
  useLocation,
  useNavigationType,
  useRoutes,
  type Location,
  type RouteObject,
} from 'react-router'
import { HeldSpace, useActiveSpace } from '@/api/hooks'
import { useOpening } from '@/components/ui/motion'
import { useStepInPage } from '@/lib/layers'
import { startOf, stepTo, type Way } from '@/lib/pageMotion'
import { isAdminPath } from '@/lib/realm'
import { isSettingsPath, useHeldSettingsSpace, type SettingsState } from '@/components/settings/useSettings'

type Held = React.ContextType<typeof LocationContext>

// The app's pages, drawn from the address the page was last at. Settings is an address of its own (`/settings/…`: a link,
// a reload and the old addresses all work), but it is a dialog over a page, not a page: while it is open the page it was
// opened from stays mounted behind it, under the location it had (so its effects, queries and an open editor with its
// text and scroll are left as they were), and closing returns to it. Opened by an address (a link, a reload) there is
// no such page: the home of the space is drawn behind it.
function Routed({ routes }: { routes: RouteObject[] }) {
  return useRoutes(routes)
}
// Nothing here changes unless the page's own location or routes do: a move between sections of the settings does not
// draw the page behind it again.
const Page = memo(Routed)

// The place the dialog was opened from, if it is a place of the app.
function placeOf(from: string | undefined): string | null {
  if (!from || !from.startsWith('/') || from.startsWith('//') || isSettingsPath(from)) return null
  return from === '/' ? null : from
}

export function AppPages({ routes, dialog }: { routes: RouteObject[]; dialog: ReactNode }) {
  const real = useLocation()
  const navigationType = useNavigationType()
  const open = isSettingsPath(real.pathname)
  useStepInPage(open, true)
  const fresh = useMemo<Held>(() => ({ location: real, navigationType }), [real, navigationType])
  // The last place that was not settings, kept as it was (the same location object) for the page to stay under.
  const [held, setHeld] = useState<Held | null>(null)
  // Coming back from the dialog is the same place (history gives it its key again): the page is not told it moved.
  const live = held && !open && held.location.key === real.key ? held : fresh
  if (!open && held !== live) setHeld(live)

  const settingsSpace = useHeldSettingsSpace(open ? real : null, navigationType !== 'POP')
  const { id: space, resolving } = useActiveSpace(settingsSpace)
  const from = open ? placeOf((real.state as SettingsState | null)?.from) : null
  const target = open ? (from ?? (space && !resolving ? `/s/${encodeURIComponent(space)}` : null)) : null
  const behind = useMemo<Held | null>(() => {
    if (!open) return live
    if (!target) return null
    const h = held?.location
    if (h && h.pathname + h.search + h.hash === target) return held
    const p = parsePath(target)
    const location: Location = {
      pathname: p.pathname ?? '/',
      search: p.search ?? '',
      hash: p.hash ?? '',
      state: null,
      key: 'behind',
      mask: undefined,
    }
    return { location, navigationType: 'POP' as Held['navigationType'] }
  }, [open, live, held, target])

  // Which way the last step went, each step told once: before the page it leads to comes in.
  const way = useRef<Way>('level')
  useLayoutEffect(() => {
    const top = (real.state as { top?: boolean } | null)?.top === true
    way.current = stepTo(navigationType, top, (window.history.state as { idx?: number } | null)?.idx)
  }, [real, navigationType])

  // A page that is opened comes in, also one that is there at once; a change of what is asked of it (a sort, a filter,
  // the words of a search) is the same page. Inside the administration the frame stands, and its page does this
  // (admin/AdminPage).
  const path = behind?.location.pathname ?? ''
  const wasAdmin = useRef(false)
  const opening = useOpening<HTMLDivElement>(isAdminPath(path) ? 'admin' : path, undefined, () => ({
    // (A crossing has a motion of its own: ui/motion, Crossover.)
    from: isAdminPath(path) || wasAdmin.current ? undefined : startOf(way.current),
    still: way.current === 'none',
  }))
  useLayoutEffect(() => {
    wasAdmin.current = isAdminPath(path)
  }, [path])

  return (
    <>
      {/* No box of its own: the page is laid out as if it were drawn here; inert while the dialog is open. */}
      <div ref={opening} className="contents" inert={open}>
        {behind && (
          <LocationContext.Provider value={behind}>
            <Page routes={routes} />
          </LocationContext.Provider>
        )}
      </div>
      {open && <HeldSpace.Provider value={settingsSpace}>{dialog}</HeldSpace.Provider>}
    </>
  )
}
