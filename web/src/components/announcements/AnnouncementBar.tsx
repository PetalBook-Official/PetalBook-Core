// The row above the app for an announcement (docs/api.md, "Announcements"): one at a time, the first of those that run.
// It takes its room as the view-as bar does (--viewas-h, index.css), comes and goes by itself only while nothing is
// being typed or laid over the page (useCalm), and at the person's own press at once.
import { useLayoutEffect, useRef, useState, type FocusEvent, type MouseEvent } from 'react'
import { Eye, Megaphone, ShieldAlert, X } from 'lucide-react'
import { toast } from 'sonner'
import { useCloseBar, type AnnouncementBar as Bar } from '@/api/announcements'
import { useBars, useUnreadCount } from '@/api/hooks'
import { RowMenuButton, onBanner } from '@/components/layout/AppMenuButton'
import { Button } from '@/components/ui/button'
import { Swap } from '@/components/ui/motion'
import { tan } from '@/i18n/announcements'
import { EASE, MS, motionOk } from '@/lib/motion'
import { useTitleBanner } from '@/lib/titleBar'
import { openAnnouncement } from './open'
import { useCalm } from './useQuiet'

const ATTR = 'data-announcing'
// What stands in the flow under the row, and so moves when the row comes or goes. What is fixed to the bottom does not.
const BELOW = '[data-slot="sidebar-inset"] > *, [data-slot="sidebar-container"] > *'

// Takes or gives back the row's room without moving what is being read: a scrolled page is scrolled along. Returns the
// height of the row, or 0 when the page was held where it is (nothing is then to be drawn moving).
function takeRoom(take: boolean): number {
  const root = document.documentElement
  const at = document.elementFromPoint?.(window.innerWidth / 2, window.innerHeight / 2) ?? null
  const before = at?.getBoundingClientRect().top ?? 0
  const scrolled = window.scrollY > 0
  root.toggleAttribute(ATTR, take)
  if (!scrolled || !at) return parseFloat(getComputedStyle(root).getPropertyValue('--viewas-h')) * 16 || 44
  const moved = at.getBoundingClientRect().top - before
  if (moved) window.scrollBy(0, moved)
  return 0
}

function shift(height: number, ms: number, ease: string, entering: boolean) {
  if (!height || !motionOk()) return
  const away = `translateY(${-height}px)`
  for (const el of document.querySelectorAll(BELOW))
    el.animate([{ transform: entering ? away : 'none' }, { transform: entering ? 'none' : away }], {
      duration: ms,
      easing: ease,
      fill: entering ? 'none' : 'forwards',
    })
}

export function AnnouncementBar({ enabled }: { enabled: boolean }) {
  useUnreadCount(enabled)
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
      const h = takeRoom(true)
      if (!bar || !motionOk()) return
      bar.getAnimations().forEach((a) => a.cancel())
      bar.animate([{ opacity: 0 }, { opacity: 1 }], { duration: MS.base, easing: 'ease-out' })
      shift(h, MS.base, EASE.move, true)
      return
    }
    const gone = () => {
      if (taken.current) return
      takeRoom(false)
      document.querySelectorAll(BELOW).forEach((x) => x.getAnimations?.().forEach((a) => a.cancel()))
      setDrawn(false)
    }
    // A keyboard that comes up moves everything anyway: nothing is drawn over it.
    if (!bar || !motionOk() || calm === 'keyboard') return gone()
    const height = bar.offsetHeight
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

const action =
  'shrink-0 border-white/50 bg-transparent text-white hover:bg-white/15 hover:text-white dark:border-white/40 dark:bg-transparent dark:hover:bg-white/15 touch-hit-y'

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
  const critical = bar.level === 'critical'
  // Where the focus was before it came into the bar: it goes back there.
  const from = useRef<HTMLElement | null>(null)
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
  const Icon = critical ? ShieldAlert : Megaphone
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
      inert={leaving}
      onFocus={entered}
      className={`window-banner fixed inset-x-0 top-0 z-50 flex h-(--viewas-h) items-center text-sm text-white shadow-sm transition-colors duration-base motion-reduce:transition-none print:hidden ${critical ? 'bg-red-700 dark:bg-red-900' : 'bg-amber-700 dark:bg-amber-900'}`}
    >
      {'ref' in titleRow && <RowMenuButton className={onBanner} />}
      <Swap on={bar.id} className="min-w-0 flex-1">
        <span className="flex min-w-0 items-center gap-2">
          <Icon className="size-4 shrink-0" aria-hidden="true" />
          {count > 1 && (
            <span data-slot="announcement-position" className="shrink-0 tabular-nums max-[374px]:hidden">
              {tan.bar.position(1, count)}
            </span>
          )}
          <span lang={bar.lang} title={bar.title} className="min-w-0 flex-1 truncate font-medium">
            {bar.title}
          </span>
          <Button
            type="button"
            variant="outline"
            size="sm"
            data-slot="announcement-view"
            aria-label={tan.bar.view}
            onMouseDown={keep}
            onClick={() => openAnnouncement(bar.id)}
            className={`${action} max-[374px]:size-8 max-[374px]:px-0`}
          >
            <Eye className="min-[375px]:hidden" aria-hidden="true" />
            <span className="max-[374px]:sr-only">{tan.bar.view}</span>
          </Button>
          {critical ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              data-slot="announcement-got-it"
              onMouseDown={keep}
              onClick={dismiss}
              className={action}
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
              className="shrink-0 text-white hover:bg-white/15 hover:text-white dark:hover:bg-white/15 touch-hit"
            >
              <X aria-hidden="true" />
            </Button>
          )}
        </span>
      </Swap>
    </div>
  )
}
