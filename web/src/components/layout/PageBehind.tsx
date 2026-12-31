import { useMemo, type ReactNode } from 'react'
import { UNSAFE_LocationContext as LocationContext, parsePath, useLocation, useNavigationType } from 'react-router'
import { useActiveSpace } from '@/api/hooks'
import { isSettingsPath, type SettingsState } from '@/components/settings/useSettings'

// The place the settings were opened from, if it is a place of the app.
export function placeOf(from: string | undefined): string | null {
  if (!from || !from.startsWith('/') || from.startsWith('//') || isSettingsPath(from)) return null
  return from === '/' ? null : from
}

// What stands beside the pages (the sidebar) goes by the address of the page that is seen: while the settings are open
// that is the page behind them (AppPages), so its mark does not leave the page's row and come back.
export function PageBehind({ children }: { children: ReactNode }) {
  const real = useLocation()
  const navigationType = useNavigationType()
  const open = isSettingsPath(real.pathname)
  const { id } = useActiveSpace()
  const from = open ? placeOf((real.state as SettingsState | null)?.from) : null
  const target = open ? (from ?? (id ? `/s/${encodeURIComponent(id)}` : null)) : null
  const seen = useMemo(() => {
    if (target === null) return { location: real, navigationType }
    const { pathname = '/', search = '', hash = '' } = parsePath(target)
    return { location: { pathname, search, hash, state: null, key: 'behind', mask: undefined }, navigationType }
  }, [target, real, navigationType])
  return <LocationContext.Provider value={seen}>{children}</LocationContext.Provider>
}
