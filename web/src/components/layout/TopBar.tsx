import { createContext, useContext, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { flushSync } from 'react-dom'
import { useLocation, useNavigationType } from 'react-router'
import { TRAIL_NARROW } from '@/lib/folders'
import { NotificationBell } from '@/components/notifications/NotificationBell'
import { DownloadsButton } from '@/components/downloads/DownloadsButton'
import { topBarFrame, topBarPanelFrame } from './topBarStyles'
import { BackButton, useCanGoBack, type Up } from './BackButton'
import { useBarMove } from './topBarMove'
import { useCoarsePointer } from '@/hooks/use-coarse-pointer'
import { useIsMobile } from '@/hooks/use-mobile'
import { isDocumentPath, isFolderPath, isHomePath } from '@/lib/navEntries'
import { WindowButtons } from './WindowButtons'
import { useTitleBar, useTitleRow } from '@/lib/titleBar'
import { BarRecount, countGroups, FOLD_MAX, pickFold } from './topBarFold'
import { refold, standing, widthBeside } from './topBarRefold'
import { useSidebarState } from '@/components/ui/sidebar'
import { motionOk, SIDE } from '@/lib/motion'
import { arrive, leaveName } from '@/components/ui/arrive'
import { drawnStep } from '@/lib/swiped'
import { useScrolledUnder, type Under } from '@/lib/scrolledUnder'
import { BarGroup } from './BarStrip'

// The step the bar is on (topBarFold), for the menus that are drawn outside it: what the bar has folded away is in them.
const FoldContext = createContext(0)
export const useBarFold = () => useContext(FoldContext)

// The step the last bar like this one came to: the next one most likely comes to the same.
const lastFold = new Map<string, number>()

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
// Below 768 px a document or a folder has Back at the start in the place of the sidebar's button and of the path, and a wide
// screen that is mainly touched shows the same Back after that button on a page that can go back, never on home. It is
// the first thing in the title's place.
// The `panel` variant heads a side panel (a peek): the same folding, without the sidebar toggle, the downloads or the
// bell, and part of the panel rather than stuck to the top of the window.
export function TopBar({
  children,
  actions,
  actionsKey = '',
  variant = 'page',
  under,
  up = '/',
  onBack,
  ownBack = false,
  drawer = true,
}: {
  children?: ReactNode
  actions?: ReactNode
  // Which set of actions this is: when another takes its place, it fades in.
  actionsKey?: string
  variant?: 'page' | 'panel'
  // What scrolls under the bar, where that is not the page itself: another bar under this one has the fade then.
  under?: Under
  // Where Back goes when the app has no page before this one.
  up?: Up
  // Closes what is open over the page, in the place of going back.
  onBack?: () => void
  // The page has Back on a phone though it is no document.
  ownBack?: boolean
  // False where a phone's bar has no button for the drawer: a space's home has its capsule there (SpaceCapsule).
  drawer?: boolean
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
  // (By a shell's word alone the bar ends before them, as it does before the system's status: --row-end.)
  const controlsAtEnd = titleBar.on && titleBar.end && !panel
  const { pathname } = useLocation()
  const phone = useIsMobile()
  const coarse = useCoarsePointer()
  const canGoBack = useCanGoBack()
  const doc = isDocumentPath(pathname)
  // What has a path on a wide screen has Back alone on a narrow one, whatever it is worked with.
  const backOnly = doc || isFolderPath(pathname) || ownBack
  // A window without a title bar has its own Back and Forward in the group of its buttons (WindowButtons).
  const back = !panel && !titleBar.on && (phone ? backOnly : coarse && !isHomePath(pathname) && (doc || canGoBack))
  // ...and a part free of buttons to drag the window by, unless a banner is what drags it.
  const grab = titleBar.on && !titleBar.banner && !panel

  // For what comes into a group that is not laid out, or leaves one empty: the bar's size does not tell of either.
  const [recount] = useState(() => () => void (bar.current && countGroups(bar.current)))

  // What the fit tells where Back and the name stand (topBarMove).
  const kept = useRef<() => void>(() => {})

  // While the sidebar moves the bar has the step of where it goes (topBarRefold), and is not fitted on the way.
  const sidebar = useSidebarState()
  const fitNow = useRef<(width?: number) => number>(() => 0)
  // The step it came to at each width: what is in the title may need less there than it does now (the path).
  const settled = useRef(new Map<number, number>())
  const going = useRef<{ running: Animation[]; timer: number } | null>(null)
  const from = useRef<ReturnType<typeof standing> | null>(null)
  const [turn, setTurn] = useState(0)

  useLayoutEffect(() => {
    const el = bar.current
    if (!el) return
    let shown = -1
    // `width`: as it will be at that width.
    const fit = (width?: number) => {
      if (width !== undefined) {
        el.style.width = `${width}px`
        el.toggleAttribute('data-narrowing', width < TRAIL_NARROW)
      }
      // With less motion every change of size still takes a moment (index.css): not while it is measured.
      el.dataset.measuring = ''
      const like = `${panel}|${!!el.querySelector('[data-slot="bar-back"]')}|${el.clientWidth}`
      const known = width === undefined ? undefined : settled.current.get(el.clientWidth)
      const step =
        known ??
        pickFold(
          (s) => {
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
          },
          FOLD_MAX,
          lastFold.get(like),
        )
      if (width === undefined) {
        lastFold.set(like, step)
        settled.current.set(el.clientWidth, step)
      }
      el.dataset.fold = String(step)
      countGroups(el)
      delete el.dataset.measuring
      if (width !== undefined) {
        el.style.width = ''
        el.removeAttribute('data-narrowing')
      }
      if (step !== shown) {
        shown = step
        setFold(step)
      }
      // (On the way to another width Back and the name are still where they stood.)
      if (width === undefined) kept.current()
      return step
    }
    fitNow.current = fit
    fit()
    if (typeof ResizeObserver === 'undefined') return
    // The width of the page changing, or what is in the bar (a longer status, another language, a title that cannot
    // shrink): the bar, its actions, the title area and what is in it (which may grow while the area itself does not).
    let frame = 0
    const refit = () => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => {
        if (!going.current) fit()
      })
    }
    const watch = new ResizeObserver(refit)
    watch.observe(el)
    if (end.current) watch.observe(end.current)
    if (room.current) watch.observe(room.current)
    const head = title.current
    // The page's own parts stand in a box of their own beside Back (data-slot="bar-name"): watched as its children are.
    const name = head?.querySelector(':scope > [data-slot="bar-name"]')
    const watchTitle = () => {
      if (!head) return
      watch.observe(head)
      for (const child of head.children) watch.observe(child)
      for (const child of name?.children ?? []) watch.observe(child)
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
    // (Deep: a trail that gets more names keeps the size of its box where the names already fill it.)
    if (name) parts?.observe(name, { childList: true, subtree: true })
    return () => {
      cancelAnimationFrame(frame)
      watch.disconnect()
      parts?.disconnect()
    }
  }, [controlsAtEnd, grab, panel])

  const folded = useRef(0)
  const stood = useRef(sidebar)
  useLayoutEffect(() => {
    const was = stood.current
    stood.current = sidebar
    const [el, actions] = [bar.current, end.current]
    if (!was || !sidebar || was === sidebar || !el || !actions || panel || !motionOk()) return
    from.current = standing(actions)
    going.current?.running.forEach((m) => m.cancel())
    window.clearTimeout(going.current?.timer)
    going.current = null
    folded.current = fitNow.current(widthBeside(el, sidebar === 'expanded'))
    // (Once what the step changes is drawn.)
    setTurn((n) => n + 1)
  }, [sidebar, panel])
  useLayoutEffect(() => {
    const [actions, was] = [end.current, from.current]
    from.current = null
    if (!actions || !was) return
    const running = refold(actions, was)
    const timer = window.setTimeout(() => {
      // (A width that is still held would be measured.)
      const there = standing(actions)
      running.forEach((m) => m.cancel())
      going.current = null
      const step = flushSync(() => fitNow.current())
      if (step === folded.current) return
      // It came to another step after all: its buttons go there as well.
      folded.current = step
      from.current = there
      // (Before the next picture.)
      flushSync(() => setTurn((n) => n + 1))
    }, SIDE.ms)
    going.current = { running, timer }
  }, [turn])
  useLayoutEffect(() => () => window.clearTimeout(going.current?.timer), [])

  const keep = useBarMove(bar, `${back}`, phone || coarse, useNavigationType() === 'POP' && drawnStep() === true)
  useLayoutEffect(() => {
    kept.current = keep
  }, [keep])

  return (
    <header
      ref={bar}
      data-fold="0"
      data-stands="frame"
      className={`@container/topbar ${panel ? topBarPanelFrame : topBarFrame}`}
      {...row}
    >
      {!panel && <WindowButtons where="topbar" drawer={drawer} />}
      {/* A panel's start is its own controls, which never shrink: the actions fold instead. */}
      <div
        ref={title}
        data-slot="bar-title"
        data-stands="name"
        className={
          panel
            ? 'flex shrink-0 items-center gap-2'
            : // With Back in it on a phone, the least width is that much more, or no name would be left; on the last step no
              // more than Back and the save state take (bars.css), so that large text does not run over the screen. A phone
              // without Back asks for little: home has no "…" menu, so what folded away there would be gone.
              `flex flex-1 items-center gap-2 ${phone && back ? 'min-w-48 fold-4:min-w-[min(7rem,max(calc(var(--bar-button,2.25rem)*2+0.75rem),30vw))]' : back ? 'min-w-28 fold-4:min-w-24' : phone ? 'min-w-16' : 'min-w-28 fold-4:min-w-16'}`
        }
      >
        {panel ? (
          children
        ) : (
          <>
            {back && <BackButton up={up} onBack={onBack} />}
            <div data-slot="bar-name" className="flex min-w-0 flex-1 items-center gap-2">
              {children}
            </div>
          </>
        )}
      </div>
      {/* The bar folds to keep it; on the last step, where nothing is left to fold, it gives way. */}
      {grab && <div aria-hidden="true" data-slot="grab-room" className="w-20 shrink-0 self-stretch fold-4:shrink" />}
      <div
        ref={end}
        data-slot="bar-actions"
        data-stands="frame"
        className={`flex shrink-0 items-center gap-1.5 fold-3:gap-1 ${panel ? 'ml-auto' : ''}`}
      >
        <FoldContext.Provider value={fold}>{actions}</FoldContext.Provider>
        {!panel && (
          <BarRecount value={recount}>
            <BarGroup>
              <DownloadsButton />
              <NotificationBell />
            </BarGroup>
          </BarRecount>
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
