import { useEffect, useState } from 'react'
import { Copy } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useSession } from '@/api/hooks'
import { unsentDrafts } from '@/editor/draftStore'
import { dismissRescued, ownerIs, useRescuedTexts, type RescuedText } from '@/lib/rescuedText'
import { absoluteTime } from '@/lib/time'
import { viewAsId } from '@/lib/viewAs'
import { t } from '@/i18n'
import { Rows } from '@/components/ui/motion'

// Text that could not be kept anywhere when the session ended or the editor was left (lib/rescuedText): shown above
// everything, also on the sign-in page, until the person has copied it and let it go. The text is in a box that can be
// selected by hand, for a browser that refuses the clipboard. And the drafts in this browser whose page is gone, to
// their owner alone.
export function RescuedTexts() {
  const items = useRescuedTexts()
  // Someone else who signs in is not shown them. They stay, for their owner's next sign-in here.
  const session = useSession().data
  const user = session?.user?.id
  const owner = user ?? (session?.mode === 'single' ? 'local' : undefined)
  const mine = items.filter((item) => (owner ? ownerIs(item, owner) : !item.discard))
  // Of the stored ones one at a time, so that they do not cover the screen: nothing is lost by the others waiting.
  const kept = mine.filter((item) => item.discard)
  const shown = [...mine.filter((item) => !item.discard), ...kept.slice(0, 1)]
  // A session that is held reaches nothing yet.
  const ready = !!owner && !session?.hold && !session?.restricted
  useEffect(() => {
    if (!ready || viewAsId() !== null) return
    const drafts = unsentDrafts(owner)
    if (drafts.length === 0) return
    let here = true
    void import('@/editor/keptDrafts').then((m) => m.offerKeptDrafts(drafts, () => here)).catch(() => undefined)
    return () => void (here = false)
  }, [ready, owner])
  // Kept while there is none: the last one goes as the others do. Anew for another person, so that no copy of what
  // the one before wrote fades out in front of them.
  return (
    <Rows
      key={user ?? ''}
      as="div"
      // (Under the question before signing out, which may be about these.)
      className="empty:hidden [body:has([data-slot=sign-out-question])_&]:z-40 fixed right-(--safe-right) bottom-(--float-under) left-(--safe-left) z-[60] flex max-h-[min(80dvh,calc(100dvh-var(--float-under)-var(--safe-top)-1rem))] flex-col gap-2 overflow-y-auto p-2 sm:right-[calc(1rem+var(--safe-right))] sm:bottom-[calc(var(--float-under)+1rem)] sm:left-auto sm:w-[30rem] sm:p-0"
    >
      {shown.map((item) => (
        <Rescued key={`${item.ref}\n${item.at}`} item={item} kept={kept} />
      ))}
    </Rows>
  )
}

// `kept`: all the stored ones that wait, this one among them if it is one.
function Rescued({ item, kept }: { item: RescuedText; kept: readonly RescuedText[] }) {
  const r = t.modes.rescued
  const [note, setNote] = useState('')
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(item.text)
      setNote(r.copied)
    } catch {
      setNote(r.copyFailed)
    }
  }
  return (
    <section role="alert" className="rounded-lg border bg-popover p-3 text-popover-foreground shadow-lg">
      <h2 className="text-sm font-medium">{item.discard ? r.keptTitle : r.title}</h2>
      {item.title && <p className="mt-0.5 truncate text-xs text-muted-foreground">{r.forPage(item.title)}</p>}
      <p className="mt-1 text-xs text-muted-foreground">
        {item.discard ? r.keptHelp(absoluteTime(new Date(item.at).toISOString())) : r.help}
        {item.discard && kept.length > 1 && <span className="mt-1 block">{r.keptMore(kept.length - 1)}</span>}
      </p>
      <textarea
        readOnly
        value={item.text}
        onFocus={(e) => e.currentTarget.select()}
        className="mt-2 h-32 w-full resize-y rounded-md border bg-background p-2 font-mono text-xs"
      />
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <Button size="sm" onClick={() => void copy()}>
          <Copy />
          {r.copy}
        </Button>
        {item.discard && (
          <Button size="sm" variant="outline" onClick={() => kept.forEach(dismissRescued)}>
            {r.later}
          </Button>
        )}
        <Button
          size="sm"
          variant="outline"
          onClick={() => {
            item.discard?.()
            dismissRescued(item)
          }}
        >
          {r.dismiss}
        </Button>
        {note && (
          <span role="status" className="text-xs text-muted-foreground">
            {note}
          </span>
        )}
      </div>
    </section>
  )
}
