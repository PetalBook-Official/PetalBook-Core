import { useEffect } from 'react'
import { useNavigate } from 'react-router'
import { useSession } from '@/api/hooks'
import { viewAsId } from '@/lib/viewAs'

// Option/Alt+Shift+D opens the drop area from any page, as Alt+Shift+N opens the quick note (browsers keep the
// Ctrl/⌘+Shift letters for themselves). Only where there is a drop area: a signed-in person of a server with accounts,
// and not in a view as another person.
export function useDropAvailable(): boolean {
  const s = useSession().data
  return s?.mode === 'accounts' && !!s.user && viewAsId() === null
}

export function DropShortcut() {
  const available = useDropAvailable()
  const navigate = useNavigate()
  useEffect(() => {
    if (!available) return
    const onKey = (e: KeyboardEvent) => {
      if (
        e.defaultPrevented ||
        e.isComposing ||
        !e.altKey ||
        !e.shiftKey ||
        e.metaKey ||
        e.ctrlKey ||
        e.code !== 'KeyD'
      )
        return
      // Another dialog (or the phone's drawer) is on screen: no second place opens over it.
      if (document.querySelector('[role="dialog"], [role="alertdialog"]')) return
      e.preventDefault()
      void navigate('/drop')
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [available, navigate])
  return null
}
