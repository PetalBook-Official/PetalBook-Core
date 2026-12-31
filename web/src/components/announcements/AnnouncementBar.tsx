// The notice for an announcement (docs/api.md, "Announcements"): one at a time, the first of those that run. It comes and
// goes by itself only while nothing is being typed or laid over the page (useCalm), and at the person's own press at once.
import { useEffect, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { useCloseBar, useReadAhead, type AnnouncementBar as Bar } from '@/api/announcements'
import { keys, useBars, useUnreadCount } from '@/api/hooks'
import { Notice } from '@/components/layout/Notice'
import { tan } from '@/i18n/announcements'
import { versionToCome } from '@/lib/clientInfo'
import type { NoticeTone } from '@/lib/notices'
import { LevelIcon } from './levels'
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

const TONE: Record<Bar['color'], NoticeTone> = { blue: 'general', white: 'white', amber: 'warning', red: 'urgent' }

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

  // Its text is read ahead while the page is quiet, so that opening it waits for nothing.
  const readAhead = useReadAhead()
  const ahead = want && calm === 'quiet' ? shown[0]?.id : undefined
  useEffect(() => {
    if (ahead) readAhead(ahead)
  }, [ahead, readAhead])

  const close = useCloseBar()
  const dismiss = (id: string) => {
    setClosed((c) => new Set(c).add(id))
    close.mutate(id, {
      onError: () => {
        setClosed((c) => {
          const n = new Set(c)
          n.delete(id)
          return n
        })
        toast.error(tan.bar.closeFailed)
      },
    })
  }

  // It keeps saying what it said while it goes.
  const [last, setLast] = useState<Bar[]>([])
  if (shown.length > 0 && !sameBars(shown, last)) setLast(shown)
  const now = shown.length > 0 ? shown : last
  const bar = now[0]
  if (!bar) return null
  return (
    <Notice
      open={want}
      // It comes from the server, and not with a page.
      placed={false}
      atOnce={calm === 'keyboard'}
      kind={bar.level === 'urgent' ? 'urgent' : 'announcement'}
      tone={TONE[bar.color]}
      on={bar.id}
      role="region"
      label={tan.bar.region}
      slot="announcement-bar"
      data={{ 'data-level': bar.level, 'data-color': bar.color }}
      lang={bar.lang}
      title={bar.title}
      icon={<LevelIcon kind={bar.level} />}
      text={
        <>
          <span className="sr-only">{tan.kinds[bar.level]} </span>
          {now.length > 1 && (
            <span data-slot="announcement-position" className="mr-1.5 tabular-nums">
              {tan.bar.position(1, now.length)}
            </span>
          )}
          {/* A draft shown to its writer alone. */}
          {bar.test && (
            <span data-slot="announcement-only-you" className="mr-1.5 opacity-80">
              {tan.bar.onlyYou}
            </span>
          )}
          {bar.title}
        </>
      }
      actions={[{ label: tan.bar.view, slot: 'announcement-view', onClick: () => openAnnouncement(bar) }]}
      close={{ label: tan.bar.close, slot: 'announcement-close', onClose: () => dismiss(bar.id) }}
    />
  )
}

const sameBars = (a: Bar[], b: Bar[]) => a.length === b.length && a.every((x, i) => x === b[i])
