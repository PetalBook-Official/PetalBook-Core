import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useRef } from 'react'
import { UNSAFE_DataRouterContext, useLocation, useNavigate, useNavigationType } from 'react-router'
import { useIsMobile } from '@/hooks/use-mobile'
import { useTitleBar } from '@/lib/titleBar'
import { adminPath } from '@/lib/urls'

// The way back from the page of one thing (a person, an organization, a plan) to the list it is in. Below 768 px it is
// the button at the top left, as on every page of the app; from there on it is a row over the page.

// Whether the bar at the top has it. A window without a title bar has a Back and a Forward of its own in that place
// (WindowButtons), which are the history's: there the row stays.
export function useBackInBar(): boolean {
  const phone = useIsMobile()
  return !useTitleBar().on && phone
}

export type ListKey = 'users' | 'tenants'
const LISTS: Record<ListKey, { path: string; at: RegExp }> = {
  users: { path: adminPath('users', 'all'), at: /^\/admin(\/t\/[^/]+)?\/users(\/all)?\/?$/ },
  tenants: { path: adminPath('tenants', 'tenants'), at: /^\/admin\/tenants(\/tenants)?\/?$/ },
}

// Where the list is that a page was opened from, by the key of the page's entry in the history: noted as the page is come
// to, right after its list or after a page that has a note itself (its own tabs). An entry is gone once another takes its
// place, and its key with it, so a note is never read for another page. In this tab's storage, for a reload.
interface Note {
  list: ListKey
  idx: number
}
const NOTES = 'pb.admin.lists'
// More pages than one goes back through.
const MOST = 100
let kept = '[]'

const isNote = (v: unknown): v is [string, Note] => {
  const [key, note] = Array.isArray(v) ? (v as [unknown, Partial<Note> | null]) : []
  return typeof key === 'string' && !!note && note.list! in LISTS && Number.isInteger(note.idx)
}
function notes(): Map<string, Note> {
  try {
    kept = sessionStorage.getItem(NOTES) ?? kept
  } catch {
    // What is in memory.
  }
  try {
    const raw = JSON.parse(kept) as unknown
    return new Map(Array.isArray(raw) ? raw.filter(isNote) : [])
  } catch {
    return new Map()
  }
}
function keep(key: string, note: Note) {
  kept = JSON.stringify([...notes().set(key, note)].slice(-MOST))
  try {
    sessionStorage.setItem(NOTES, kept)
  } catch {
    // Kept in memory.
  }
}

const entry = () => window.history.state as { idx?: number; key?: string } | null
const keyNow = () => entry()?.key ?? 'default'

export function useListEntries(detail: boolean) {
  const { key, pathname } = useLocation()
  const type = useNavigationType()
  // The entry before this one, while the console is on the screen.
  const last = useRef<{ idx: number; key: string; list?: ListKey } | null>(null)
  useLayoutEffect(() => {
    // With the settings open over the page the entry is theirs.
    if (keyNow() !== key || last.current?.key === key) return
    const idx = entry()?.idx ?? 0
    const before = last.current
    const list = detail ? undefined : (Object.keys(LISTS) as ListKey[]).find((k) => LISTS[k].at.test(pathname))
    last.current = { idx, key, list }
    if (!detail || !before || type === 'POP') return
    const next = idx === before.idx + 1
    // (A page that takes another's place has the same list under it.)
    const note = next && before.list ? { list: before.list, idx: before.idx } : notes().get(before.key)
    if (note && (next || idx === before.idx)) keep(key, note)
  }, [key, pathname, detail, type])
}

// How long a press may be on its way (lib/layers gives a step as long).
const ON_ITS_WAY_MS = 5000

// Goes to the list: as a step back in the history where the page was opened from it, past the page's own tabs, so that
// the list is as it was left; else the list takes the page's place, at its top. A second press while the first is on its
// way is none: it would go past the list.
export function useBackToList(list: ListKey) {
  const navigate = useNavigate()
  const router = useContext(UNSAFE_DataRouterContext)?.router
  const { key } = useLocation()
  const pressed = useRef<{ key: string; at: number } | null>(null)
  useEffect(() => {
    pressed.current = null
  }, [key])
  // A page with changes asks, and may be stayed on: then the next press counts.
  useEffect(() => {
    let asks = false
    return router?.subscribe(({ blockers }) => {
      const asked = asks
      asks = [...blockers.values()].some((b) => b.state === 'blocked')
      if (asked && !asks) pressed.current = null
    })
  }, [router])
  return useCallback(() => {
    const now = performance.now()
    if (pressed.current?.key === key && now - pressed.current.at < ON_ITS_WAY_MS) return
    pressed.current = { key, at: now }
    const note = notes().get(keyNow())
    const here = entry()?.idx ?? 0
    if (note?.list === list && note.idx < here) void navigate(note.idx - here)
    else void navigate(LISTS[list].path, { replace: true, state: { top: true } })
  }, [navigate, list, key])
}

// A page with no address of its own (a plan) tells the bar how it is left.
export const BarBackContext = createContext<((back: (() => void) | null) => void) | null>(null)
export function useBarBack(back: () => void) {
  const tell = useContext(BarBackContext)
  const latest = useRef(back)
  useLayoutEffect(() => {
    latest.current = back
  })
  useLayoutEffect(() => {
    tell?.(() => latest.current())
    return () => tell?.(null)
  }, [tell])
}
