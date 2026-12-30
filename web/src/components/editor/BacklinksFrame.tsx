import { useCallback, useEffect, useLayoutEffect, useRef, type ReactNode } from 'react'
import { X } from 'lucide-react'
import { PanelHead } from '@/components/ui/layerHead'
import { Button } from '@/components/ui/button'
import { t } from '@/i18n'
import { standsNow } from '@/lib/backing'
import { useLayer } from '@/lib/layers'
import { ScrollDown } from '@/components/ui/scroll-down'

export interface BacklinksFrameProps {
  onClose: () => void
  overlay?: boolean
  // Closing: the exit animation runs before the panel is taken away.
  leaving?: boolean
}

// The place of the backlinks beside the page, with its name and the way to close it. It is not part of their chunk:
// while that cannot be read, it is said in here.
//
// On a narrow screen (`overlay`) it covers the page: a backdrop behind it closes it, so does Esc, and the focus
// goes into it while it is open and back to where it was when it closes.
export function BacklinksFrame({
  onClose,
  overlay = false,
  leaving = false,
  children,
}: BacklinksFrameProps & { children: ReactNode }) {
  const close = useRef(onClose)
  useEffect(() => {
    close.current = onClose
  })
  // It goes with the finger of a phone's back.
  const parts = useLayer(overlay && !leaving, onClose)
  // Beside the page now, also when that came about under the finger (a tablet that is turned).
  useLayoutEffect(() => {
    if (!overlay) standsNow(parts)
  }, [overlay, parts])
  const ref = useRef<HTMLElement>(null)
  const panel = useCallback(
    (el: HTMLElement | null) => {
      ref.current = el
      parts.take('popup', el)
    },
    [parts],
  )
  const ground = useCallback((el: HTMLElement | null) => parts.take('scrim', el), [parts])
  useEffect(() => {
    if (!overlay) return
    const before = document.activeElement instanceof HTMLElement ? document.activeElement : null
    ref.current?.focus()
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.key !== 'Escape' || e.isComposing) return
      e.preventDefault()
      close.current()
    }
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('keydown', onKey)
      if (before?.isConnected) before.focus()
    }
  }, [overlay])
  return (
    <>
      {overlay && (
        <div
          ref={ground}
          data-testid="backlinks-backdrop"
          aria-hidden="true"
          onClick={onClose}
          className={`fixed inset-0 top-(--topbar-h) z-30 bg-black/10 ${leaving ? 'pointer-events-none duration-base ease-leave animate-out fill-mode-forwards fade-out-0' : 'duration-slow ease-move animate-in fade-in-0'}`}
        />
      )}
      <aside
        ref={panel}
        data-back-way="right"
        tabIndex={-1}
        aria-label={t.pageLinks.backlinks}
        inert={leaving}
        className={`fixed top-(--topbar-h) right-0 bottom-0 z-30 flex w-[calc(20rem+var(--safe-right))] max-w-[calc(100%-3rem)] flex-col border-l bg-background pr-(--safe-right) pb-(--bottom-inset) shadow-lg outline-none lg:shadow-none ${leaving ? 'duration-base ease-leave animate-out fill-mode-forwards slide-out-to-right-8 fade-out-0 max-md:slide-out-to-right max-md:fade-out-100' : 'duration-slow ease-move animate-in slide-in-from-right-8 fade-in-0 max-md:slide-in-from-right max-md:fade-in-100'}`}
      >
        <PanelHead className="px-3 [--fade-ground:var(--background)]">
          <h2 className="flex-1 text-sm font-medium">{t.pageLinks.backlinks}</h2>
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            onClick={onClose}
            title={t.pageLinks.backlinksClose}
            aria-label={t.pageLinks.backlinksClose}
          >
            <X />
          </Button>
        </PanelHead>
        <ScrollDown className="min-h-0 flex-1 px-3 py-2">{children}</ScrollDown>
      </aside>
    </>
  )
}
