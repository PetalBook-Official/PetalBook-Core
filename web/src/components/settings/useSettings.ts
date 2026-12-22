import { useCallback, useMemo } from 'react'
import { useLocation, useNavigate } from 'react-router'
import { rememberSpace } from '@/api/hooks'
import { settingsPath, type SectionId } from './sections'

// Carried in the location state of the settings address: where the person was,
// so closing returns there (and a deep link, which has none, closes to home).
export interface SettingsState {
  from?: string
}

// Opens the settings dialog on a section (the first one there is, without one).
// Moving between sections replaces the entry, so a single "back" or Close
// leaves settings whatever was visited inside.
export function useOpenSettings() {
  const navigate = useNavigate()
  const location = useLocation()
  return useCallback(
    (section?: SectionId) => {
      const inSettings = location.pathname.startsWith('/settings')
      const state: SettingsState = inSettings
        ? ((location.state as SettingsState | null) ?? {})
        : { from: location.pathname + location.search + location.hash }
      navigate(section ? settingsPath(section) : '/settings', { state, replace: inSettings })
    },
    [navigate, location],
  )
}

// For a link into the settings, what `useOpenSettings` does for a button: where to come back to is kept, and a move
// inside the settings replaces the entry.
export function useSettingsLink(): { replace: boolean; state: unknown } {
  const location = useLocation()
  return isSettingsPath(location.pathname)
    ? { replace: true, state: location.state }
    : { replace: false, state: { from: location.pathname + location.search + location.hash } satisfies SettingsState }
}

// Whether an address is the settings dialog's: `/settings` or `/settings/<section>`, nothing deeper (that is not-found).
export const isSettingsPath = (pathname: string) => /^\/settings(\/[^/]+)?\/?$/.test(pathname)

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

// A link may name the space whose settings it opens: `/settings/general?space=<id>#space-export-title` (the address the
// account data gives for exporting a space). The space is taken as the one used last, which is what the settings read when
// the address has none, so the dialog and the page behind it are that space's. A name that is not one of the person's
// spaces changes nothing they see: the settings fall back to the first space, as for any last space that is gone.
export function useSettingsSpace(location: { pathname: string; search: string }): void {
  const id = isSettingsPath(location.pathname) ? new URLSearchParams(location.search).get('space') : null
  useMemo(() => {
    if (id) rememberSpace(id)
  }, [id])
}
