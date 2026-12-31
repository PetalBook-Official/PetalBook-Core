import { createContext, use, useCallback, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { Steps } from '@/components/ui/motion'
import { useInnerStep } from '@/components/ui/question'
import { tk } from '@/i18n/kept'
import { useLayer } from '@/lib/layers'
import { cn } from '@/lib/utils'
import type { Change } from './changeVersions'
import { ChangeView } from './ChangeView'

/** For the window: a change takes more room than a list. */
export const withChangeWide = 'has-data-[slot=change-view]:sm:max-w-2xl!'

const scrollTo = (box: Element, top: number) => void (box.scrollTop = top)

const Look = createContext<((change: Change, from: HTMLElement) => void) | null>(null)
/** Shows one change in the window that this is in; null where there is none for it (WithChange). */
export const useLook = () => use(Look)

// A window with a list of changes, of which each can be looked at in the same window. What it holds stays as it is
// meanwhile, out of sight: what was opened in it, how far it was scrolled, and where the keyboard was. Escape and the
// back of a phone go back to it first.
export function WithChange({
  children,
  className = '',
  back = tk.diff.back,
  onLeave,
}: {
  children: ReactNode
  // Of the box around the parts, a column.
  className?: string
  back?: string
  onLeave?: () => void
}) {
  const [change, setChange] = useState<Change | null>(null)
  const on = change !== null
  const kept = useRef<{ from: HTMLElement; scrolled: [Element, number][] } | null>(null)
  const list = useRef<HTMLDivElement>(null)
  const look = useCallback((next: Change, from: HTMLElement) => {
    const boxes: Element[] = []
    for (let box = from.parentElement; box; box = box.parentElement) {
      boxes.push(box)
      if (box.hasAttribute('data-layer')) break
    }
    kept.current = { from, scrolled: boxes.filter((b) => b.scrollTop > 0).map((b) => [b, b.scrollTop]) }
    setChange(next)
  }, [])
  const close = useCallback(() => setChange(null), [])
  useLayer(on, close)
  useInnerStep(on ? close : null)
  // Before it is drawn, so that nothing jumps.
  useLayoutEffect(() => {
    const was = kept.current
    if (!was) return
    if (on) {
      // The window itself may scroll: a change begins at its top.
      for (const [box] of was.scrolled) if (!list.current?.contains(box)) scrollTo(box, 0)
      return
    }
    kept.current = null
    for (const [box, top] of was.scrolled) scrollTo(box, top)
    // (What was looked at may have been sent meanwhile, and its row gone.)
    ;(was.from.isConnected ? was.from : list.current)?.focus({ preventScroll: true })
  }, [on])
  const column = cn('flex flex-col gap-4', className)
  return (
    <Look value={look}>
      <Steps step={on ? 'change' : 'list'} depth={on ? 1 : 0} className={column}>
        <div ref={list} tabIndex={-1} hidden={on} className={cn(column, 'outline-none', className && 'shrink!')}>
          {children}
        </div>
        {change && (
          <div data-slot="change-view" className={cn(column, className && 'shrink!')}>
            <ChangeView change={change} onBack={close} back={back} onLeave={onLeave} />
          </div>
        )}
      </Steps>
    </Look>
  )
}
