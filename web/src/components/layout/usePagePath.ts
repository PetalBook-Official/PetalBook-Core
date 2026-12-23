import { useState } from 'react'
import { useLocation } from 'react-router'
import { isSettingsPath, type SettingsState } from '@/components/settings/useSettings'

// The address of the page on the screen: while the settings lie over one, that page's and not the dialog's.
export function usePagePath(): string {
  const { pathname, state } = useLocation()
  const settings = isSettingsPath(pathname)
  const [last, setLast] = useState(pathname)
  if (!settings && last !== pathname) setLast(pathname)
  if (!settings) return pathname
  const from = (state as SettingsState | null)?.from
  return from?.startsWith('/') && !from.startsWith('//') ? from.split(/[?#]/)[0]! : last
}
