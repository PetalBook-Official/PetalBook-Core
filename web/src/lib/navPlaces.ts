// Where the person was in each place of the phone's bar (Home, Notifications, Me), and how far down: a press on another
// entry goes back there, a press on the same one goes to its root and then to the top. In memory only, and of one
// person in one space: what was open is forgotten with either.
//
// On every width it also keeps the scroll of each entry of the history (a new page opens at the top, Back and Forward
// where it was), and the page the administration was entered from, which its way back leads to.
//
// The browser's back stays the browser's. The app's scroll is the window's, and what a page shows is often still being
// read when its address is there, so a scroll is put back as the page grows (restoreScroll).

import { useCallback, useEffect, useLayoutEffect, useRef } from 'react'
import { useLocation, useNavigate, useNavigationType } from 'react-router'
import { isSettingsPath } from '@/components/settings/useSettings'
import { SHELL_ATTR } from '@/components/editor/keyboardShell'
import { activeEntry, isDocumentPath, type NavPlace } from './navEntries'
import { isAdminPath } from './realm'

interface Kept {
  to: string
  // The entry of the history it was last at, which its scroll is kept under.
  key: string
}

// Where a press is going, how far down it was there, and the root to fall back to if the page is gone.
interface Going {
  to: string
  y: number
  root: string | null
}

const memory = {
  person: '',
  space: '',
  places: new Map<NavPlace, Kept>(),
  scrolls: new Map<string, number>(),
  going: null as Going | null,
}

export function forgetPlaces() {
  memory.places.clear()
  memory.scrolls.clear()
  memory.going = null
}

// The page the administration was entered from. In this tab's session storage, so that a reload keeps it; a browser
// that refuses storage keeps it while the page is open.
export interface AdminReturn {
  to: string
  y: number
}
const RETURN_KEY = 'pb.admin.return'
let returnHere: string | null = null

function keepReturn(value: AdminReturn & { person: string; tenant: string }) {
  returnHere = JSON.stringify(value)
  try {
    sessionStorage.setItem(RETURN_KEY, returnHere)
  } catch {
    // Kept in memory.
  }
}

// Only for the person and the organization it was left in, and only an address of the app.
export function adminReturn(person: string, tenant: string): AdminReturn | null {
  let raw = returnHere
  try {
    raw = sessionStorage.getItem(RETURN_KEY) ?? raw
  } catch {
    // What is in memory.
  }
  if (!raw) return null
  try {
    const v = JSON.parse(raw) as Partial<AdminReturn & { person: string; tenant: string }>
    if (v.person !== person || v.tenant !== tenant || typeof v.to !== 'string' || typeof v.y !== 'number') return null
    if (!v.to.startsWith('/') || v.to.startsWith('//') || isAdminPath(v.to)) return null
    return { to: v.to, y: v.y }
  } catch {
    return null
  }
}

export function forgetAdminReturn() {
  returnHere = null
  try {
    sessionStorage.removeItem(RETURN_KEY)
  } catch {
    // Nothing was kept there.
  }
}

// The next move to `ret.to` puts its scroll back; `root` is where to go if that page is gone.
export function returnTo(ret: AdminReturn, root: string) {
  memory.going = { to: ret.to, y: ret.y, root: ret.to === root ? null : root }
}

const isPlace = (id: string): id is NavPlace => id === 'home' || id === 'notifications' || id === 'me'
const still = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches

const RESTORE_MS = 1000

// Scrolls to `y`, again each time the page grows, for a second at most; what the person does ends it, and so does a
// window of another width, where `y` is another place (lib/keepPlace). Returns what stops it.
export function restoreScroll(y: number): () => void {
  // (A scrollbar that comes with the page's length changes the one, a page too wide for a moment the other.)
  const root = document.documentElement
  const [page, screen] = [root.clientWidth, window.innerWidth]
  const go = () => {
    if (root.clientWidth === page || window.innerWidth === screen) window.scrollTo({ top: y, behavior: 'instant' })
    else stop()
  }
  const sized = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(go)
  const hands = ['touchstart', 'wheel', 'keydown', 'pointerdown'] as const
  const stop = () => {
    sized?.disconnect()
    clearTimeout(timer)
    hands.forEach((e) => window.removeEventListener(e, stop, true))
  }
  const timer = setTimeout(stop, RESTORE_MS)
  hands.forEach((e) => window.addEventListener(e, stop, { capture: true, passive: true }))
  sized?.observe(document.body)
  go()
  return stop
}

// Told by a page whose address leads nowhere (any more).
let onGone: (() => void) | null = null
export function usePlaceGone(gone = true) {
  useEffect(() => {
    if (gone) onGone?.()
  }, [gone])
}

// What the bar does with its places, and the history's scrolls with them. `person`, `tenant` and `space` say whose they
// are.
export function useNavPlaces({
  places,
  person,
  tenant,
  space,
}: {
  // Only where there is a bar: elsewhere no place is kept.
  places: boolean
  person: string
  tenant: string
  space: string
}) {
  const location = useLocation()
  const type = useNavigationType()
  const navigate = useNavigate()
  const { key, pathname } = location
  const addr = pathname + location.search + location.hash
  // A move that takes a page's place and is to start at its top (Back with nothing before it, BackButton).
  const top = type === 'REPLACE' && (location.state as { top?: boolean } | null)?.top === true
  const active = activeEntry(pathname)

  // The entry of the history on the screen; null while the settings lie over it, or before its page is.
  const here = useRef<string | null>(null)
  // The page under the settings, and the last page there was.
  const last = useRef<{ addr: string; pathname: string; key: string } | null>(null)
  const covered = useRef(false)
  // The place that was come back to (whose address may be gone).
  const returned = useRef<{ key: string; root: string } | null>(null)
  const stop = useRef<(() => void) | null>(null)

  useLayoutEffect(() => {
    const who = `${person}|${tenant}`
    // A press that is under way is kept: a move to another organization is one.
    if (memory.person !== who) {
      memory.places.clear()
      memory.scrolls.clear()
    }
    // A space that was not known yet is not another one.
    else if (memory.space !== space && memory.space !== '') memory.places.clear()
    memory.person = who
    memory.space = space
    if (isSettingsPath(pathname)) {
      covered.current = true
      here.current = null
      return
    }
    const uncovered = covered.current && last.current?.addr === addr
    const first = last.current === null
    const before = last.current
    const moved = before?.pathname !== pathname
    const same = here.current === key
    covered.current = false
    here.current = key
    last.current = { addr, pathname, key }
    // A document is not a place to come back to: it has no bar, so a press could only lead there and Back out again.
    if (places && isPlace(active) && !isDocumentPath(pathname)) memory.places.set(active, { to: addr, key })
    if (before && !isAdminPath(before.pathname) && isAdminPath(pathname))
      keepReturn({ to: before.addr, y: memory.scrolls.get(before.key) ?? 0, person, tenant })
    const want = memory.going?.to === addr ? memory.going : null
    memory.going = null
    // The page held under the settings is as it was; the first one is the browser's to place.
    if (uncovered || first || same) return
    stop.current?.()
    stop.current = null
    returned.current = want?.root ? { key, root: want.root } : null
    const y = want
      ? want.y
      : type === 'POP'
        ? memory.scrolls.get(key)
        : (type === 'PUSH' || top) && moved && !location.hash
          ? 0
          : undefined
    if (y !== undefined) stop.current = restoreScroll(y)
  }, [places, person, tenant, space, addr, key, pathname, location.hash, top, active, type])

  useEffect(() => {
    // The browser would scroll the page that is still on the screen; it does so again for a reload.
    window.history.scrollRestoration = 'manual'
    const onScroll = () => {
      if (here.current !== null && !document.documentElement.hasAttribute(SHELL_ATTR))
        memory.scrolls.set(here.current, window.scrollY)
    }
    const onHide = () => void (window.history.scrollRestoration = 'auto')
    const onShow = () => void (window.history.scrollRestoration = 'manual')
    window.addEventListener('scroll', onScroll, { passive: true })
    window.addEventListener('pagehide', onHide)
    window.addEventListener('pageshow', onShow)
    onGone = () => {
      const from = returned.current
      if (!from || from.key !== here.current) return
      returned.current = null
      navigate(from.root, { replace: true })
    }
    return () => {
      onGone = null
      onHide()
      stop.current?.()
      window.removeEventListener('scroll', onScroll)
      window.removeEventListener('pagehide', onHide)
      window.removeEventListener('pageshow', onShow)
    }
  }, [navigate])

  // A press on a place of the bar, whose root is `root`.
  return useCallback(
    (place: NavPlace, root: string) => {
      const bare = (p: string) => p.replace(/(.)\/+$/, '$1')
      if (active === place) {
        if (bare(addr) !== bare(root)) {
          memory.going = { to: root, y: 0, root: null }
          navigate(root)
        } else window.scrollTo({ top: 0, behavior: still() ? 'instant' : 'smooth' })
        return
      }
      const kept = memory.places.get(place)
      const to = kept?.to ?? root
      memory.going = { to, y: kept ? (memory.scrolls.get(kept.key) ?? 0) : 0, root: kept && to !== root ? root : null }
      navigate(to)
    },
    [active, addr, navigate],
  )
}
