import type { DiffKind } from '@/diff'
import { t } from '@/i18n'
import { cn } from '@/lib/utils'

// What the colors and lines mean, each shown the way it is drawn: only those that are there. `quiet`: for a short look,
// where green and red need no words.
export function Legend({ kinds, quiet = false }: { kinds: ReadonlySet<DiffKind>; quiet?: boolean }) {
  const h = t.history
  const formatted = kinds.has('fmt') || kinds.has('block')
  const plain = !quiet && (kinds.has('ins') || kinds.has('del'))
  if (!plain && !formatted && !kinds.has('move')) return null
  return (
    <ul
      aria-label={h.legend}
      className={cn('pb-diff-sample flex flex-wrap gap-x-4 gap-y-1 text-xs', quiet ? 'pb-diff-quiet mb-4' : 'mt-2')}
    >
      {!quiet && kinds.has('ins') && (
        <li>
          <ins>{h.added}</ins>
        </li>
      )}
      {!quiet && kinds.has('del') && (
        <li>
          <del>{h.removed}</del>
        </li>
      )}
      {formatted && (
        <li className={kinds.has('block') ? 'pb-diff-beside' : undefined}>
          <span className={kinds.has('fmt') ? 'pb-diff-fmt' : undefined}>{h.formatted}</span>
        </li>
      )}
      {kinds.has('move') && <li className="pb-diff-beside pb-diff-move">{h.legendMoved}</li>}
    </ul>
  )
}
