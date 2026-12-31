// The one notice at the top of a page: a rounded card with an icon, a sentence, a button or two, and a cross where it can
// be put away. A caller says what it has to say with <Notice>, which draws nothing where it stands; <NoticeHost> in App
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
import { useTitleBar } from '@/lib/titleBar'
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

export function NoticeCard({ notice }: { notice: Shown }) {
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
      role={notice.role ?? 'status'}
      aria-label={notice.label}
      data-slot={notice.slot}
      data-notice-card=""
      data-tone={notice.tone}
      {...notice.data}
      onFocus={entered}
      className={cn('notice-card', tone.card, !close && !notice.actions?.length && 'pr-3.5')}
    >
      <Swap on={`${notice.id} ${notice.on ?? ''}`} className="min-w-0 flex-1">
        {/* The buttons go under the words only where the two do not fit beside each other. */}
        <span className="flex min-w-0 flex-wrap items-center justify-end gap-x-2 gap-y-1">
          <span className="flex min-w-0 flex-1 basis-[10.5em] items-center gap-2 in-[:lang(en)]:basis-[13em]">
            <span className={cn('flex shrink-0 [&_svg]:size-4', tone.icon)} aria-hidden="true">
              {notice.icon}
            </span>
            <span
              data-notice-text=""
              lang={notice.lang}
              title={notice.title}
              className="line-clamp-2 min-w-0 flex-1 text-pretty wrap-anywhere [&:lang(en)]:line-clamp-3"
            >
              {notice.text}
            </span>
          </span>
          {!!notice.actions?.length && (
            <span className="ml-auto flex shrink-0 items-center gap-2">
              {notice.actions.map((a) => (
                <Action key={`${notice.id} ${a.slot ?? a.label}`} action={a} className={tone.button} />
              ))}
            </span>
          )}
        </span>
      </Swap>
      {close && (
        // 44 px to touch; its glyph ends as far from the card's edge as the icon begins from it.
        <button
          type="button"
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
          className={cn(
            '-my-1.5 grid size-11 shrink-0 cursor-pointer place-items-center rounded-2xl outline-none focus-visible:ring-2 focus-visible:ring-inset disabled:opacity-50',
            tone.close,
          )}
        >
          <X className="size-4" aria-hidden="true" />
        </button>
      )}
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
      className={cn('min-h-8 shrink-0 px-3 font-medium touch-hit', className)}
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

// Says how high the card needs the host to be (--notice-h), and gives a lone button the room at its right that it has
// above and below. Another height goes there with the page under it (reheight).
function Measured({ host, children }: { host: RefObject<HTMLDivElement | null>; children: ReactNode }) {
  const room = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const root = document.documentElement
    const el = room.current!
    let width = window.innerWidth
    const say = () => {
      const card = el.querySelector<HTMLElement>('[data-notice-card]')
      const buttons = card?.querySelectorAll<HTMLElement>('[data-notice-action]')
      const last = buttons?.[buttons.length - 1]
      card?.style.removeProperty('padding-right')
      if (card && last && !card.querySelector('button[title]')) {
        const text = card.querySelector('[data-notice-text]')!
        const beside = () => last.getBoundingClientRect().top < text.getBoundingClientRect().bottom
        if (beside() && card.offsetHeight) {
          card.style.paddingRight = `${(card.offsetHeight - last.getBoundingClientRect().height) / 2}px`
          // Where that much room sends the button under the words, the card's own is kept.
          if (!beside()) card.style.removeProperty('padding-right')
        }
      }
      const px = `${el.offsetHeight}px`
      if (root.style.getPropertyValue('--notice-h') === px) return
      const set = () => root.style.setProperty('--notice-h', px)
      // (A window that is turned or pulled wider lays out everything anew.)
      const turned = width !== window.innerWidth
      width = window.innerWidth
      if (turned || !host.current) set()
      else reheight(host.current, set)
    }
    say()
    const sized = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(say)
    sized?.observe(el)
    // (The words may change with no change of size: the button's room is looked at again.)
    const worded = new MutationObserver(say)
    worded.observe(el, { childList: true, subtree: true, characterData: true })
    return () => {
      sized?.disconnect()
      worded.disconnect()
      root.style.removeProperty('--notice-h')
    }
  }, [host])
  const titled = useTitleBar().on
  return (
    <div ref={room} className="notice-room">
      {titled && <RowMenuButton />}
      {children}
    </div>
  )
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
  if (!drawn || !shown) return null
  return (
    <div
      ref={el}
      data-slot="notice-host"
      {...(titled && { 'data-titlebar-row': '', 'data-titlebar-banner': '' })}
      inert={!top}
      className="notice-host print:hidden"
    >
      <Measured host={el}>
        <NoticeCard notice={shown} />
      </Measured>
    </div>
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
      {top && (
        <div className="notice-room notice-local">
          <NoticeCard notice={top} />
        </div>
      )}
    </Reveal>
  )
}
