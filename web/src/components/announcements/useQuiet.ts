import { useSyncExternalStore } from 'react'
import { keyboardOpen, typing } from '@/hooks/use-keyboard-open'
import { anyLayerOpen, onLayers } from '@/lib/layers'
import { SHELL_ATTR } from '@/components/editor/keyboardShell'

// Whether the notice at the top may change by itself (docs/design/motion.md, "The notice at the top"): no field or editor
// has the focus, nothing is laid over the page, and the on-screen keyboard is down. Text must never move under the hand.
export type Calm = 'quiet' | 'busy' | 'keyboard'

const calm = (): Calm => (keyboardOpen() ? 'keyboard' : typing() || anyLayerOpen() ? 'busy' : 'quiet')

function subscribe(changed: () => void) {
  // The focus moves from field to field through nothing: what it comes to rest on is read.
  const later = () => void setTimeout(changed)
  const marks = new MutationObserver(changed)
  marks.observe(document.documentElement, { attributes: true, attributeFilter: [SHELL_ATTR, 'data-keyboard'] })
  document.addEventListener('focusin', later)
  document.addEventListener('focusout', later)
  const offLayers = onLayers(later)
  return () => {
    marks.disconnect()
    document.removeEventListener('focusin', later)
    document.removeEventListener('focusout', later)
    offLayers()
  }
}

export const useCalm = (): Calm => useSyncExternalStore(subscribe, calm, () => 'quiet' as const)
