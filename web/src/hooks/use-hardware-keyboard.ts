import { useSyncExternalStore } from 'react'
import { onHardwareKeyboard, shellNow } from '@/lib/shell'

// Whether the app says that a keyboard is connected to the device (docs/design/apps.md §7.8). It says so once to a page that
// begins to listen, and on each change: so it is listened to once, for as long as the page is there.
let shell: object | null = null
let present = false
const listeners = new Set<() => void>()
function subscribe(listener: () => void) {
  listeners.add(listener)
  if (shell !== shellNow()) {
    shell = shellNow()
    present = false
    const from = shell
    onHardwareKeyboard((next) => {
      if (from !== shell) return
      present = next
      listeners.forEach((f) => f())
    })
  }
  return () => void listeners.delete(listener)
}

export const useHardwareKeyboard = () => useSyncExternalStore(subscribe, () => present && shell === shellNow())
