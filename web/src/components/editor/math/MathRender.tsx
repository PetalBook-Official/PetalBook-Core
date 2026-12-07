import { t } from '@/i18n'
import { MAX_FORMULA_CHARS } from './mathRender'
import { useMath } from './useMath'

// The explanation under a formula that does not draw.
function reason(error: string): string {
  return error === 'too long' ? t.math.tooLong(MAX_FORMULA_CHARS) : error
}

// A formula as the reader sees it: drawn by KaTeX; while the library loads, or when it cannot, or when the
// formula has an error, its source (with the reason). `fence` is how the source is written around it.
export function MathRender({
  value,
  display,
  block = false,
  alert = false,
}: {
  value: string
  display: boolean
  // In a block of its own: the source and the reason are stacked, not run into the line.
  block?: boolean
  // The error is announced to a screen reader (a formula being edited), not on every page open.
  alert?: boolean
}) {
  const { drawn, unavailable } = useMath(value, display)
  const fence = display ? '$$' : '$'
  if (value.trim() === '') return <span className="pb-math-empty">{block ? t.math.emptyBlock : t.math.empty}</span>
  if (drawn?.html !== undefined)
    return <span className="pb-math-drawn" dangerouslySetInnerHTML={{ __html: drawn.html }} />
  const error = drawn?.error
  if (error === undefined) {
    // Not drawn yet (loading) or not drawable at all (the chunk is missing): the source stands in.
    return (
      <span
        className={block ? 'pb-math-fallback pb-math-fallback-block' : 'pb-math-fallback'}
        data-state={unavailable ? 'unavailable' : 'loading'}
        title={unavailable ? t.math.unavailable : undefined}
      >
        {block ? value : `${fence}${value}${fence}`}
      </span>
    )
  }
  const message = reason(error)
  return block ? (
    <span className="pb-math-error pb-math-error-block" data-state="error">
      <code>{value}</code>
      <span className="pb-math-error-message" role={alert ? 'alert' : undefined}>
        {t.math.error}: {message}
      </span>
    </span>
  ) : (
    <span
      className="pb-math-error"
      data-state="error"
      title={`${t.math.error}: ${message}`}
      role={alert ? 'alert' : undefined}
    >
      <code>{`${fence}${value}${fence}`}</code>
    </span>
  )
}
