// @ts-expect-error node types are not part of the app's build
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

// The text of a row stands in its middle. On a touch screen a link and a button are at least 44 px high (index.css), so one
// that puts its text at the start of that height, or lines it up by the baseline, shows it above the middle: the row is
// `items-center`, and words of two sizes share a baseline in a span inside it.

const sources = import.meta.glob(['/src/**/*.tsx', '!/src/**/*.test.tsx'], {
  query: '?raw',
  import: 'default',
  eager: true,
}) as Record<string, string>

// Rows of several lines, whose first line has the icon or the date beside it, with the same space above and below.
const SEVERAL_LINES: Record<string, string> = {
  'components/admin/AuditSection.tsx': 'the action with who and what under it, beside a time at the top of its cell',
  'components/admin/ProvidersSection.tsx': 'a kind of provider: its name and a text of some lines beside its icon',
}

/** The opening tags of links and buttons in a file, whole (a tag may hold arrow functions and templates). */
function tags(text: string): string[] {
  const out: string[] = []
  for (const m of text.matchAll(/<(?:a|Link|NavLink|button|Button)(?=[\s>])/g)) {
    let depth = 0
    let i = m.index + m[0].length
    for (; i < text.length; i++) {
      if (text[i] === '{') depth++
      else if (text[i] === '}') depth--
      else if (text[i] === '>' && depth === 0) break
    }
    out.push(text.slice(m.index, i))
  }
  return out
}
const offends = (tag: string) =>
  /(?<![\w:-])items-(?:baseline|start)(?![\w-])/.test(tag) && !/(?<![\w:-])flex-col(?![\w-])/.test(tag)

describe('the text of a row is in its middle', () => {
  const found = Object.entries(sources)
    .filter(([, text]) => tags(text).some(offends))
    .map(([file]) => file.replace('/src/', ''))
  it('has no link and no button that lines its content up at the top or by the baseline', () => {
    expect(found.filter((f) => !(f in SEVERAL_LINES))).toEqual([])
  })
  it('is where the 44 px of index.css put a link that is only text, whoever wrote it', () => {
    const css: string = readFileSync('src/index.css', 'utf8')
    const net = css.slice(css.indexOf('A safety net for controls'))
    expect(net.match(/a\[href\][^{]*\{\s*min-height: 2\.75rem !important;[^}]*align-content: center;/)).not.toBeNull()
  })
  it('lists no file that has none any more', () => {
    expect(Object.keys(SEVERAL_LINES).filter((f) => !found.includes(f))).toEqual([])
  })
  it('has no label that puts its box at the top of a tap area (lib/listRow, CHECK_LABEL)', () => {
    const bad = Object.entries(sources).flatMap(([file, text]) =>
      [...text.matchAll(/<label\b[^>]*?className=(?:"([^"]*)"|\{`([^`]*)`)/g)]
        .filter(
          (m) =>
            /(?<![\w:-])flex(?![\w-])/.test(m[1] ?? m[2]) && /(?<![\w:-])items-(?:start|baseline)/.test(m[1] ?? m[2]),
        )
        .map(() => file),
    )
    expect(bad).toEqual([])
  })
})
