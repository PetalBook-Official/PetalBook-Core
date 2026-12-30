import { t } from '@/i18n'

// What the colors and lines mean, each shown the way it is drawn.
export function Legend() {
  return (
    <ul aria-label={t.history.legend} className="pb-diff-sample mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs">
      <li>
        <ins>{t.history.added}</ins>
      </li>
      <li>
        <del>{t.history.removed}</del>
      </li>
      <li>
        <span className="pb-diff-fmt">{t.history.formatted}</span>
      </li>
      <li>
        <span className="pb-diff-move">{t.history.legendMoved}</span>
      </li>
    </ul>
  )
}
