// The row above the app for an announcement (docs/api.md, "Announcements"): one at a time, the first of those that run.
// It takes its room as the view-as bar does (--banner-h, edges.css), comes and goes by itself only while nothing is
// being typed or laid over the page (useCalm), and at the person's own press at once.
import { useEffect, useRef, useState, type FocusEvent, type MouseEvent } from 'react'
import { Eye, X } from 'lucide-react'
import { useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { useCloseBar, useReadAhead, type AnnouncementBar as Bar } from '@/api/announcements'
import { keys, useBars, useUnreadCount } from '@/api/hooks'
import { RowButton, TopRow } from '@/components/layout/TopRow'
import { useTopRow } from '@/components/layout/topRowMotion'
import { Button } from '@/components/ui/button'
import { tan } from '@/i18n/announcements'
import { versionToCome } from '@/lib/clientInfo'
import { LevelIcon, LOOK } from './levels'
import { openAnnouncement } from './open'
import { useCalm } from './useQuiet'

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
  const [last, setLast] = useState<Bar[]>([])
  if (shown.length > 0 && !sameBars(shown, last)) setLast(shown)
  const el = useRef<HTMLDivElement>(null)
  const drawn = useTopRow('data-announcing', el, want, calm === 'keyboard')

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
  const look = LOOK[bar.color]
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
  return (
    <TopRow
      elRef={elRef}
      look={look}
      height="--announce-h"
      on={bar.id}
      leaving={leaving}
      aria-label={tan.bar.region}
      data-slot="announcement-bar"
      data-level={bar.level}
      data-color={bar.color}
      onFocus={entered}
      lang={bar.lang}
      title={bar.title}
      text={bar.title}
      lead={
        <>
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
        </>
      }
      actions={
        <>
          <RowButton
            icon={Eye}
            label={tan.bar.view}
            data-slot="announcement-view"
            onClick={() => openAnnouncement(bar)}
            className={look.button}
          />
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            data-slot="announcement-close"
            aria-label={tan.bar.close}
            title={tan.bar.close}
            onMouseDown={keep}
            onClick={dismiss}
            // The cross itself ends on the line the top bar's buttons end on, not its box.
            className={`-mr-[11px] size-8 shrink-0 pointer-coarse:size-8 touch-hit ${look.close}`}
          >
            <X aria-hidden="true" />
          </Button>
        </>
      }
    />
  )
}
