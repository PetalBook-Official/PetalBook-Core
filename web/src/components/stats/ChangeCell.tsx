import { changeOf, changeWords, type ChangeWords } from './change'

// A row's change from the period before: an arrow and the share, the words for who does not see them.
export function ChangeCell({
  now,
  before,
  underOne,
  words,
}: {
  now: number
  before: number
  underOne: string
  words: ChangeWords
}) {
  const c = changeOf(now, before, underOne)
  const said = changeWords(c, words)
  // No share to show: the words of the tiles.
  if (c.direction === 0 || c.percent === null)
    return <span className="block text-xs whitespace-normal text-muted-foreground">{said}</span>
  return (
    <span className="tabular-nums" title={said}>
      <span aria-hidden="true">
        {c.direction > 0 ? '↑ ' : '↓ '}
        {c.percent}
      </span>
      <span className="sr-only">{said}</span>
    </span>
  )
}
