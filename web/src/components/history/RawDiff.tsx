import type { LineDiff, LineOp } from '@/diff'
import { Fragment, useMemo, useRef, useState } from 'react'
import { scrollFadeTouchClass, useScrollFade } from '@/components/ui/scroll-fade'
import { t } from '@/i18n'

// A line-by-line comparison of the Markdown text. A sign column says what each
// line is, so it does not depend on color.
// `fold`: names a run of lines in which nothing changed, which stands in one line until it is pressed.
export function RawDiff({ diff, fold }: { diff: LineDiff; fold?: (lines: number) => string }) {
  const fadeRef = useRef<HTMLDivElement>(null)
  useScrollFade(fadeRef)
  const runs = useMemo(() => runsOf(diff.ops, !!fold), [diff, fold])
  const [open, setOpen] = useState<number[]>([])
  if (diff.ops.length === 0) return <p className="text-sm text-muted-foreground">{t.history.identical}</p>
  return (
    <div
      ref={fadeRef}
      className={`pb-rawdiff ${fold ? 'pb-rawdiff-quiet' : ''} ${scrollFadeTouchClass} rounded-lg border`}
      role="table"
      aria-label={t.history.raw}
    >
      {runs.map((run) =>
        run.folded && !open.includes(run.at) ? (
          <div key={run.at} role="row">
            <span role="cell" className="pb-fold px-3">
              <button type="button" onClick={() => setOpen([...open, run.at])}>
                {fold!(run.ops.length)}
              </button>
            </span>
          </div>
        ) : (
          <Fragment key={run.at}>
            {run.folded && (
              // Where the keyboard goes on from when the button has gone.
              <div role="row" tabIndex={-1} ref={focused} className="sr-only">
                <span role="cell">{fold!(run.ops.length)}</span>
              </div>
            )}
            {run.ops.map((op, i) => (
              <Line key={i} op={op} />
            ))}
          </Fragment>
        ),
      )}
    </div>
  )
}

const focused = (el: HTMLElement | null) => el?.focus({ preventScroll: true })

function Line({ op }: { op: LineOp }) {
  return (
    <div className="pb-line" data-op={op.type} role="row">
      <span className="pb-no" role="cell">
        {op.oldLine ?? ''}
      </span>
      <span className="pb-no" role="cell">
        {op.newLine ?? ''}
      </span>
      <span className="pb-sign" role="cell">
        <span aria-hidden>{op.type === 'ins' ? '+' : op.type === 'del' ? '−' : ''}</span>
        <span className="sr-only">
          {op.type === 'ins' ? t.history.srAdded : op.type === 'del' ? t.history.srRemoved : ''}
        </span>
      </span>
      <span className="pb-text" role="cell">
        {op.text === '' ? ' ' : op.text}
      </span>
    </div>
  )
}

// The lines beside a change that stay.
const BESIDE = 2
function runsOf(ops: LineOp[], folds: boolean): { at: number; ops: LineOp[]; folded: boolean }[] {
  if (!folds) return [{ at: 0, ops, folded: false }]
  const near = new Set<number>()
  ops.forEach((op, i) => {
    if (op.type !== 'eq') for (let k = i - BESIDE; k <= i + BESIDE; k++) near.add(k)
  })
  const runs: { at: number; ops: LineOp[]; folded: boolean }[] = []
  ops.forEach((op, i) => {
    const folded = !near.has(i)
    const last = runs.at(-1)
    if (last?.folded === folded) last.ops.push(op)
    else runs.push({ at: i, ops: [op], folded })
  })
  return runs.map((r) => ({ ...r, folded: r.folded && r.ops.length > 1 }))
}
