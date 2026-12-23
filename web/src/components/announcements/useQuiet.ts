import { useSyncExternalStore } from 'react'
import { keyboardOpen, typing } from '@/hooks/use-keyboard-open'
import { anyLayerOpen, onLayers } from '@/lib/layers'
import { SHELL_ATTR } from '@/components/editor/keyboardShell'

// Whether the row above the app may change by itself (docs/design/motion.md, "Row above the app"): no field or editor
// has the focus, nothing is laid over the page, and the on-screen keyboard is down. Text must never move under the hand.
export type Calm = 'quiet' | 'busy' | 'keyboard'

const calm = (): Calm => (keyboardOpen() ? 'keyboard' : typing() || anyLayerOpen() ? 'busy' : 'quiet')

function subscribe(changed: () => void) {
  // The focus moves from field to field through nothing: what it comes to rest on is read.
  const later = () => void setTimeout(changed)
  const vv = window.visualViewport
  const shell = new MutationObserver(changed)
  shell.observe(document.documentElement, { attributes: true, attributeFilter: [SHELL_ATTR] })
  document.addEventListener('focusin', later)
  document.addEventListener('focusout', later)
  vv?.addEventListener('resize', changed)
  const offLayers = onLayers(later)
  return () => {
    shell.disconnect()
    document.removeEventListener('focusin', later)
    document.removeEventListener('focusout', later)
    vv?.removeEventListener('resize', changed)
    offLayers()
  }
}

export const useCalm = (): Calm => useSyncExternalStore(subscribe, calm, () => 'quiet' as const)
