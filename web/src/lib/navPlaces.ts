// Where the person was in each place of the phone's bar (Home, Notifications, Me), and how far down: a press on another
// entry goes back there, a press on the same one goes to its root and then to the top. In memory only, and of one
// person in one space: what was open is forgotten with either.
//
// The browser's back stays the browser's. The app's scroll is the window's, and what a page shows is often still being
// read when its address is there, so a scroll is put back as the page grows (restoreScroll).

import { useCallback, useEffect, useLayoutEffect, useRef } from 'react'
import { useLocation, useNavigate, useNavigationType } from 'react-router'
import { isSettingsPath } from '@/components/settings/useSettings'
import { SHELL_ATTR } from '@/components/editor/keyboardShell'
import { activeEntry, type NavPlace } from './navEntries'

interface Kept {
  to: string
  // The entry of the history it was last at, which its scroll is kept under.
  key: string
}

const memory = { person: '', space: '', places: new Map<NavPlace, Kept>(), scrolls: new Map<string, number>() }

export function forgetPlaces() {
  memory.places.clear()
  memory.scrolls.clear()
}

const isPlace = (id: string): id is NavPlace => id === 'home' || id === 'notifications' || id === 'me'
const still = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches

const RESTORE_MS = 1000

// Scrolls to `y`, again each time the page grows, for a second at most; what the person does ends it. Returns what stops
// it.
export function restoreScroll(y: number): () => void {
  const go = () => window.scrollTo({ top: y, behavior: 'instant' })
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

// What the bar does with its places. `person` and `space` say whose they are; `main` is the page, which fades in.
export function useNavPlaces({
  on,
  person,
  space,
  main,
}: {
  // Only where there is a bar: elsewhere nothing is kept and no scroll is touched.
  on: boolean
  person: string
  space: string
  main: HTMLElement | null
}) {
  const location = useLocation()
  const type = useNavigationType()
  const navigate = useNavigate()
  const { key, pathname } = location
  const addr = pathname + location.search + location.hash
  const active = activeEntry(pathname)

  // The entry of the history on the screen; null while the settings lie over it, or before its page is.
  const here = useRef<string | null>(null)
  // The page under the settings, and the last page there was.
  const last = useRef<{ addr: string; pathname: string } | null>(null)
  const covered = useRef(false)
  // Where a press on the bar is going, and the place it came back to (whose address may be gone).
  const going = useRef<{ to: string; y: number; root: string | null } | null>(null)
  const returned = useRef<{ key: string; root: string } | null>(null)
  const stop = useRef<(() => void) | null>(null)

  useLayoutEffect(() => {
    if (memory.person !== person) forgetPlaces()
    // A space that was not known yet is not another one.
    else if (memory.space !== space && memory.space !== '') memory.places.clear()
    memory.person = person
    memory.space = space
    if (!on) return
    if (isSettingsPath(pathname)) {
      covered.current = true
      here.current = null
      return
    }
    const uncovered = covered.current && last.current?.addr === addr
    const first = last.current === null
    const moved = last.current?.pathname !== pathname
    const same = here.current === key
    covered.current = false
    here.current = key
    last.current = { addr, pathname }
    if (isPlace(active)) memory.places.set(active, { to: addr, key })
    const want = going.current?.to === addr ? going.current : null
    going.current = null
    // The page held under the settings is as it was; the first one is the browser's to place.
    if (uncovered || first || same) return
    stop.current?.()
    stop.current = null
    returned.current = want?.root ? { key, root: want.root } : null
    const y = want
      ? want.y
      : type === 'POP'
        ? memory.scrolls.get(key)
        : type === 'PUSH' && moved && !location.hash
          ? 0
          : undefined
    if (y !== undefined) stop.current = restoreScroll(y)
    if ((want || type === 'POP') && moved && main && typeof main.animate === 'function' && !still())
      main.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 150, easing: 'ease-out' })
  }, [on, person, space, addr, key, pathname, location.hash, active, type, main])

  useEffect(() => {
    if (!on) return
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
  }, [on, navigate])

  // A press on a place of the bar, whose root is `root`.
  return useCallback(
    (place: NavPlace, root: string) => {
      const bare = (p: string) => p.replace(/(.)\/+$/, '$1')
      if (active === place) {
        if (bare(addr) !== bare(root)) {
          going.current = { to: root, y: 0, root: null }
          navigate(root)
        } else window.scrollTo({ top: 0, behavior: still() ? 'instant' : 'smooth' })
        return
      }
      const kept = memory.places.get(place)
      const to = kept?.to ?? root
      going.current = { to, y: kept ? (memory.scrolls.get(kept.key) ?? 0) : 0, root: kept && to !== root ? root : null }
      navigate(to)
    },
    [active, addr, navigate],
  )
}
