import { useEffect } from 'react'
import { installAppUpdate } from '@/lib/appUpdate'

// Follows the desktop app's updates for as long as the app is on the screen.
export function UpdateHost() {
  useEffect(() => installAppUpdate(), [])
  return null
}
