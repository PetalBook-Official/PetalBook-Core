import { useCallback, useContext, useMemo, useState } from 'react'
import { matchPath, parsePath, useLocation, useNavigate } from 'react-router'
import { HeldSpace, rememberSpace, useActiveSpace, useSession } from '@/api/hooks'
import { useIsMobile } from '@/hooks/use-mobile'
import { belowPath, settingsPath, settingsPlace, type BelowId, type SectionId } from './sections'

// Carried in the location state of the settings address: where the person was,
// so closing returns there (and a deep link, which has none, closes to home).
export interface SettingsState {
  from?: string
  // The space they are of, once a section was changed in them (useHeldSettingsSpace).
  space?: string
  // The page was opened from the list of a narrow window, which is the entry before it.
  list?: boolean
  // A page below a section was opened from that section, which is the entry before it.
  section?: boolean
  // How many entries of the settings are under this one: the list, a section.
  steps?: number
}

// How far back the entry is that the settings were opened from.
export const outOfSettings = (state: SettingsState | null) => -1 - (state?.steps ?? 0)

// Opens the settings dialog on a section (the first one there is, without one).
// Moving between sections replaces the entry, so a single "back" or Close
// leaves settings whatever was visited inside. In a narrow window the list has an entry of its own under the page, and
// at any width a section has one under a page below it (useOpenBelow).
export function useOpenSettings() {
  const navigate = useNavigate()
  const { replace, state } = useSettingsLink()
  return useCallback(
    (section?: SectionId, space?: string, hash = '') =>
      void navigate(section ? settingsPath(section, space) + hash : '/settings', { state, replace }),
    [navigate, state, replace],
  )
}

// The way in that names no page ("Settings"): the list in a narrow window, the person's first page in a wide one.
export function useOpenSettingsFront() {
  const open = useOpenSettings()
  const narrow = useIsMobile()
  const accounts = useSession().data?.mode === 'accounts'
  return useCallback(() => open(narrow ? undefined : accounts ? 'profile' : 'preferences'), [open, narrow, accounts])
}

// For a link into the settings, what `useOpenSettings` does for a button: where to come back to is kept, and a move
// inside the settings replaces the entry and stays with their space.
export function useSettingsLink(): { replace: boolean; state: SettingsState } {
  const location = useLocation()
  const space = useContext(HeldSpace)
  return useMemo(() => {
    if (!isSettingsPath(location.pathname))
      return { replace: false, state: { from: location.pathname + location.search + location.hash } }
    // (What takes the place of a page below a section is not below it.)
    const state: SettingsState = { ...(location.state as SettingsState | null), section: undefined }
    return { replace: true, state: space ? { ...state, space } : state }
  }, [location, space])
}

// Opens a page below a section from that section: an entry of its own, so that back leads to the section.
export function useOpenBelow(section: SectionId, below: BelowId) {
  const navigate = useNavigate()
  const { state } = useSettingsLink()
  return useCallback(() => {
    const opened: SettingsState = { ...state, list: undefined, section: true, steps: (state.steps ?? 0) + 1 }
    void navigate(belowPath(section, below), { state: opened })
  }, [navigate, state, section, below])
}

// For what leaves the app for a sign-in elsewhere and comes back to a section: the same space's, by the address, or by
// the space used last when it failed (the server's address for that names none).
export function useOutside(section: SectionId): { back: string; leave: (url: string) => void } {
  const space = useContext(HeldSpace)
  return {
    back: settingsPath(section, space ?? undefined),
    leave: (url) => {
      if (space) rememberSpace(space)
      window.location.assign(url)
    },
  }
}

// Whether an address is the settings dialog's: `/settings`, `/settings/<section>` or a page below a section, nothing
// else (that is not-found).
export const isSettingsPath = (pathname: string) => settingsPlace(pathname) !== null

// A move that only puts the settings dialog over the page, or takes it away again: the page stays mounted (see
// layout/AppPages), so it is not being left, and what guards leaving it has nothing to ask.
export function isSettingsHop(
  current: { pathname: string; search: string; hash: string; state: unknown },
  next: { pathname: string; search: string; hash: string; state: unknown },
): boolean {
  const here = current.pathname + current.search + current.hash
  const there = next.pathname + next.search + next.hash
  if (isSettingsPath(next.pathname))
    return isSettingsPath(current.pathname) || (next.state as SettingsState | null)?.from === here
  return isSettingsPath(current.pathname) && (current.state as SettingsState | null)?.from === there
}

// The space the open settings are of. It is said by their entry in the history, so that a reload, back and forward and
// another tab find the same one:
// - the address of a link to a space's settings names it (`?space=<id>`; the account data has such an address too);
// - a move between sections keeps it in the state;
// - else it is the one of the page they were opened from.
// An entry that says nothing is of the space the settings were already of, or this tab's. A name that is not one of the
// person's spaces is kept, and the settings say that it does not exist (useActiveSpace). `at` is null while they are
// closed.
export function useHeldSettingsSpace(
  at: { search: string; state: unknown; key: string } | null,
  moved: boolean,
): string | null {
  // Not while the tab's space may be one only an administrator may open, still asked for: the first one stands in for
  // it then.
  const { id: now, resolving } = useActiveSpace()
  const id = resolving ? null : now
  const [held, setHeld] = useState<{ space: string; from?: string; key: string } | null>(null)
  if (!at) {
    if (held) setHeld(null)
    return null
  }
  const state = at.state as SettingsState | null
  const from = state?.from
  const page = from ? matchPath({ path: '/s/:space', end: false }, parsePath(from).pathname ?? '') : null
  // Back and forward (`moved` is false) may come to settings opened at another time over the same page.
  const kept = held && held.from === from && (moved || held.key === at.key) ? held.space : null
  const space = new URLSearchParams(at.search).get('space') ?? state?.space ?? kept ?? page?.params.space ?? id
  if (space && (space !== held?.space || from !== held.from || at.key !== held.key))
    setHeld({ space, from, key: at.key })
  return space
}
