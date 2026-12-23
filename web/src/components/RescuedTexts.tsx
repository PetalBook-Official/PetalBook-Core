import { useState } from 'react'
import { Copy } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useSession } from '@/api/hooks'
import { dismissRescued, ownerIs, useRescuedTexts, type RescuedText } from '@/lib/rescuedText'
import { t } from '@/i18n'
import { Rows } from '@/components/ui/motion'

// Text that could not be kept anywhere when the session ended (lib/rescuedText): shown above everything, also on the
// sign-in page, until the person has copied it and let it go. The text is in a box that can be selected by hand,
// for a browser that refuses the clipboard.
export function RescuedTexts() {
  const items = useRescuedTexts()
  // Someone else who signs in is not shown them. They stay, for their owner's next sign-in here.
  const user = useSession().data?.user?.id
  const shown = user ? items.filter((item) => ownerIs(item, user)) : items
  // Kept while there is none: the last one goes as the others do. Anew for another person, so that no copy of what
  // the one before wrote fades out in front of them.
  return (
    <Rows
      key={user ?? ''}
      as="div"
      className="empty:hidden fixed right-(--safe-right) bottom-(--float-under) left-(--safe-left) z-[60] flex max-h-[min(80dvh,calc(100dvh-var(--float-under)-var(--safe-top)-1rem))] flex-col gap-2 overflow-y-auto p-2 sm:right-[calc(1rem+var(--safe-right))] sm:bottom-[calc(var(--float-under)+1rem)] sm:left-auto sm:w-[28rem] sm:p-0"
    >
      {shown.map((item) => (
        <Rescued key={`${item.ref}\n${item.at}`} item={item} />
      ))}
    </Rows>
  )
}

function Rescued({ item }: { item: RescuedText }) {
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
      <h2 className="text-sm font-medium">{r.title}</h2>
      {item.title && <p className="mt-0.5 truncate text-xs text-muted-foreground">{r.forPage(item.title)}</p>}
      <p className="mt-1 text-xs text-muted-foreground">{r.help}</p>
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
        <Button size="sm" variant="outline" onClick={() => dismissRescued(item)}>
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
