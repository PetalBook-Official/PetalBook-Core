import { useEffect, useRef } from 'react'

interface Watcher {
  onclose: (() => void) | null
  destroy: () => void
}

// Android's back closes what lies over the page, where the browser says so (CloseWatcher); elsewhere nothing changes.
export function useCloseWatcher(on: boolean, close: () => void) {
  const latest = useRef(close)
  useEffect(() => {
    latest.current = close
  })
  useEffect(() => {
    const Make = (window as { CloseWatcher?: new () => Watcher }).CloseWatcher
    if (!on || !Make) return
    const watcher = new Make()
    watcher.onclose = () => latest.current()
    return () => watcher.destroy()
  }, [on])
}
