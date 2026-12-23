import { createContext, useContext, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { NotificationBell } from '@/components/notifications/NotificationBell'
import { DownloadsButton } from '@/components/downloads/DownloadsButton'
import { topBarFrame, topBarPanelFrame } from './topBarStyles'
import { WindowButtons } from './WindowButtons'
import { useTitleBar, useTitleRow } from '@/lib/titleBar'
import { FOLD_MAX, pickFold } from './topBarFold'
import { arrive, leaveName } from '@/components/ui/arrive'
import { useScrolledUnder, type Under } from '@/lib/scrolledUnder'
import { BarGroup } from './BarStrip'

// The step the bar is on (topBarFold), for the menus that are drawn outside it: what the bar has folded away is in them.
const FoldContext = createContext(0)
export const useBarFold = () => useContext(FoldContext)

// How many buttons each group of the bar shows at this step: one alone is a circle, and none is nothing (bars.css).
function countGroups(bar: HTMLElement) {
  for (const group of bar.querySelectorAll<HTMLElement>('[data-slot="bar-group"]')) {
    const shown = [...group.children].filter((el) => {
      const { display, position } = getComputedStyle(el)
      // (A menu that is open puts guards for the focus beside its button, out of the flow.)
      return display !== 'none' && position !== 'fixed' && position !== 'absolute'
    })
    group.dataset.n = String(shown.length)
  }
}

// What goes under the bar of a page: the page in the window, or, while the keyboard is up and in a panel, in the
// scroller after the bar.
const beside = (bar: HTMLElement) => bar.parentElement?.querySelector(':scope > [data-keyboard-scroller]')
const underPage: Under = (bar) => ({ box: beside(bar), window: true })
const underPanel: Under = (bar) => ({ box: beside(bar), window: false })

// The strip above every page: sidebar toggle on the left (only while the sidebar is hidden; in a window without a title
// bar, the group it belongs to, see WindowButtons), the page's own
// title and actions beside it, and at the end the downloads of a shell that keeps them and the bell of the notification
// center. The bar never runs over: it measures itself and folds its controls step by step (see topBarFold) until they fit, whatever the width of the page
// beside the sidebar and whatever the words in it.
// The `panel` variant heads a side panel (a peek): the same folding, without the sidebar toggle, the downloads or the
// bell, and part of the panel rather than stuck to the top of the window.
export function TopBar({
  children,
  actions,
  actionsKey = '',
  variant = 'page',
  under,
}: {
  children?: ReactNode
  actions?: ReactNode
  // Which set of actions this is: when another takes its place, it fades in.
  actionsKey?: string
  variant?: 'page' | 'panel'
  // What scrolls under the bar, where that is not the page itself: another bar under this one has the fade then.
  under?: Under
}) {
  const panel = variant === 'panel'
  const bar = useRef<HTMLElement>(null)
  const end = useRef<HTMLDivElement>(null)
  const title = useRef<HTMLDivElement>(null)
  const [fold, setFold] = useState(0)
  useScrolledUnder(bar, under ?? (panel ? underPanel : underPage))
  // In a window without a title bar the bar is the window's top row, and leaves room for the controls at its end. The
  // room is a child of its own, so that the bar's fit counts it: padding at the end is not part of what overflows.
  const row = useTitleRow(!panel)
  const room = useRef<HTMLDivElement>(null)
  const set = useRef(actionsKey)
  useLayoutEffect(() => {
    if (set.current === actionsKey) return
    set.current = actionsKey
    if (end.current) arrive([...end.current.children])
  }, [actionsKey])
  // Another bar with the same name in it goes on with it: the name does not fade in twice.
  useLayoutEffect(() => {
    const el = title.current
    return () => void (el && leaveName(el))
  }, [])
  const titleBar = useTitleBar()
  const controlsAtEnd = titleBar.end && !panel
  // ...and a part free of buttons to drag the window by, unless a banner is what drags it.
  const grab = titleBar.on && !titleBar.banner && !panel

  useLayoutEffect(() => {
    const el = bar.current
    if (!el) return
    let shown = -1
    const fit = () => {
      const step = pickFold((s) => {
        el.dataset.fold = String(s)
        countGroups(el)
        // The title area too: a title with a least width (the trail's names) that does not fit runs over its neighbors,
        // not off the bar's edge, so the bar alone would not see it.
        const head = title.current
        // And the bar's own end, which may keep clear of the system's status or a strip beside the page: what runs into
        // that room does not count as running over.
        const last = end.current?.getBoundingClientRect().right ?? 0
        const edge = el.getBoundingClientRect().right - parseFloat(getComputedStyle(el).paddingRight || '0')
        return (
          el.scrollWidth <= el.clientWidth &&
          (panel || last <= edge + 1) &&
          (!head || head.scrollWidth <= head.clientWidth + 1)
        )
      }, FOLD_MAX)
      el.dataset.fold = String(step)
      countGroups(el)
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
    if (room.current) watch.observe(room.current)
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
  }, [controlsAtEnd, grab, panel])

  return (
    <header
      ref={bar}
      data-fold="0"
      data-stands="frame"
      className={`@container/topbar ${panel ? topBarPanelFrame : topBarFrame}`}
      {...row}
    >
      {!panel && <WindowButtons where="topbar" />}
      {/* A panel's start is its own controls, which never shrink: the actions fold instead. */}
      <div
        ref={title}
        data-slot="bar-title"
        data-stands="name"
        className={
          panel ? 'flex shrink-0 items-center gap-2' : 'flex min-w-28 flex-1 items-center gap-2 fold-4:min-w-16'
        }
      >
        {children}
      </div>
      {/* The bar folds to keep it; on the last step, where nothing is left to fold, it gives way. */}
      {grab && <div aria-hidden="true" data-slot="grab-room" className="w-20 shrink-0 self-stretch fold-4:shrink" />}
      <div
        ref={end}
        data-slot="bar-end"
        data-stands="frame"
        className={`flex shrink-0 items-center gap-1.5 fold-3:gap-1 ${panel ? 'ml-auto' : ''}`}
      >
        <FoldContext.Provider value={fold}>{actions}</FoldContext.Provider>
        {!panel && (
          <BarGroup>
            <DownloadsButton />
            <NotificationBell />
          </BarGroup>
        )}
      </div>
      {controlsAtEnd && (
        <div
          ref={room}
          aria-hidden="true"
          data-slot="controls-room"
          // It has a height: an empty box without one is not counted in what overflows. It reaches over the bar's own
          // padding to the window's edge: short of it, the bell could come that much under the controls and still fit.
          className="-mr-3 w-(--row-r) shrink-0 self-stretch"
        />
      )}
    </header>
  )
}
