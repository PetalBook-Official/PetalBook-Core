import { Component, createRef, memo, useMemo, useState, type ReactNode } from 'react'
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
import { prepareSlide, readySlide, sliding, startSlide, stopSlide } from '@/components/ui/slide'
import { useIsMobile } from '@/hooks/use-mobile'
import { useStepInPage } from '@/lib/layers'
import { stepTo } from '@/lib/pageMotion'
import { isAdminPath, realmOf } from '@/lib/realm'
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

// Whether the last step was drawn by the browser: then the page is simply there.
let drawn = false

// Each step of the router's is told once, while the page that is left still stands: on a phone it slides (ui/slide), in the
// administration, into it and out of it as well. The settings are no step of the page under them.
class PageStep extends Component<{ real: Location; type: Held['navigationType']; page: string; children: ReactNode }> {
  private at = createRef<HTMLSpanElement>()
  private main = () => this.at.current?.closest('main') ?? null

  private step() {
    const { real, type } = this.props
    const top = (real.state as { top?: boolean } | null)?.top === true
    const way = stepTo(type, top, (window.history.state as { idx?: number } | null)?.idx)
    drawn = way === 'none'
    return { way, redirect: type === 'REPLACE' && !top }
  }
  componentDidMount() {
    this.step()
    readySlide()
  }
  getSnapshotBeforeUpdate(prev: { real: Location; page: string }) {
    const { real, page } = this.props
    const step = prev.real === real ? null : this.step()
    if (prev.page === page || !step) return null
    const { way, redirect } = step
    if (way === 'deeper' || way === 'back') prepareSlide(this.main(), way === 'back')
    // (A redirect goes on with the move that led to it.)
    else if (!redirect) stopSlide()
    return null
  }
  componentDidUpdate() {
    startSlide(this.main())
  }
  componentWillUnmount() {
    stopSlide()
  }
  render() {
    return (
      <>
        <span ref={this.at} hidden />
        {this.props.children}
      </>
    )
  }
}
const ADMIN = 'admin'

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

  // A page that is opened comes in, also one that is there at once; a change of what is asked of it (a sort, a filter,
  // the words of a search) is the same page. Inside the administration the frame stands, and its page does this
  // (admin/AdminPage); between two of its scopes a phone has no crossing, and this does.
  const path = behind?.location.pathname ?? ''
  // (A page that is peeked at covers its list on a phone, and is one too.)
  const peek = new URLSearchParams(behind?.location.search).get('peek')
  const page = peek === null ? path : `${path}?peek`
  const phone = useIsMobile()
  const frame = !isAdminPath(path) ? path : phone ? realmOf(path) : ADMIN
  const opening = useOpening<HTMLDivElement>(frame, undefined, () => drawn || sliding())

  return (
    <PageStep real={real} type={navigationType} page={page}>
      {/* No box of its own: the page is laid out as if it were drawn here; inert while the dialog is open. */}
      <div ref={opening} className="contents" inert={open}>
        {behind && (
          <LocationContext.Provider value={behind}>
            <Page routes={routes} />
          </LocationContext.Provider>
        )}
      </div>
      {open && <HeldSpace.Provider value={settingsSpace}>{dialog}</HeldSpace.Provider>}
    </PageStep>
  )
}
