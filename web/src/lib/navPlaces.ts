// Where the person was in each place of the phone's bar (Home, Notifications, Me), and how far down: a press on another
// entry goes back there, a press on the same one goes to its root and then to the top. In memory only, and of one
// person in one space: what was open is forgotten with either.
//
// On every width it also keeps the scroll of each entry of the history (a new page opens at the top, Back and Forward
// where it was), and the page the administration was entered from, which its way back leads to.
//
// The browser's back stays the browser's. The app's scroll is the window's, and what a page shows is often still being
// read when its address is there, so a scroll is put back as the page grows (restoreScroll). A shell that keeps pictures
// of pages is told which entry is on the screen and how far down (`nav.page`), and when a page that was come back to is
// there (`nav.back.done`; docs/design/apps.md §7.6).

import { useCallback, useEffect, useLayoutEffect, useRef } from 'react'
import { useLocation, useNavigate, useNavigationType } from 'react-router'
import { isSettingsPath, type SettingsState } from '@/components/settings/useSettings'
import { SHELL_ATTR } from '@/components/editor/keyboardShell'
import { ownPlace, pageScroll } from '@/components/editor/ownScroll'
import { onLanded } from '@/components/ui/arrive'
import { slideNow } from '@/components/ui/slide'
import { backFromRoots, onItsWay, placeOf } from './layers'
import { backArrived, backAwaited, onBackLost, underPicture } from './pageBack'
import { goLevel } from './pageMotion'
import { isPrivate, onPrivate } from './privateEntry'
import { setNavPage, shellGoesBackPages, shellIdentity, type NavPage } from './shell'
import { activeEntry, isDocumentPath, isFirstPath, isHomePath, isRootPath, ME_PATH, type NavPlace } from './navEntries'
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

const keyNow = () => (window.history.state as { key?: string } | null)?.key
const indexNow = () => (window.history.state as { idx?: number } | null)?.idx ?? 0
const isPlace = (id: string): id is NavPlace => id === 'home' || id === 'notifications' || id === 'me'
const still = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches

// How long a page may still grow once its content is there.
const RESTORE_MS = 1000

// A scroll is being put back: what the window is scrolled to meanwhile is not the person's.
let restoring: { end: () => void; go: () => void } | null = null
/** Whether the page on the screen was come back to and is still being put where it was. */
export const isRestoring = () => restoring !== null

const main = () => document.querySelector('[data-slot="sidebar-inset"]') ?? document.body
const settings = () => document.querySelector('[data-slot="settings-dialog"]')
// Whether `page` still waits for its content: a placeholder is on the screen, or anywhere in it where it is too short.
function waits(page: Element, short: boolean): boolean {
  const all = [...page.querySelectorAll('[data-placeholder], [data-slot="code-wait"]')]
  if (short) return all.length > 0
  return all.some((el) => {
    const { top, bottom } = el.getBoundingClientRect()
    return bottom > top && bottom > 0 && top < window.innerHeight
  })
}

// Scrolls to `y`, again each time the page grows, until a second after its content is there (and no picture of a
// shell's lies over it any more); where somebody scrolls it
// ends, and so it does in a window of another width, where `y` is another place (lib/keepPlace). `there` is told once,
// when the content is there and stands where it is to stand. Without `y` nothing is scrolled. `where` is what the content
// is in: the settings, which are not at once there, for one. `ended` is told where the time was up. Returns what stops it.
//
// Who scrolled is not guessed from keys, presses or time: find in page, a selection dragged to the edge or a script may
// scroll whenever they like. The browser moves a page by itself in two ways, and is kept from both meanwhile: it anchors
// nothing, and the page gets no shorter before this has looked. So a page that is not where it was put was scrolled.
export function restoreScroll(
  y: number | undefined,
  there?: () => void,
  where: () => Element | null = main,
  ended?: () => void,
): () => void {
  const me = { end, go }
  // (A scrollbar that comes with the page's length changes the one, a page too wide for a moment the other.)
  const { documentElement: root, body } = document
  const [page, screen] = [root.clientWidth, window.innerWidth]
  let over = y === undefined
  let gone = false
  let put: number | null = null
  let again: ReturnType<typeof setTimeout> | undefined
  let limit: ReturnType<typeof setTimeout> | undefined
  if (!over) restoring = me

  const scrolled = () => {
    // Under the picture of a shell nobody does: what a finger moves there is put back.
    if (put === null || underPicture() || Math.abs(window.scrollY - put) <= 1) return false
    // (A window that got higher leaves less to scroll, and the page at its end.)
    const most = root.scrollHeight - window.innerHeight
    return !(put > most && window.scrollY >= most - 1)
  }
  function go() {
    // Another width; or a phone's keyboard, under which the page scrolls in a box of its own.
    if ((root.clientWidth !== page && window.innerWidth !== screen) || root.hasAttribute(SHELL_ATTR)) return end()
    if (scrolled()) return end()
    root.style.minHeight = ''
    const { scrollHeight } = root
    // (Not where it is there already: it would stop a scroll that is just beginning.)
    if (Math.abs(window.scrollY - y!) > 0.5) window.scrollTo({ top: y, behavior: 'instant' })
    put = window.scrollY
    root.style.minHeight = `${scrollHeight}px`
  }
  const look = () => {
    if (gone) return
    if (!over) go()
    // (It has ended, and looked.)
    if (gone) return
    const short = !over && Math.abs(window.scrollY - y!) > 1
    const page = where()
    clearTimeout(again)
    if (!page) again = setTimeout(look, 50)
    if (!page || waits(page, short)) {
      clearTimeout(limit)
      limit = undefined
      return
    }
    if (!over) limit ??= setTimeout(late, RESTORE_MS)
    if (!short) say()
  }
  // Not while a shell's picture still lies over it: a finger there would move what nobody sees.
  function late() {
    if (underPicture()) return void (limit = setTimeout(late, REST_MS))
    end()
    ended?.()
  }
  function free() {
    over = true
    clearTimeout(limit)
    if (restoring !== me) return
    restoring = null
    root.style.minHeight = ''
    body.style.overflowAnchor = ''
    window.removeEventListener('scroll', onScroll, true)
    window.removeEventListener('input', end, true)
  }
  // Nothing more is put back. Whether the content is there is still looked for.
  function end() {
    if (over) return
    free()
    look()
  }
  function say() {
    if (there) {
      const tell = there
      there = undefined
      tell()
    }
    if (over) stop()
  }
  function stop() {
    if (gone) return
    gone = true
    free()
    sized?.disconnect()
    off()
    clearTimeout(again)
  }
  function onScroll() {
    if (underPicture()) go()
    else if (scrolled()) end()
  }
  const sized = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(look)
  const off = onLanded(look)
  if (!over) {
    body.style.overflowAnchor = 'none'
    // Before what notes the person's scroll hears of it.
    window.addEventListener('scroll', onScroll, { capture: true, passive: true })
    // What is written moves the page as well, and is not to be moved.
    window.addEventListener('input', end, true)
  }
  sized?.observe(body)
  look()
  return stop
}

// What a shell that keeps pictures of pages is told. The scope is made up, and says nothing but that it is another one.
const REST_MS = 150
let scope = { look: '', name: '' }
let scopes = 0
const document_ = Math.random().toString(36).slice(2)
function scopeOf(look: string): string {
  if (scope.name === '' || scope.look !== look) scope = { look, name: `${document_}-${++scopes}` }
  return scope.name
}
let told = ''
// (`coming`: how it comes, which is said once: told again it is the same message without it.)
function tellPage(
  key: string,
  index: number,
  y: number,
  look: string,
  first: boolean,
  coming?: Pick<NavPage, 'how' | 'began' | 'ms' | 'curve'>,
) {
  const page: NavPage = { key, index, scroll: Math.max(0, Math.round(y)), scope: scopeOf(look) }
  if (isPrivate()) page.private = true
  if (first) page.first = true
  const text = JSON.stringify(page)
  if (text !== told) setNavPage({ ...page, ...coming })
  told = text
}
/** Before the shell is told of anything: as in a new document. */
export function forgetTold() {
  told = ''
}

// How often what follows is drawn: once, and not at all outside the app.
let drawn = 0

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
  home = '/',
  look = '',
}: {
  // Only where there is a bar: elsewhere no place is kept.
  places: boolean
  person: string
  tenant: string
  space: string
  // Home's root.
  home?: string
  // What else a picture of a page would be wrong without: the rights, the colors, the language.
  look?: string
}) {
  const location = useLocation()
  const type = useNavigationType()
  const navigate = useNavigate()
  const { key, pathname } = location
  const addr = pathname + location.search + location.hash
  // A move that takes a page's place and is to start at its top (Back with nothing before it, BackButton).
  const top = type === 'REPLACE' && (location.state as { top?: boolean } | null)?.top === true
  const active = activeEntry(pathname)
  const from = isSettingsPath(pathname) ? (location.state as SettingsState | null)?.from : undefined

  // The entry of the history on the screen; null while the settings lie over it, or before its page is.
  const here = useRef<string | null>(null)
  // What the browser called it then: a scroll that comes when it has gone on already is not this one's.
  const named = useRef<string | undefined>(undefined)
  // The page under the settings, and the last page there was.
  const last = useRef<{ addr: string; pathname: string; key: string } | null>(null)
  const covered = useRef(false)
  // The place that was come back to (whose address may be gone).
  const returned = useRef<{ key: string; root: string } | null>(null)
  const stop = useRef<(() => void) | null>(null)
  const stopSettings = useRef<(() => void) | null>(null)
  // What the shell is told: of the entry on the screen, the settings' too.
  const whose = JSON.stringify([person, tenant, space, look])
  // (`visit`: come to again it is another visit of the same entry.)
  const shown = useRef({ key, whose, first: false, index: 0, visit: 0 })
  const rest = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  // Something of the page on the screen was not told, because the history had left it.
  const owing = useRef(false)
  const tell = useCallback((y = pageScroll(), coming?: Pick<NavPage, 'how' | 'began' | 'ms' | 'curve'>) => {
    clearTimeout(rest.current)
    // The history is at another entry already, whose page is not drawn yet: the app would take this for that one's.
    const entry = keyNow()
    owing.current = entry !== undefined && entry !== shown.current.key
    if (owing.current) return
    tellPage(shown.current.key, shown.current.index, y, shown.current.whose, shown.current.first, coming)
  }, [])
  // Two frames: the page has been painted where it stands. (Where nothing is painted, a moment.)
  const arrived = useCallback(() => {
    tell()
    if (!backAwaited()) return
    const page = shown.current.visit
    let said = false
    const say = () => {
      // (Another back may be on its way already: the page it leads to answers for both.)
      const { key, visit } = shown.current
      if (said || visit !== page || onItsWay() || (keyNow() ?? 'default') !== key) return
      said = true
      // What a finger has moved under the picture up to now.
      restoring?.go()
      tell()
      backArrived()
    }
    requestAnimationFrame(() => requestAnimationFrame(say))
    setTimeout(say, 200)
  }, [tell])

  // A page is put back at the place it was left at.
  const putBack = useCallback(
    (key: string, y: number | undefined) => {
      stop.current?.()
      stop.current = restoreScroll(y, arrived, main, () => {
        // It may have stayed too short for its place: where it stands now is where it is left.
        memory.scrolls.set(key, window.scrollY)
        tell()
      })
    },
    [arrived, tell],
  )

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
    named.current = keyNow()
    const other = shown.current.key !== key
    // (By its key: the browser may have gone on already.)
    const { visit } = shown.current
    // A window with the sidebar is used as on a computer: there the gesture leads nowhere, only what is pressed does. (A
    // system whose own back goes to the page, Android's, keeps it.)
    const first = places ? isFirstPath(pathname) : !shellGoesBackPages()
    shown.current = { key, whose, first, index: placeOf(key) ?? indexNow(), visit: other ? visit + 1 : visit }
    // Another entry: how its page comes. A slide has started by now (the pages' effects run before this one), so the
    // shell hears of it as the motion begins.
    const coming: Pick<NavPage, 'how' | 'began' | 'ms' | 'curve'> | undefined = other
      ? (slideNow() ?? { how: 'none' })
      : undefined
    if (other) {
      stopSettings.current?.()
      stopSettings.current = null
    }
    if (isSettingsPath(pathname)) {
      // Only the page they were opened from is kept under them (layout/AppPages).
      covered.current = from !== undefined && from === last.current?.addr
      if (!covered.current) {
        stop.current?.()
        stop.current = null
      }
      here.current = null
      tell(undefined, coming)
      // A back that led here, or that waited for the page they were opened over: they are the answer.
      if (backAwaited()) stopSettings.current ??= restoreScroll(undefined, arrived, settings)
      return
    }
    const uncovered = covered.current && last.current?.addr === addr
    const opening = last.current === null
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
    if (uncovered || opening || same) {
      if (!memory.scrolls.has(key)) memory.scrolls.set(key, window.scrollY)
      tell(undefined, coming)
      // Another way of asking for the same page, or a tree that was made anew.
      if (backAwaited() && (opening || other)) {
        stop.current?.()
        stop.current = restoreScroll(undefined, arrived)
      }
      return
    }
    stop.current?.()
    stop.current = null
    returned.current = want?.root ? { key, root: want.root } : null
    const y = want
      ? want.y
      : type === 'POP'
        ? // One this document has not shown yet opens at its top, or where its address says.
          (memory.scrolls.get(key) ?? (location.hash ? undefined : 0))
        : (type === 'PUSH' || top) && moved && !location.hash
          ? 0
          : undefined
    // A new page is short, and is at its top from the first frame; one that is come back to grows to its place.
    // (Under the picture of a shell a new one is held there as well.)
    const keep = type === 'POP' || (want !== null && want.y > 0) || underPicture()
    if (y !== undefined && !keep) window.scrollTo({ top: y, behavior: 'instant' })
    // Its place, though it may never be scrolled.
    if (!memory.scrolls.has(key)) memory.scrolls.set(key, y ?? window.scrollY)
    // (One that scrolls in its own box is put back there by itself, ownScroll.ts.)
    tell((type === 'POP' ? ownPlace(key) : undefined) ?? y, coming)
    putBack(key, keep ? y : undefined)
  }, [
    places,
    person,
    tenant,
    space,
    whose,
    addr,
    key,
    pathname,
    from,
    location.hash,
    top,
    active,
    type,
    tell,
    arrived,
    putBack,
  ])

  // Once the commit that drew the secret is done (it may have changed the page too), and before it is painted.
  useLayoutEffect(() => onPrivate(() => queueMicrotask(() => tell())), [tell])

  // Android's back is for every page. Where a place begins it leads to Home, and from there out of the app, and not through
  // the places that were pressed before.
  useLayoutEffect(() => {
    if (!places || shellIdentity()?.platform !== 'android') return
    const to = (path: string) => () => {
      goLevel()
      navigate(path, { replace: true, state: { top: true } })
    }
    return backFromRoots((path) => {
      if (!isRootPath(path)) return undefined
      if (isHomePath(path)) return null
      return to(isSettingsPath(path) ? ME_PATH : home)
    })
  }, [places, home, navigate])

  // The app goes from the page: what was a page of it is no longer the person's to be seen.
  useEffect(() => {
    drawn++
    return () => {
      drawn--
      tellPage(keyNow() ?? 'default', indexNow(), 0, `gone ${scopes}`, false)
      // A back that led out of it (to the sign-in) has arrived as well. (Not where it is only made anew.)
      setTimeout(() => drawn === 0 && backArrived(), RESTORE_MS)
    }
  }, [])

  useEffect(() => {
    // The browser would scroll the page that is still on the screen; it does so again for a reload.
    window.history.scrollRestoration = 'manual'
    const onScroll = () => {
      if (
        here.current === null ||
        named.current !== keyNow() ||
        isRestoring() ||
        document.documentElement.hasAttribute(SHELL_ATTR)
      )
        return
      memory.scrolls.set(here.current, window.scrollY)
      clearTimeout(rest.current)
      rest.current = setTimeout(tell, REST_MS)
    }
    // Back from a page that was never drawn: the one before did not go, and nothing else says that it is there.
    const onPop = () => {
      // The entry may say otherwise (lib/ownPicture).
      window.history.scrollRestoration = 'manual'
      const { key } = shown.current
      if (owing.current) tell()
      if (!backAwaited() || (keyNow() ?? 'default') !== key) return
      if (here.current === null) {
        stopSettings.current?.()
        stopSettings.current = restoreScroll(undefined, arrived, settings)
      } else putBack(key, memory.scrolls.get(key))
    }
    const onHide = () => void (window.history.scrollRestoration = 'auto')
    const onShow = (e: PageTransitionEvent) => {
      window.history.scrollRestoration = 'manual'
      if (!e.persisted) return
      forgetTold()
      tell()
    }
    const offLost = onBackLost(onPop)
    window.addEventListener('scroll', onScroll, { passive: true })
    window.addEventListener('popstate', onPop)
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
      offLost()
      onHide()
      stop.current?.()
      stopSettings.current?.()
      clearTimeout(rest.current)
      window.removeEventListener('scroll', onScroll)
      window.removeEventListener('popstate', onPop)
      window.removeEventListener('pagehide', onHide)
      window.removeEventListener('pageshow', onShow)
    }
  }, [navigate, tell, arrived, putBack])

  // A press on a place of the bar, whose root is `root`.
  return useCallback(
    (place: NavPlace, root: string) => {
      const bare = (p: string) => p.replace(/(.)\/+$/, '$1')
      if (active === place) {
        if (bare(addr) !== bare(root)) {
          memory.going = { to: root, y: 0, root: null }
          goLevel()
          navigate(root)
          return
        }
        // It is no longer put back where it was.
        restoring?.end()
        if (here.current !== null) memory.scrolls.set(here.current, 0)
        window.scrollTo({ top: 0, behavior: still() ? 'instant' : 'smooth' })
        return
      }
      const kept = memory.places.get(place)
      const to = kept?.to ?? root
      memory.going = { to, y: kept ? (memory.scrolls.get(kept.key) ?? 0) : 0, root: kept && to !== root ? root : null }
      goLevel()
      navigate(to)
    },
    [active, addr, navigate],
  )
}
