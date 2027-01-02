import { useCallback, useEffect, useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import { DiffView } from '@/components/history/DiffView'
import { HeaderChanges } from '@/components/history/HeaderChanges'
import { Legend } from '@/components/history/Legend'
import { RawDiff } from '@/components/history/RawDiff'
import { StopButtons, useStops } from '@/components/history/stops'
import { Button } from '@/components/ui/button'
import { diffLines, diffVersions, kindsOf, quietDoc, type VersionContent } from '@/diff'
import { t } from '@/i18n'
import { tk } from '@/i18n/kept'
import { touchHit } from '@/lib/touch'
import { cn } from '@/lib/utils'

// What changed in a page, for a short look: the comparison of its history (src/diff), with only the changes and what is
// next to them, or the same line by line.
export default function ChangeText({
  space,
  folder,
  older,
  newer,
  moved,
  onDevice,
  bar,
}: {
  space: string
  folder: string
  // The same one twice: there is nothing to compare, and the page is shown as it is.
  older: VersionContent | null
  newer: VersionContent | null
  // Its place or name is another one, which is said above.
  moved: boolean
  // It is of a space that is kept on this device, which has its pictures.
  onDevice: boolean
  // Where its buttons go, out of what scrolls.
  bar: HTMLElement | null
}) {
  const h = t.history
  const [raw, setRaw] = useState(false)
  const compares = older !== newer
  const result = useMemo(() => {
    const r = diffVersions(older, newer)
    return compares ? { ...r, doc: quietDoc(r.doc) } : r
  }, [older, newer, compares])
  const kinds = useMemo(() => kindsOf(result.doc), [result])
  const lines = useMemo(() => (raw ? diffLines(older?.body ?? '', newer?.body ?? '') : null), [raw, older, newer])
  const { drawn, ...stops } = useStops()
  // Whether there is more than is seen at once: without that there is nowhere to go.
  const [long, setLong] = useState(false)
  const [root, setRoot] = useState<HTMLElement | null>(null)
  const shown = useCallback(
    (el: HTMLElement | null) => {
      drawn(el)
      setRoot(el)
    },
    [drawn],
  )
  useEffect(() => {
    const box = root?.closest('[data-slot="dialog-body"]')
    if (!root || !box) return
    const measure = () => setLong(box.scrollHeight > box.clientHeight + 1)
    measure()
    const watch = new ResizeObserver(measure)
    watch.observe(root)
    return () => watch.disconnect()
  }, [root])
  if (compares && result.identical) return <p>{moved ? h.onlyMoved : h.identical}</p>
  return (
    <>
      {bar &&
        compares &&
        createPortal(
          <>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              aria-pressed={raw}
              className={cn('-ml-2 text-muted-foreground aria-pressed:bg-muted aria-pressed:text-foreground', touchHit)}
              onClick={() => setRaw(!raw)}
            >
              {h.raw}
            </Button>
            {!raw && long && stops.count > 1 && (
              <div className="ml-auto flex shrink-0 items-center gap-0.5">
                <span className="sr-only" aria-live="polite">
                  {stops.at >= 0 ? h.changePosition(stops.at + 1, stops.count) : ''}
                </span>
                <StopButtons onGo={stops.goTo} />
              </div>
            )}
          </>,
          bar,
        )}
      <div className="min-w-0 [&_.pb-diff]:pb-2!">
        {!raw && compares && <Legend kinds={kinds} quiet />}
        <HeaderChanges changes={compares ? result.header : []} quiet />
        {lines ? (
          <RawDiff diff={lines} fold={tk.diff.lines} />
        ) : (
          <DiffView
            doc={result.doc}
            label={h.open}
            onRendered={shown}
            space={space}
            folder={folder}
            onDevice={onDevice}
            fold={compares ? tk.diff.blocks : undefined}
          />
        )}
      </div>
    </>
  )
}
