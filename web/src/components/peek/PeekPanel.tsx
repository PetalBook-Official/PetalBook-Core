import {
  Component,
  useCallback,
  useEffect,
  useRef,
  useState,
  type ErrorInfo,
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
} from 'react'
import { useSpaceId } from '@/api/hooks'
import { EditorSkeleton } from '@/components/skeletons'
import { TopBar } from '@/components/layout/TopBar'
import type { PeekFrame } from '@/components/editor/editorFrame'
import { MainWidthScope, useColumnWidth, useMainBelow, useMainWidth } from '@/hooks/use-main-width'
import { useIsMobile } from '@/hooks/use-mobile'
import { useModalScope } from '@/hooks/use-modal-scope'
import { t } from '@/i18n'
import { Button } from '@/components/ui/button'
import { useOpening } from '@/components/ui/motion'
import { PeekControls } from './PeekControls'
import { lazyEditorHost, retryEditorChunk } from './editorChunk'
import { NoticeArea } from '@/components/layout/Notice'
import { isChunkLoadError, recoverFromStaleChunk, reloadKeepingWork } from '@/lib/staleChunk'
import { useExitGhost } from '@/components/ui/exitGhost'
import { give } from '@/lib/backing'
import { usePeekContext } from './PeekProvider'
import {
  clampPeekWidth,
  getPeekWidth,
  PEEK_MIN_WIDTH,
  PEEK_STEP,
  PEEK_MAX_WIDTH,
  LISTING_MIN_WIDTH,
  setPeekWidth,
} from './usePeek'

// From this width of the main column the panel stands beside the listing; below it (a tablet) it covers the listing,
// which would otherwise be left with less than a usable column. In a narrow window it covers the listing whole, as a
// page of its own would.
export const DOCK_FROM = 1000
type Stand = 'docked' | 'overlay' | 'cover'

/** The listing and, while a page is peeked, the panel. The listing is a container of its own, so what it shows (the
 *  columns of the cards, the rows of a narrow list) follows the room it has beside the panel; `column` is that room,
 *  for the listing's own decisions (see useColumnWidth). */
export function PeekBeside({
  column,
  setColumn,
  children,
}: {
  column: ReturnType<typeof useColumnWidth>
  setColumn: (el: HTMLElement | null) => void
  children: ReactNode
}) {
  const ctx = usePeekContext()
  const wide = !useMainBelow(DOCK_FROM)
  const phone = useIsMobile()
  const open = !!ctx?.current
  return (
    <div className="flex w-full min-w-0 flex-1">
      {/* Over the listing (a tablet) the panel makes everything else inert itself, the top bar and the sidebar too. */}
      <div ref={setColumn} data-slot="peek-listing" className="@container/main flex min-w-0 flex-1 flex-col">
        <MainWidthScope store={column}>{children}</MainWidthScope>
      </div>
      {open && ctx?.current && (
        <PeekPanel key="peek" id={ctx.current} stand={phone ? 'cover' : wide ? 'docked' : 'overlay'} />
      )}
    </div>
  )
}

const FIELD = 'input, textarea, select, [contenteditable="true"]'
// Something open over or inside the panel that has the keyboard: Escape and the arrows are its own.
const OWN_KEYS = '[role="menu"], [role="dialog"], [role="alertdialog"], [role="listbox"]'

function PeekPanel({ id, stand }: { id: string; stand: Stand }) {
  const docked = stand === 'docked'
  const cover = stand === 'cover'
  // It slides in as it opens, not when the window's width only makes it stand another way.
  const [was, setWas] = useState(stand)
  const [turned, setTurned] = useState(false)
  if (was !== stand) {
    setWas(stand)
    setTurned(true)
  }
  const ctx = usePeekContext()!
  const space = useSpaceId()
  // Another page in the panel fades in, also one that is there at once.
  const frameRef = useOpening<HTMLDivElement>(id)
  const backdropRef = useRef<HTMLDivElement>(null)
  // Closed over the listing, it goes on its way out as a copy, which waits for nothing (docs/design/motion.md).
  const leaveFrame = useExitGhost(undefined, false, true)
  const leaveGround = useExitGhost(undefined, false, true)
  const frameNode = useCallback(
    (el: HTMLDivElement | null) => {
      give(frameRef, el)
      leaveFrame(el)
    },
    [frameRef, leaveFrame],
  )
  const groundNode = useCallback(
    (el: HTMLDivElement | null) => {
      backdropRef.current = el
      leaveGround(el)
    },
    [leaveGround],
  )
  // Over the listing it is a modal dialog: nothing else on the page can be reached until it closes.
  // (Asked for each way on its own: the bars around the page are others in a narrow window.)
  useModalScope(frameRef, [backdropRef], stand === 'overlay')
  useModalScope(frameRef, [backdropRef], cover)
  // The page's name, as its editor reports it (as it is typed, too); until the editor is there, the panel's own. The
  // panel does not read the page for it: that read would be older than the session the editor starts, which would
  // read again (a session starts from a read begun after it was asked for, see useFreshPage).
  const [typed, setTyped] = useState<{ id: string; title: string } | null>(null)
  const title = typed?.id === id ? typed.title : ''
  const label = title.trim() ? title : t.peek.label
  const onTitle = useCallback((title: string) => setTyped({ id, title }), [id])

  const order = ctx.order
  const at = order.indexOf(id)
  const go = (dir: -1 | 1) => {
    const next = at < 0 ? undefined : order[at + dir]
    if (next) ctx.go(next)
  }
  const frame: PeekFrame = {
    kind: 'peek',
    onClose: ctx.close,
    onExpand: ctx.expand,
    onOpenPage: cover ? ctx.visit : ctx.go,
    onPutBack: ctx.go,
    // Only along the rows the listing has loaded: the end of them is the end (nothing more is loaded for it).
    step: cover ? undefined : { prev: at > 0, next: at >= 0 && at < order.length - 1, go },
    onTitle,
    frameRef,
  }

  // The focus goes to the panel when it opens, and back to it when the page in it changes and the focus went with
  // the old page (its bar, with the button that was pressed, is gone).
  useEffect(() => {
    const el = frameRef.current
    if (!el) return
    const active = document.activeElement
    if (!active || active === document.body || !active.isConnected || !el.contains(active))
      el.focus({ preventScroll: true })
  }, [id, frameRef])

  // On close the focus goes back to what opened the peek, or to the row of the page that was in it, or to the list.
  const last = useRef(id)
  useEffect(() => {
    last.current = id
  }, [id])
  const opener = ctx.opener
  useEffect(
    () => () => {
      const from = opener.current
      opener.current = null
      const list = document.querySelector<HTMLElement>('[data-slot="peek-listing"]')
      // (The listing's own row: the sidebar's tree has one of the same page.)
      const row = list?.querySelector<HTMLElement>(`[data-file-key="p:${CSS.escape(last.current)}"] a`)
      const target = from?.isConnected ? from : (row ?? list)
      if (target && !target.hasAttribute('tabindex') && target === list) target.tabIndex = -1
      target?.focus({ preventScroll: true })
    },
    [opener],
  )

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const frameEl = frameRef.current
    if (e.defaultPrevented || e.nativeEvent.isComposing || !frameEl) return
    const target = e.target as HTMLElement
    // What is drawn elsewhere (a menu, a dialog) still sends its keys here through React: not the panel's.
    if (!frameEl.contains(target)) return
    const own = target.closest(OWN_KEYS)
    if (own && own !== frameEl) return
    const field = target.closest<HTMLElement>(FIELD)
    if (e.key === 'Escape') {
      e.preventDefault()
      // From the title or the text: out of it first, so the next Escape closes.
      if (field) {
        field.blur()
        frameEl.focus({ preventScroll: true })
      } else ctx.close()
      return
    }
    if (cover || field || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return
    const letter = e.key === 'j' || e.key === 'k'
    const dir = e.key === 'ArrowUp' || e.key === 'k' ? -1 : e.key === 'ArrowDown' || e.key === 'j' ? 1 : 0
    if (!dir) return
    // From the panel itself and the controls of its bar; J and K from the page's scroll area too, where the arrows
    // scroll. Anywhere else (a button in the page, the edge) the keys are that control's, or nobody's.
    const header = target.closest('header')
    const fromBar = target === frameEl || (header !== null && frameEl.contains(header))
    if (!fromBar && !(letter && target.hasAttribute('data-keyboard-scroller'))) return
    e.preventDefault()
    go(dir)
  }

  // The width where the panel stands beside the listing (the overlay is not resizable: it leaves 48 px of the main
  // column uncovered, up to 560 px wide).
  const main = useMainWidth()
  const room = Number.isFinite(main) ? main : PEEK_MAX_WIDTH + LISTING_MIN_WIDTH
  const [chosen, setChosen] = useState(getPeekWidth)
  const width = clampPeekWidth(chosen, room)
  const setWidth = (px: number) => {
    const next = clampPeekWidth(px, room)
    setChosen(next)
    setPeekWidth(next)
  }

  // One frame whichever way it stands, so the page in it is never opened again when the window crosses the width.
  return (
    <>
      {stand === 'overlay' && (
        <div
          ref={groundNode}
          data-slot="peek-backdrop"
          data-open=""
          aria-hidden="true"
          onClick={ctx.close}
          className="fixed inset-0 z-40 bg-black/10 duration-slow ease-move animate-in fade-in-0 data-closed:duration-base data-closed:ease-leave data-closed:animate-out data-closed:fill-mode-forwards data-closed:fade-out-0"
        />
      )}
      <div
        ref={frameNode}
        // (What leaves a copy says that it is open; beside the listing it goes with its room, at once.)
        data-open={docked ? undefined : ''}
        role={docked ? 'complementary' : 'dialog'}
        aria-modal={docked ? undefined : true}
        aria-label={label}
        tabIndex={-1}
        data-slot="peek"
        data-peek={docked ? 'docked' : 'overlay'}
        data-cover={cover || undefined}
        onKeyDown={onKeyDown}
        style={cover ? { paddingLeft: 'var(--safe-left)' } : { width: docked ? width : overlayWidth(room) }}
        className={`flex flex-col bg-background outline-none ${cover ? '' : 'border-l'} ${
          cover
            ? // The whole window of a phone: its whole width, in one piece and never see-through.
              `fixed inset-0 z-40 ${turned ? '' : 'duration-slow ease-move animate-in slide-in-from-right fade-in-100'} data-closed:duration-base data-closed:ease-leave data-closed:animate-out data-closed:fill-mode-forwards data-closed:slide-out-to-right data-closed:fade-out-100`
            : docked
              ? `sticky top-(--topbar-h) pointer-coarse:z-31 h-[calc(100dvh-var(--topbar-h))] shrink-0 self-start ${turned ? '' : 'pb-fade'}`
              : `fixed inset-y-0 right-0 z-40 shadow-lg ${turned ? '' : 'duration-slow ease-move animate-in slide-in-from-right-8 fade-in-0'} data-closed:duration-base data-closed:ease-leave data-closed:animate-out data-closed:fill-mode-forwards data-closed:slide-out-to-right-8 data-closed:fade-out-0`
        }`}
      >
        {docked && (
          <ResizeEdge
            width={width}
            max={clampPeekWidth(PEEK_MAX_WIDTH, room)}
            room={room}
            onChange={setWidth}
            onDrag={setChosen}
          />
        )}
        <NoticeArea>
          <PeekBoundary
            page={id}
            fallback={(failure) => (
              <>
                {/* As the app's own boundary marks what it shows (lib/appReady). */}
                <span hidden data-slot="crash" />
                <TopBar variant="panel">
                  <PeekControls frame={frame} id={id} />
                </TopBar>
                {failure.kind === 'reloading' ? (
                  <EditorSkeleton />
                ) : (
                  <div data-slot="peek-error" className="flex flex-col items-center gap-3 px-5 py-24 text-center">
                    <p className="text-sm text-muted-foreground">
                      {failure.kind === 'chunk'
                        ? t.peek.loadFailed
                        : t.fmt.labeled(t.errors.unknown, failure.error.message)}
                    </p>
                    <div className="flex gap-2">
                      {failure.kind === 'chunk' && (
                        <Button variant="outline" onClick={failure.retry}>
                          {t.list.retry}
                        </Button>
                      )}
                      <Button variant="outline" onClick={ctx.close}>
                        {t.common.close}
                      </Button>
                    </div>
                  </div>
                )}
              </>
            )}
          >
            {() => {
              // Read each time: Retry puts one in its place that asks for the chunk again.
              const EditorHost = lazyEditorHost()
              return (
                <EditorHost
                  waiting={
                    <>
                      <TopBar variant="panel">
                        <PeekControls frame={frame} id={id} />
                      </TopBar>
                      <EditorSkeleton />
                    </>
                  }
                  space={space}
                  id={id}
                  frame={frame}
                />
              )
            }}
          </PeekBoundary>
        </NoticeArea>
      </div>
    </>
  )
}

// What fails inside the panel stays in the panel; the listing beside it is untouched, and another page in the panel
// starts afresh. Two kinds of failure, told apart as the app's own boundary tells them (ErrorBoundary):
// - The editor's chunk is gone. (No answer for it is said by the part itself: lib/chunk.) The first time it takes part in the app's recovery from a chunk of an older
//   build (recoverFromStaleChunk: what is typed is stored, then the page is reloaded once, the peek kept in its
//   address). When that reload was just tried, the panel says so, with Retry and Close. Retry asks for the chunk once
//   more; when that fails too, the page is reloaded. A browser keeps a failed `import()` of a URL for as long as the
//   page lives, and the URL cannot be changed to get round that: Vite writes the chunk's hashed name into the import
//   (with the preload of what it needs), and the chunk's own imports would still be the failed ones. A reload is
//   what asks for all of them afresh in every browser.
// - Anything else is the editor's own error: it is shown as it is, with Close. Retry would only meet it again.
type PeekFailure = { kind: 'reloading' } | { kind: 'chunk'; retry: () => void } | { kind: 'crash'; error: Error }
class PeekBoundary extends Component<
  { page: string; fallback: (failure: PeekFailure) => ReactNode; children: () => ReactNode },
  { error: Error | null; reloading: boolean; retried: boolean }
> {
  state = { error: null as Error | null, reloading: false, retried: false }
  static getDerivedStateFromError(error: Error) {
    return { error }
  }
  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error(error, info.componentStack)
    if (!isChunkLoadError(error)) return
    if (this.state.retried) {
      reloadKeepingWork()
      this.setState({ reloading: true })
    } else if (recoverFromStaleChunk()) this.setState({ reloading: true })
  }
  componentDidUpdate(prev: { page: string }) {
    if (prev.page !== this.props.page && (this.state.error || this.state.retried))
      this.setState({ error: null, reloading: false, retried: false })
  }
  retry = () => {
    retryEditorChunk()
    this.setState({ error: null, retried: true })
  }
  render() {
    const { error, reloading } = this.state
    if (!error) return this.props.children()
    if (!isChunkLoadError(error)) return this.props.fallback({ kind: 'crash', error })
    return this.props.fallback(reloading ? { kind: 'reloading' } : { kind: 'chunk', retry: this.retry })
  }
}

// The overlay's width: 560 px, less where the main column leaves less than 48 px of the listing beside it.
const overlayWidth = (main: number) => Math.round(Math.max(0, Math.min(560, main - 48)))

// The left edge of the docked panel: dragged, or moved 32 px at a time with ← and →, it sets the panel's width.
function ResizeEdge({
  width,
  max,
  room,
  onChange,
  onDrag,
}: {
  width: number
  max: number
  room: number
  onChange: (px: number) => void
  onDrag: (px: number) => void
}) {
  const drag = useRef<{ x: number; width: number } | null>(null)
  // The edge is on the left: moving it left makes the panel wider.
  const at = (d: { x: number; width: number }, x: number) => d.width + d.x - x
  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return
    e.preventDefault()
    e.currentTarget.setPointerCapture?.(e.pointerId)
    drag.current = { x: e.clientX, width }
  }
  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    if (drag.current) onDrag(clampPeekWidth(at(drag.current, e.clientX), room))
  }
  const onPointerUp = (e: PointerEvent<HTMLDivElement>) => {
    const d = drag.current
    if (!d) return
    drag.current = null
    onChange(at(d, e.clientX))
  }
  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label={t.peek.resize}
      aria-valuenow={width}
      aria-valuemin={PEEK_MIN_WIDTH}
      aria-valuemax={max}
      tabIndex={0}
      onKeyDown={(e) => {
        if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return
        e.preventDefault()
        e.stopPropagation()
        onChange(width + (e.key === 'ArrowLeft' ? PEEK_STEP : -PEEK_STEP))
      }}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      // A drag the browser takes back (a touch that turned into a scroll, a lost pointer) is no choice: the width it
      // started from comes back, and nothing is kept.
      onPointerCancel={() => {
        const d = drag.current
        drag.current = null
        if (d) onDrag(d.width)
      }}
      className="absolute inset-y-0 -left-1 z-10 w-2 cursor-col-resize touch-none outline-none hover:bg-primary/20 focus-visible:bg-primary/30 pointer-coarse:-left-3 pointer-coarse:w-6"
    />
  )
}
