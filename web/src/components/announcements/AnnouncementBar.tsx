// The row above the app for an announcement (docs/api.md, "Announcements"): one at a time, the first of those that run.
// It takes its room as the view-as bar does (--viewas-h, index.css), comes and goes by itself only while nothing is
// being typed or laid over the page (useCalm), and at the person's own press at once.
import { useEffect, useLayoutEffect, useRef, useState, type FocusEvent, type MouseEvent } from 'react'
import { Eye, X } from 'lucide-react'
import { useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { useCloseBar, useReadAhead, type AnnouncementBar as Bar } from '@/api/announcements'
import { keys, useBars, useUnreadCount } from '@/api/hooks'
import { RowMenuButton } from '@/components/layout/AppMenuButton'
import { Button } from '@/components/ui/button'
import { Swap } from '@/components/ui/motion'
import { tan } from '@/i18n/announcements'
import { versionToCome } from '@/lib/clientInfo'
import { EASE, MS, motionOk } from '@/lib/motion'
import { useTitleBanner } from '@/lib/titleBar'
import { LevelIcon, LOOK } from './levels'
import { openAnnouncement } from './open'
import { useCalm } from './useQuiet'

const ATTR = 'data-announcing'
// What stands in the flow under the row, and so moves when the row comes or goes. What is fixed to the bottom does not.
const BELOW = '[data-slot="sidebar-inset"] > *, [data-slot="sidebar-container"] > *'

// A wrapper that draws no box of its own cannot be moved: what is in it is. What is fixed to the window stays.
function below(from: Iterable<Element> = document.querySelectorAll(BELOW)): Element[] {
  return [...from].flatMap((el) => {
    const { display, position } = getComputedStyle(el)
    if (display === 'contents') return below(el.children)
    return position === 'fixed' ? [] : [el]
  })
}

// How far the row moves what is under it: its height, and the room kept under it (edges.css).
function reach(bar: HTMLElement | null): number {
  const under = getComputedStyle(document.documentElement).getPropertyValue('--under-banner')
  return (bar?.offsetHeight || 48) + (parseFloat(under) || 0)
}

// Takes or gives back the row's room without moving what is being read: a scrolled page is scrolled along. Returns the
// how far it moved, or 0 when the page was held where it is (nothing is then to be drawn moving).
function takeRoom(take: boolean, bar: HTMLElement | null): number {
  const root = document.documentElement
  const at = document.elementFromPoint?.(window.innerWidth / 2, window.innerHeight / 2) ?? null
  const before = at?.getBoundingClientRect().top ?? 0
  const scrolled = window.scrollY > 0
  root.toggleAttribute(ATTR, take)
  if (!scrolled || !at) return reach(bar)
  const moved = at.getBoundingClientRect().top - before
  if (moved) window.scrollBy(0, moved)
  return 0
}

function shift(height: number, ms: number, ease: string, entering: boolean) {
  if (!height || !motionOk()) return
  const away = `translateY(${-height}px)`
  for (const el of below())
    el.animate([{ transform: entering ? away : 'none' }, { transform: entering ? 'none' : away }], {
      duration: ms,
      easing: ease,
      fill: entering ? 'none' : 'forwards',
    })
}

// An announcement can be shown by the app's version, which the shell may tell only after what is unread was asked:
// that is then asked again. A first answer still on its way is dropped, or it would count as the new one.
function useAskAgainWithVersion() {
  const qc = useQueryClient()
  useEffect(() => {
    let gone = false
    void versionToCome()?.then(async (learned) => {
      if (!learned || gone) return
      await qc.cancelQueries({ queryKey: keys.unread })
      await qc.invalidateQueries({ queryKey: keys.unread })
    })
    return () => {
      gone = true
    }
  }, [qc])
}

export function AnnouncementBar({ enabled }: { enabled: boolean }) {
  useUnreadCount(enabled)
  useAskAgainWithVersion()
  const bars = useBars()
  const calm = useCalm()
  // What is drawn follows what the server says only while the page is calm; the person's own press counts at once.
  const [held, setHeld] = useState<Bar[]>([])
  const [closed, setClosed] = useState<ReadonlySet<string>>(() => new Set())
  const next = enabled ? bars : []
  if (calm === 'quiet' && held !== next && !(held.length === 0 && next.length === 0)) setHeld(next)
  const shown = held.filter((b) => !closed.has(b.id))
  const want = shown.length > 0 && calm !== 'keyboard'

  // The bar stays drawn while it leaves.
  const [drawn, setDrawn] = useState(false)
  const [last, setLast] = useState<Bar[]>([])
  if (want && !drawn) setDrawn(true)
  if (shown.length > 0 && !sameBars(shown, last)) setLast(shown)
  const el = useRef<HTMLDivElement>(null)
  const taken = useRef(false)
  useLayoutEffect(() => {
    if (want === taken.current || (want && !el.current)) return
    taken.current = want
    const bar = el.current
    if (want) {
      const h = takeRoom(true, bar)
      if (!bar || !motionOk()) return
      bar.getAnimations().forEach((a) => a.cancel())
      bar.animate([{ opacity: 0 }, { opacity: 1 }], { duration: MS.base, easing: 'ease-out' })
      shift(h, MS.base, EASE.move, true)
      return
    }
    const gone = () => {
      if (taken.current) return
      takeRoom(false, null)
      below().forEach((x) => x.getAnimations?.().forEach((a) => a.cancel()))
      setDrawn(false)
    }
    // A keyboard that comes up moves everything anyway: nothing is drawn over it.
    if (!bar || !motionOk() || calm === 'keyboard') return gone()
    const height = reach(bar)
    bar.animate([{ opacity: 1 }, { opacity: 0 }], { duration: MS.fast, easing: 'ease-out', fill: 'forwards' })
    shift(window.scrollY > 0 ? 0 : height, MS.fast, EASE.move, false)
    const id = window.setTimeout(gone, MS.fast)
    return () => window.clearTimeout(id)
  }, [want, drawn, calm])
  useLayoutEffect(
    () => () => {
      document.documentElement.removeAttribute(ATTR)
      taken.current = false
    },
    [],
  )

  // Its text is read ahead while the page is quiet, so that opening it waits for nothing.
  const readAhead = useReadAhead()
  const ahead = want && calm === 'quiet' ? shown[0]?.id : undefined
  useEffect(() => {
    if (ahead) readAhead(ahead)
  }, [ahead, readAhead])

  const bar = (want ? shown : last)[0]
  if (!drawn || !bar) return null
  return (
    <BarRow
      bar={bar}
      count={(want ? shown : last).length}
      elRef={el}
      leaving={!want}
      onClose={(id) => setClosed((c) => new Set(c).add(id))}
      onFailed={(id) =>
        setClosed((c) => {
          const n = new Set(c)
          n.delete(id)
          return n
        })
      }
    />
  )
}

const sameBars = (a: Bar[], b: Bar[]) => a.length === b.length && a.every((x, i) => x === b[i])

// 32 px high whatever the pointer, so that 10 px stay above and below in a phone's row of 52; 44 to touch by touch-hit.
// 12 px between two of them: the boxes to touch meet there and do not overlap.
const action = 'h-8 shrink-0 pointer-coarse:h-8 touch-hit'

function BarRow({
  bar,
  count,
  elRef,
  leaving,
  onClose,
  onFailed,
}: {
  bar: Bar
  count: number
  elRef: React.RefObject<HTMLDivElement | null>
  leaving: boolean
  onClose: (id: string) => void
  onFailed: (id: string) => void
}) {
  const close = useCloseBar()
  const titleRow = useTitleBanner()
  const urgent = bar.level === 'urgent'
  const look = LOOK[bar.color]
  // Where the focus was before it came into the bar: it goes back there.
  const from = useRef<HTMLElement | null>(null)
  const title = useRef<HTMLSpanElement>(null)
  // The row grows with a text of two lines, and 10 px stay above and below it (edges.css).
  useLayoutEffect(() => {
    const root = document.documentElement
    const text = title.current!
    const say = () => root.style.setProperty('--announce-h', `${text.offsetHeight + 20}px`)
    say()
    const sized = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(say)
    sized?.observe(text)
    return () => {
      sized?.disconnect()
      root.style.removeProperty('--announce-h')
    }
  }, [])
  const entered = (e: FocusEvent) => {
    const was = e.relatedTarget
    if (was instanceof HTMLElement && !e.currentTarget.contains(was)) from.current = was
  }
  // A press leaves the focus where it is (in the text being written).
  const keep = (e: MouseEvent) => e.preventDefault()
  const dismiss = () => {
    const back = from.current
    onClose(bar.id)
    close.mutate(bar.id, {
      onError: () => {
        onFailed(bar.id)
        toast.error(tan.bar.closeFailed)
      },
    })
    if (back?.isConnected) back.focus()
  }
  return (
    <div
      {...titleRow}
      ref={(node) => {
        elRef.current = node
        if ('ref' in titleRow) titleRow.ref?.(node)
      }}
      role="region"
      aria-label={tan.bar.region}
      data-slot="announcement-bar"
      data-level={bar.level}
      data-color={bar.color}
      inert={leaving}
      onFocus={entered}
      className={`window-banner fixed inset-x-0 top-0 z-50 flex h-(--viewas-h) items-center gap-2 text-sm transition-colors duration-base motion-reduce:transition-none print:hidden ${look.bar}`}
    >
      {'ref' in titleRow && <RowMenuButton className={`size-8 ${look.menu}`} />}
      <Swap on={bar.id} className="min-w-0 flex-1">
        <span className="flex min-w-0 items-center gap-3">
          <span className="flex min-w-0 flex-1 items-center gap-2">
            <LevelIcon kind={bar.level} className={look.icon} />
            <span className="sr-only">{tan.kinds[bar.level]}</span>
            {count > 1 && (
              <span data-slot="announcement-position" className="shrink-0 tabular-nums max-[374px]:hidden">
                {tan.bar.position(1, count)}
              </span>
            )}
            {/* A draft shown to its writer alone. */}
            {bar.test && (
              <span data-slot="announcement-only-you" className="shrink-0 opacity-80">
                {tan.bar.onlyYou}
              </span>
            )}
            <span
              ref={title}
              lang={bar.lang}
              title={bar.title}
              className="line-clamp-2 min-w-0 flex-1 font-medium wrap-anywhere"
            >
              {bar.title}
            </span>
          </span>
          <span className="flex shrink-0 items-center gap-3">
            <Button
              type="button"
              variant="outline"
              size="sm"
              data-slot="announcement-view"
              aria-label={tan.bar.view}
              onMouseDown={keep}
              onClick={() => openAnnouncement(bar)}
              className={`${action} px-3.5 ${look.button} max-[374px]:w-8 max-[374px]:px-0`}
            >
              <Eye className="min-[375px]:hidden" aria-hidden="true" />
              <span className="max-[374px]:sr-only">{tan.bar.view}</span>
            </Button>
            {urgent ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                data-slot="announcement-got-it"
                onMouseDown={keep}
                onClick={dismiss}
                className={`${action} px-3.5 ${look.button}`}
              >
                {tan.bar.gotIt}
              </Button>
            ) : (
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                data-slot="announcement-got-it"
                aria-label={tan.bar.close}
                title={tan.bar.close}
                onMouseDown={keep}
                onClick={dismiss}
                // The cross itself ends on the line the top bar's buttons end on, not its box.
                className={`-mr-[11px] size-8 shrink-0 pointer-coarse:size-8 touch-hit ${look.close}`}
              >
                <X aria-hidden="true" />
              </Button>
            )}
          </span>
        </span>
      </Swap>
    </div>
  )
}
