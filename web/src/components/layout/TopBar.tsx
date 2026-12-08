import { createContext, useContext, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { NotificationBell } from '@/components/notifications/NotificationBell'
import { topBarFrame, topBarPanelFrame } from './topBarStyles'
import { SidebarToggle } from './SidebarToggle'
import { FOLD_MAX, pickFold } from './topBarFold'

// The step the bar is on (topBarFold), for the menus that are drawn outside it: what the bar has folded away is in them.
const FoldContext = createContext(0)
export const useBarFold = () => useContext(FoldContext)

// The strip above every page: sidebar toggle on the left (only while the sidebar is hidden), the page's own
// title and actions beside it, and the bell of the notification centre at the end. The bar never runs over: it
// measures itself and folds its controls step by step (see topBarFold) until they fit, whatever the width of the page
// beside the sidebar and whatever the words in it.
// The `panel` variant heads a side panel (a peek): the same folding, without the sidebar toggle or the bell, and
// part of the panel rather than stuck to the top of the window.
export function TopBar({
  children,
  actions,
  variant = 'page',
}: {
  children?: ReactNode
  actions?: ReactNode
  variant?: 'page' | 'panel'
}) {
  const panel = variant === 'panel'
  const bar = useRef<HTMLElement>(null)
  const end = useRef<HTMLDivElement>(null)
  const title = useRef<HTMLDivElement>(null)
  const [fold, setFold] = useState(0)

  useLayoutEffect(() => {
    const el = bar.current
    if (!el) return
    let shown = -1
    const fit = () => {
      const step = pickFold((s) => {
        el.dataset.fold = String(s)
        // The title area too: a title with a least width (the trail's names) that does not fit runs over its neighbours,
        // not off the bar's edge, so the bar alone would not see it.
        const head = title.current
        return el.scrollWidth <= el.clientWidth && (!head || head.scrollWidth <= head.clientWidth + 1)
      }, FOLD_MAX)
      el.dataset.fold = String(step)
      if (step !== shown) {
        shown = step
        setFold(step)
      }
    }
    fit()
    if (typeof ResizeObserver === 'undefined') return
    // The width of the page changing, or what is in the bar (a longer status, another language, a title that cannot
    // shrink): the bar, its actions, the title area and what is in it (which may grow while the area itself does not).
    let frame = 0
    const refit = () => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(fit)
    }
    const watch = new ResizeObserver(refit)
    watch.observe(el)
    if (end.current) watch.observe(end.current)
    const head = title.current
    const watchTitle = () => {
      if (!head) return
      watch.observe(head)
      for (const child of head.children) watch.observe(child)
    }
    watchTitle()
    // A title whose parts come and go (a crumb, a status): what arrives is watched too, and the bar fits again.
    const parts =
      head && typeof MutationObserver !== 'undefined'
        ? new MutationObserver(() => {
            watchTitle()
            refit()
          })
        : null
    if (head) parts?.observe(head, { childList: true })
    return () => {
      cancelAnimationFrame(frame)
      watch.disconnect()
      parts?.disconnect()
    }
  }, [])

  return (
    <header ref={bar} data-fold="0" className={`@container/topbar ${panel ? topBarPanelFrame : topBarFrame}`}>
      {!panel && <SidebarToggle where="topbar" />}
      {/* A panel's start is its own controls, which never shrink: the actions fold instead. */}
      <div
        ref={title}
        className={
          panel ? 'flex shrink-0 items-center gap-2' : 'flex min-w-28 flex-1 items-center gap-2 fold-4:min-w-16'
        }
      >
        {children}
      </div>
      <div ref={end} className={`flex shrink-0 items-center gap-1.5 fold-3:gap-1 ${panel ? 'ml-auto' : ''}`}>
        <FoldContext.Provider value={fold}>{actions}</FoldContext.Provider>
        {!panel && <NotificationBell />}
      </div>
    </header>
  )
}
