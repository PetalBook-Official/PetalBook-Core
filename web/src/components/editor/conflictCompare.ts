// What differs between the two copies a conflict offers: the header field by field, and the text line by line, with the
// comparison of the page history.

import { diffHeader } from '@/diff/header'
import { diffLines, type LineOp } from '@/diff/lines'
import { othersOf, sameData, type ConflictInfo, fieldsOf } from '@/editor/saveController'
import { t } from '@/i18n'
import { isPageWidth, PAGE_WIDTH_KEY, widthName } from '@/lib/pageWidth'

// The unchanged lines shown on each side of a change.
export const CONTEXT = 2
// An unchanged line longer than this is cut short until the full text is asked for.
export const LONG_LINE = 160

export interface Field {
  key: string
  label: string
  mine: string
  theirs: string
  differs: boolean
}

export type Row = { kind: 'line'; text: string; differs: boolean } | { kind: 'gap'; count: number }

// The rows as they are drawn: lines that differ and follow one another are one block.
export type Block = { kind: 'gap'; count: number } | { kind: 'line'; text: string } | { kind: 'run'; lines: string[] }

// A block begins and ends with words, so that its colour lies evenly around them: a blank line that came with them is
// drawn plain, and not at all at an edge of the box or beside lines left out. Of blank lines alone all are coloured.
export function blocksOf(rows: Row[]): Block[] {
  const blocks: Block[] = []
  const plain = (lines: string[]) => blocks.push(...lines.map((text) => ({ kind: 'line' as const, text })))
  for (let i = 0; i < rows.length;) {
    const row = rows[i]
    if (row.kind === 'gap' || !row.differs) {
      blocks.push(row.kind === 'gap' ? row : { kind: 'line', text: row.text })
      i++
      continue
    }
    const lines: string[] = []
    const before = rows[i - 1]
    for (let r = rows[i]; r?.kind === 'line' && r.differs; r = rows[++i]) lines.push(r.text)
    const first = lines.findIndex((l) => l.trim() !== '')
    const last = lines.findLastIndex((l) => l.trim() !== '')
    if (first > 0 && before?.kind === 'line') plain(lines.slice(0, first))
    blocks.push({ kind: 'run', lines: first < 0 ? lines : lines.slice(first, last + 1) })
    if (first >= 0 && rows[i]?.kind === 'line') plain(lines.slice(last + 1))
  }
  return blocks
}

const written = (key: string, v: unknown): string => {
  if (v === undefined || v === null) return ''
  if (key === PAGE_WIDTH_KEY && isPageWidth(v)) return widthName(v)
  return typeof v === 'string' ? v : JSON.stringify(v)
}

const otherLabel = (key: string): string =>
  key === 'cover' ? t.history.coverKey : key === PAGE_WIDTH_KEY ? t.history.pageWidthKey : t.history.otherKey(key)

export function compareFields({ mine, theirs, fileMeta }: ConflictInfo): Field[] {
  const other = fieldsOf(theirs.meta)
  const named = (
    [
      ['title', t.conflict.title_],
      ['subtitle', t.conflict.subtitle_],
      ['source', t.conflict.source_],
      ['tags', t.conflict.tags_],
    ] as const
  ).map(([key, label]) => {
    const text = (v: string | string[]) => (Array.isArray(v) ? t.fmt.list(v) : v)
    return { key, label, mine: text(mine[key]), theirs: text(other[key]), differs: !sameData(mine[key], other[key]) }
  })
  // Without `others` the person's copy has the file's other keys. Against the file itself nothing of theirs can differ.
  const others = mine.others ?? (fileMeta && othersOf(fileMeta))
  const rest = others
    ? diffHeader(othersOf(theirs.meta), others).flatMap((c) =>
        // `created` cannot be removed, so leaving it out is not a change.
        c.kind !== 'other' || (c.key === 'created' && c.change === 'removed')
          ? []
          : [
              {
                key: c.key,
                label: otherLabel(c.key),
                mine: written(c.key, c.to),
                theirs: written(c.key, c.from),
                differs: true,
              },
            ],
      )
    : []
  return [...named, ...rest]
}

export const compareText = (info: ConflictInfo): LineOp[] => diffLines(info.theirs.body, info.mine.body ?? '').ops

// One side's lines: all of them, or those around a change with the number left out in between. A line left out on its
// own is shown instead, as saying so would take the same room.
export function rowsOf(ops: LineOp[], side: 'mine' | 'theirs', full: boolean): Row[] {
  const keep = ops.map(() => full)
  if (!full)
    ops.forEach((op, i) => {
      if (op.type !== 'eq')
        for (let k = Math.max(0, i - CONTEXT); k <= i + CONTEXT && k < ops.length; k++) keep[k] = true
    })
  keep.forEach((kept, i) => {
    if (!kept && (i === 0 || keep[i - 1]) && (i === ops.length - 1 || keep[i + 1])) keep[i] = true
  })
  // The comparison is from theirs to mine: what it inserts is only in mine.
  const own = side === 'mine' ? 'ins' : 'del'
  const rows: Row[] = []
  let gap = 0
  ops.forEach((op, i) => {
    if (!keep[i]) return void gap++
    if (gap) rows.push({ kind: 'gap', count: gap })
    gap = 0
    if (op.type === 'eq')
      rows.push({
        kind: 'line',
        differs: false,
        text: !full && op.text.length > LONG_LINE ? `${op.text.slice(0, LONG_LINE)}…` : op.text,
      })
    else if (op.type === own) rows.push({ kind: 'line', differs: true, text: op.text })
  })
  if (gap) rows.push({ kind: 'gap', count: gap })
  return rows
}
