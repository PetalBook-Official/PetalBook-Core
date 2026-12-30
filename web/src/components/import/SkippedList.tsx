// What an import left out, and why (docs/api.md, "Import"): the first few, and all that the report names in a box that
// scrolls under its title.

import { useId, useRef, useState } from 'react'
import type { ImportReport, ImportSkipped } from '@/api/types'
import { Button } from '@/components/ui/button'
import { Reveal } from '@/components/ui/motion'
import { scrollFadeDownClass, useScrollFadeDown } from '@/components/ui/scroll-fade'
import { t } from '@/i18n'
import { formatBytes } from '@/lib/bytes'
import { ROW_LIST, ROW_SECOND, ROW_TITLE, ROW_TWO } from '@/lib/listRow'
import { useFadeUnder } from '@/lib/scrolledUnder'

const FIRST = 5

/** Why, in the words of the interface; a code this app does not know (of a newer server, or none) has general ones. */
function whyOf({ code, limit }: ImportSkipped): string {
  const words = t.import.reasons
  const known = code && Object.hasOwn(words, code) ? words[code as keyof typeof words] : words.other
  return typeof known === 'function' ? known(limit ? formatBytes(limit) : '') : known
}

function Row({ entry }: { entry: ImportSkipped }) {
  const at = entry.path.lastIndexOf('/') + 1
  const page = entry.page?.replace(/\.(md|markdown)$/i, '')
  const second = page ? `${whyOf(entry)} · ${t.import.usedIn(page)}` : whyOf(entry)
  return (
    <li className={`flex min-w-0 items-center px-2 ${ROW_TWO}`}>
      <span className="min-w-0 flex-1">
        {/* The folders give way first: the name of the file says more. */}
        <span className="flex min-w-0" title={entry.path}>
          {at > 0 && (
            <span className={`${ROW_TITLE} shrink-[99] font-normal text-muted-foreground`}>
              {entry.path.slice(0, at)}
            </span>
          )}
          <span className={ROW_TITLE}>{entry.path.slice(at)}</span>
        </span>
        <span className={`block ${ROW_SECOND}`} title={second}>
          {second}
        </span>
      </span>
    </li>
  )
}

const rowsOf = (entries: ImportSkipped[]) => entries.map((s, i) => <Row key={`${s.path}:${i}`} entry={s} />)

export function SkippedList({ report }: { report: ImportReport }) {
  const [all, setAll] = useState(false)
  const head = useFadeUnder()
  const box = useRef<HTMLDivElement>(null)
  useScrollFadeDown(box)
  const id = useId()
  const { skipped, skippedMore = 0 } = report
  if (skipped.length === 0) return null
  return (
    <section aria-labelledby={`${id}-title`} className="min-w-0 rounded-lg border" data-slot="import-skipped">
      <div ref={head} className="pb-fade-under relative z-10 rounded-t-lg bg-background px-4 pt-3 pb-1">
        <h3 id={`${id}-title`} className="text-sm font-medium">
          {t.import.skippedTitle(skipped.length + skippedMore)}
        </h3>
      </div>
      <div
        ref={box}
        id={`${id}-box`}
        role="group"
        aria-labelledby={`${id}-title`}
        tabIndex={all ? 0 : undefined}
        className={`max-h-[min(28rem,60dvh)] overscroll-contain rounded-b-lg px-2 pb-1 outline-none focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:ring-inset ${scrollFadeDownClass}`}
        data-slot="import-skipped-box"
      >
        <ul className={ROW_LIST}>{rowsOf(skipped.slice(0, FIRST))}</ul>
        <Reveal open={all}>
          <ul className={`${ROW_LIST} pt-px`}>{rowsOf(skipped.slice(FIRST))}</ul>
        </Reveal>
      </div>
      {skipped.length > FIRST && (
        <div className="px-1.5 pt-1 pb-2">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            aria-expanded={all}
            aria-controls={`${id}-box`}
            onClick={() => setAll(!all)}
          >
            {all ? t.import.showFewerSkipped : t.import.showAllSkipped(skipped.length)}
          </Button>
        </div>
      )}
      {skippedMore > 0 && (
        <p className="px-4 pb-3 text-xs text-muted-foreground">{t.import.skippedMore(skippedMore)}</p>
      )}
    </section>
  )
}
