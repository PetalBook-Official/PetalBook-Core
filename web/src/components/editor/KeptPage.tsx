import { useEffect, useEffectEvent, useLayoutEffect, useState } from 'react'
import { History } from 'lucide-react'
import type { Page } from '@/api/types'
import { fieldsOf } from '@/editor/saveController'
import { StaticBody } from '@/components/reading/StaticBody'
import { editorColumn } from '@/components/layout/frames'
import { ToolbarRoom, type KnownHead } from '@/components/skeletons'
import { Notice } from '@/components/layout/Notice'
import { useStays } from '@/components/ui/motion'
import { useAppTooOld } from '@/lib/appTooOld'
import { momentText } from '@/lib/time'
import type { PageWidth } from '@/lib/pageWidth'
import { tcn } from '@/i18n/connection'
import { StillFields, subtitleKey, textKey } from './stillPage'

// A page as an app has it from an earlier opening (lib/lastAnswers), whole and to read, while the server does not give
// it: nobody writes on an old text without knowing. Once the app counts as not connected the editor opens on it
// (EditorHost), under a line that says so. Everything stands where the editor will have it, which takes its
// place once the page has been read.

/** For so long nothing is said: most answers come sooner. */
export const KEPT_AFTER_MS = 1000

/** Whether `on` has held for that long, for what `key` names. */
export function useLate(on: boolean, key: string): boolean {
  const [late, setLate] = useState('')
  useEffect(() => {
    if (!on) return
    const timer = setTimeout(() => setLate(key), KEPT_AFTER_MS)
    return () => clearTimeout(timer)
  }, [on, key])
  return on && late === key
}

/** The person's own text where the server has a draft of theirs, as the editor would open it. */
const asOpened = (page: Page): Page => (page.draft ? { ...page, meta: page.draft.meta, body: page.draft.body } : page)

export function KeptPage({
  page: read,
  space,
  head,
  width,
  write,
  onLeave,
}: {
  page: Page
  space: string
  head?: KnownHead
  width: PageWidth
  write: boolean
  // Where the window was scrolled to as this goes.
  onLeave: (y: number) => void
}) {
  const page = asOpened(read)
  const { subtitle } = fieldsOf(page.meta)
  const left = useEffectEvent(onLeave)
  useLayoutEffect(() => () => left(window.scrollY), [])
  const underTitle = useStays(subtitleKey(read))
  const body = useStays(textKey(read))
  return (
    <>
      {write && <ToolbarRoom />}
      {head?.cover}
      <article data-slot="kept-page" className={`group/title ${editorColumn(width)}`}>
        {head?.row}
        {head?.title}
        {(write || subtitle) && (
          <div
            className="pb-subtitle mt-1 break-words whitespace-pre-wrap select-text pointer-coarse:min-h-9"
            {...underTitle}
          >
            {subtitle || <br />}
          </div>
        )}
        <StillFields page={page} rev={read.rev} write={write} />
        <div {...body}>
          <StaticBody markdown={page.body} space={space} folder={page.folder} />
        </div>
      </article>
    </>
  )
}

export interface KeptNote {
  // When the server last gave the page.
  at: number
  // It is being asked for; else it is again once there is a connection.
  asking: boolean
  write: boolean
  // It is in the editor. That what is written is kept and sent later stands in the bar at the top of the window.
  open?: boolean
}
/** The notice of a page that is shown as it was kept. It keeps its words while it goes. */
export function KeptBar({ note }: { note: KeptNote | null }) {
  const { kept } = tcn
  const old = useAppTooOld()
  const [last, setLast] = useState(note)
  if (note && note !== last) setLast(note)
  if (!last) return null
  const later = old === 'interface' ? tcn.old.interface.later : old ? tcn.old.later : kept.later
  const next = last.open ? '' : last.asking ? kept.asking : last.write ? later : ''
  return (
    <Notice
      open={!!note}
      placed={false}
      kind="kept"
      tone="quiet"
      slot="kept-bar"
      icon={<History />}
      on={next}
      text={
        <>
          {kept.at(momentText(new Date(last.at).toISOString()))}
          {next && <> {next}</>}
        </>
      }
    />
  )
}

/** Puts the window back where it was as the editor takes the kept page's place: its text is there a moment later. */
export function putBack(y: number): () => void {
  let frames = 30
  let frame = 0
  const stop = () => {
    cancelAnimationFrame(frame)
    for (const e of HANDS) window.removeEventListener(e, stop)
  }
  const look = () => {
    if (Math.abs(window.scrollY - y) > 0.5) window.scrollTo({ top: y, behavior: 'instant' })
    if (--frames > 0) frame = requestAnimationFrame(look)
    else stop()
  }
  for (const e of HANDS) window.addEventListener(e, stop, { passive: true })
  look()
  return stop
}
const HANDS = ['wheel', 'touchmove', 'keydown', 'pointerdown'] as const
