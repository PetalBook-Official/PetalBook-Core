import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { ApiError } from '@/api/client'
import { useAnnouncement, useCloseBar } from '@/api/announcements'
import { useBars } from '@/api/hooks'
import { ErrorState } from '@/components/common'
import { ResponsiveDialog } from '@/components/people/ResponsiveDialog'
import { Button } from '@/components/ui/button'
import { Arrive } from '@/components/ui/motion'
import { tan } from '@/i18n/announcements'
import { EASE, flow, motionOk, MS } from '@/lib/motion'
import { absoluteTime } from '@/lib/time'
import { LevelBadge } from './levels'
import { closeAnnouncement, useOpenAnnouncement } from './open'
import { NoticeText } from './NoticeText'

// Whatever changes what is in the dialog (its text arriving, an error in its place, a date in its head), its height
// goes there smoothly from where it is. `on` says what is in it.
function Grows({ on, children }: { on: string; children: ReactNode }) {
  const inside = useRef<HTMLDivElement>(null)
  const was = useRef(0)
  const running = useRef<Animation | null>(null)
  useLayoutEffect(() => {
    const box = inside.current?.closest<HTMLElement>('[data-slot="dialog-content"]')
    if (!box) return
    const from = running.current ? box.offsetHeight : was.current
    running.current?.cancel()
    running.current = null
    const to = box.offsetHeight
    was.current = to
    if (!from || Math.abs(to - from) < 1 || !motionOk()) return
    // What does not fit yet is cut off, not scrolled: no scrollbar comes and goes on the way.
    const body = inside.current!.closest<HTMLElement>('[data-slot="dialog-body"]')
    if (body) body.style.overflowY = 'hidden'
    const m = flow(box, [{ height: `${from}px` }, { height: `${to}px` }], { ms: MS.slow, ease: EASE.move })
    running.current = m
    m.onfinish = () => {
      running.current = null
      if (body) body.style.overflowY = ''
    }
  }, [on])
  return <div ref={inside}>{children}</div>
}

// One announcement's text, in a dialog (a sheet on a phone). It opens with the head the bar or the row has. Opening it
// marks it read; an urgent one whose bar still runs has "Got it", which closes the bar too.
export function AnnouncementDialog() {
  const asked = useOpenAnnouncement()
  const open = asked !== null
  // Signed out, or gone with the app: nothing is left asking to be opened.
  useEffect(() => closeAnnouncement, [])
  // The last one asked for stays drawn, as it was, while the dialog leaves.
  const [last, setLast] = useState(asked)
  if (asked && asked !== last) setLast(asked)
  const q = useAnnouncement(asked?.id ?? null, last?.id)
  const bars = useBars()
  const close = useCloseBar()
  const gone = q.error instanceof ApiError && q.error.status === 404
  const a = !gone && q.data?.id === last?.id ? q.data : undefined
  const offer = a?.level === 'urgent' && bars.some((b) => b.id === a.id)
  const [gotIt, setGotIt] = useState(false)
  if (open && offer !== gotIt) setGotIt(offer)
  const title = a?.title ?? last?.title ?? tan.bar.region
  const at = a?.at ?? last?.at
  const state = a ? 'text' : gone ? 'gone' : q.isError ? 'error' : 'loading'
  return (
    <ResponsiveDialog
      open={open}
      onOpenChange={(o) => !o && closeAnnouncement()}
      title={title}
      description={at ? absoluteTime(at) : undefined}
      footer={
        gotIt ? (
          <Button
            type="button"
            data-slot="announcement-dialog-got-it"
            onClick={() => {
              close.mutate(last!.id)
              closeAnnouncement()
            }}
          >
            {tan.dialog.gotIt}
          </Button>
        ) : (
          <Button type="button" variant="outline" onClick={closeAnnouncement}>
            {tan.dialog.close}
          </Button>
        )
      }
    >
      <Grows on={`${state} ${title} ${at ?? ''}`}>
        <div className="grid gap-3 py-1">
          {last && (
            <span className="flex items-center gap-2 justify-self-start">
              <LevelBadge kind={a?.level ?? last.level} color={a?.color ?? last.color} />
              {a?.test && (
                <span data-slot="announcement-only-you" className="pb-fade text-xs text-muted-foreground">
                  {tan.bar.onlyYou}
                </span>
              )}
            </span>
          )}
          <div data-slot="announcement-text">
            {a ? (
              <div className="pb-fade">
                <NoticeText html={a.html} lang={a.lang} onNavigate={closeAnnouncement} />
              </div>
            ) : gone ? (
              <p className="pb-fade text-sm text-muted-foreground">{tan.dialog.gone}</p>
            ) : q.isError ? (
              <div className="pb-fade">
                <ErrorState error={q.error} message={tan.dialog.failed} onRetry={() => void q.refetch()} />
              </div>
            ) : (
              <Arrive waiting={<p className="text-sm text-muted-foreground">{tan.dialog.loading}</p>} />
            )}
          </div>
        </div>
      </Grows>
    </ResponsiveDialog>
  )
}
