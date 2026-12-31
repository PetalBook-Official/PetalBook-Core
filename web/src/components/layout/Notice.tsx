// The one notice at the top of a page: a row of one color with an icon, a sentence, a button or two, and a cross where it
// can be put away. A caller says what it has to say with <Notice>, which draws nothing where it stands; <NoticeHost> in App
// draws the most important one (lib/notices) over the top of the page, and the page makes room for it (edges.css). A
// panel over the page has a host of its own, at its top (<NoticeArea>).
import {
  cloneElement,
  useContext,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type FocusEvent,
  type ComponentProps,
  type MouseEvent,
  type ReactNode,
  type RefObject,
} from 'react'
import { X } from 'lucide-react'
import { NOTICE_TONES } from '@/components/announcements/levels'
import { RowMenuButton } from '@/components/layout/AppMenuButton'
import { Button } from '@/components/ui/button'
import { Reveal, Swap } from '@/components/ui/motion'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import {
  appNotices,
  createNotices,
  NoticesContext,
  useNotices,
  type NoticeAction,
  type NoticeContent,
  type Shown,
} from '@/lib/notices'
import { paintTitleBar, useTitleBar } from '@/lib/titleBar'
import { cn } from '@/lib/utils'
import { reheight, useTopRow } from './topRowMotion'

// `open`: whether it has something to say now. It takes its room with a motion unless it came with the page: `placed`
// says which, and else it is so when `open` holds from the start. `atOnce`: it goes with no motion.
export function Notice({
  open = true,
  placed,
  atOnce = false,
  ...content
}: NoticeContent & { open?: boolean; placed?: boolean; atOnce?: boolean }) {
  const notices = useContext(NoticesContext)
  const id = useId()
  const mounted = useRef(false)
  useLayoutEffect(() => {
    if (open) notices.put(id, content, placed ?? !mounted.current)
    else notices.take(id, atOnce || !!placed)
  })
  // Gone with its page: the page that comes has its own place.
  useLayoutEffect(() => () => notices.take(id, true), [notices, id])
  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])
  return null
}

// A press leaves the focus where it is (in the text being written).
const keep = (e: MouseEvent) => e.preventDefault()

// The row itself. `menu`: it is the top row of a window with no title bar, and holds the menu button.
export function NoticeRow({
  notice,
  menu,
  className,
  ...rest
}: { notice: Shown; menu?: boolean } & ComponentProps<'div'>) {
  const tone = NOTICE_TONES[notice.tone]
  // Where the focus was before it came into the notice: the cross sends it back there.
  const from = useRef<HTMLElement | null>(null)
  const entered = (e: FocusEvent) => {
    const was = e.relatedTarget
    if (was instanceof HTMLElement && !e.currentTarget.contains(was)) from.current = was
  }
  const close = notice.close
  return (
    <div
      {...rest}
      role={notice.role ?? 'status'}
      aria-label={notice.label}
      data-slot={notice.slot}
      data-notice-row=""
      data-tone={notice.tone}
      {...notice.data}
      onFocus={entered}
      className={cn(
        'window-banner flex items-center gap-2 text-sm transition-colors duration-base motion-reduce:transition-none',
        tone.bar,
        className,
      )}
    >
      {menu && <RowMenuButton className={`size-8 ${tone.menu}`} />}
      <Swap on={`${notice.id} ${notice.on ?? ''}`} className="min-w-0 flex-1">
        <span className="flex min-w-0 items-center gap-3">
          <span className="flex min-w-0 flex-1 items-center gap-2">
            <span className={cn('flex shrink-0 [&_svg]:size-4', tone.icon)} aria-hidden="true">
              {notice.icon}
            </span>
            <span
              data-notice-text=""
              lang={notice.lang}
              title={notice.title}
              className="line-clamp-2 min-w-0 flex-1 font-medium wrap-anywhere"
            >
              {notice.text}
            </span>
          </span>
          {(!!notice.actions?.length || close) && (
            <span className="flex shrink-0 items-center gap-3">
              {notice.actions?.map((a) => (
                <Action key={`${notice.id} ${a.slot ?? a.label}`} action={a} className={tone.button} />
              ))}
              {close && (
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  data-slot={close.slot}
                  aria-label={close.label}
                  title={close.label}
                  disabled={close.disabled}
                  onMouseDown={keep}
                  onClick={() => {
                    const back = from.current
                    close.onClose()
                    if (back?.isConnected) back.focus()
                  }}
                  // The cross itself ends on the line the top bar's buttons end on, not its box.
                  className={`-mr-[11px] size-8 shrink-0 pointer-coarse:size-8 touch-hit ${tone.close}`}
                >
                  <X aria-hidden="true" />
                </Button>
              )}
            </span>
          )}
        </span>
      </Swap>
    </div>
  )
}

function Action({ action, className }: { action: NoticeAction; className: string }) {
  const button = (
    <Button
      type="button"
      variant="outline"
      size="sm"
      data-slot={action.slot}
      data-notice-action=""
      aria-label={action.name}
      aria-haspopup={action.dialog ? 'dialog' : undefined}
      disabled={action.disabled}
      busy={action.busy}
      focusableWhenDisabled
      onMouseDown={keep}
      onClick={action.onClick}
      className={cn('min-h-8 shrink-0 px-3.5 touch-hit [@media(height<500px)]:min-h-7!', className)}
    />
  )
  if (!action.popup) return cloneElement(button, undefined, action.label)
  return (
    <Popover>
      <PopoverTrigger render={button}>{action.label}</PopoverTrigger>
      <PopoverContent align="end">{action.popup}</PopoverContent>
    </Popover>
  )
}

// Says how high the words are (--notice-text): the stylesheet makes the row's height of it (edges.css). Another height goes
// there with the page under it (reheight). (An element after the row, so that it is measured before the row is moved in.)
function TextHeight({ of }: { of: RefObject<HTMLDivElement | null> }) {
  useLayoutEffect(() => {
    const root = document.documentElement
    const row = of.current!
    let width = window.innerWidth
    const say = () => {
      const text = row.querySelector<HTMLElement>('[data-notice-text]')!
      sized?.observe(text)
      const px = `${text.offsetHeight}px`
      if (root.style.getPropertyValue('--notice-text') === px) return
      const set = () => root.style.setProperty('--notice-text', px)
      // (A window that is turned or pulled wider lays out everything anew.)
      const turned = width !== window.innerWidth
      width = window.innerWidth
      if (turned) set()
      else reheight(row, set)
    }
    const sized = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(say)
    say()
    // (Other words come in an element of their own.)
    const worded = new MutationObserver(say)
    worded.observe(row, { childList: true, subtree: true, characterData: true })
    return () => {
      sized?.disconnect()
      worded.disconnect()
      root.style.removeProperty('--notice-text')
    }
  }, [of])
  return null
}

// The one that is shown, over the top of the window. It keeps what it said last while it leaves.
export function NoticeHost() {
  const { top, instant } = useNotices(appNotices)
  const el = useRef<HTMLDivElement>(null)
  const titled = useTitleBar().on
  const drawn = useTopRow(el, !!top, instant)
  const [last, setLast] = useState(top)
  if (top && top !== last) setLast(top)
  const shown = top ?? last
  const tone = shown?.tone
  // A window with no title bar paints what is behind its buttons in the row's color.
  useLayoutEffect(() => paintTitleBar(), [tone])
  if (!drawn || !shown) return null
  return (
    <>
      <NoticeRow
        notice={shown}
        ref={el}
        menu={titled}
        {...(titled && { 'data-titlebar-row': '', 'data-titlebar-banner': '' })}
        data-top-row=""
        inert={!top}
        className="print:hidden"
      />
      <TextHeight of={el} />
    </>
  )
}

// What is under it says its notices here, at the top of this, and not at the top of the window: a panel over the page.
export function NoticeArea({ children }: { children: ReactNode }) {
  const [notices] = useState(createNotices)
  return (
    <NoticesContext value={notices}>
      <Local />
      {children}
    </NoticesContext>
  )
}

function Local() {
  const { top } = useNotices(useContext(NoticesContext))
  return (
    <Reveal edge open={!!top} className="shrink-0 print:hidden">
      {top && <NoticeRow notice={top} />}
    </Reveal>
  )
}
