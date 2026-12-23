import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useRef } from 'react'
import { useLocation, useNavigate } from 'react-router'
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

// What each entry of the history was, by its place in it, while the administration is on the screen: a list, a page
// opened from one, or another page. Nothing is known of the entries from before it (a reload).
type Kind = ListKey | 'detail' | 'other'
const entries = new Map<number, Kind>()
const entry = () => window.history.state as { idx?: number; key?: string } | null

export function useListEntries(detail: boolean) {
  const { key, pathname } = useLocation()
  useLayoutEffect(() => {
    // With the settings open over the page the entry is theirs.
    if ((entry()?.key ?? 'default') !== key) return
    const list = (Object.keys(LISTS) as ListKey[]).find((k) => LISTS[k].at.test(pathname))
    entries.set(entry()?.idx ?? 0, detail ? 'detail' : (list ?? 'other'))
  }, [key, pathname, detail])
  useEffect(() => () => entries.clear(), [])
}

// Goes to the list: as a step back in the history where the page was opened from it, past the page's own tabs, so that
// the list is as it was left; else the list takes the page's place, at its top.
export function useBackToList(list: ListKey) {
  const navigate = useNavigate()
  return useCallback(() => {
    const here = entry()?.idx ?? 0
    let at = here - 1
    while (entries.get(at) === 'detail') at--
    if (entries.get(at) === list) void navigate(at - here)
    else void navigate(LISTS[list].path, { replace: true, state: { top: true } })
  }, [navigate, list])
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
