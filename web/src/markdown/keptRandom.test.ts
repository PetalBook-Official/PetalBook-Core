import { getSchema } from '@tiptap/core'
import { expect, it } from 'vitest'
import { docToMarkdown, extensions, markdownToDoc } from './index'

// What kept.ts keeps, in random documents: inside lists, quotes, notes and tables, beside each other and beside text
// that could take part in it. The same documents each time.

let seed = 20261230
const random = () => {
  seed = (seed + 0x6d2b79f5) | 0
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296
}
const pick = <T>(from: T[]) => from[Math.floor(random() * from.length)]
const some = <T>(most: number, make: (i: number) => T) =>
  Array.from({ length: 1 + Math.floor(random() * most) }, (_, i) => make(i))

const TEXT = ['a', '字', '**b**', '`c`', '[t](u)', '![p](q.png)', '<b>', '\\!', '\\\\', '\\[', '(', ':', '$x$', '&amp;']
const KEPT = [
  '[](u)',
  '[](u "t")',
  '[ ](<a b>)',
  '[](u?a=1&b=2)',
  '[z](u_(1))',
  '\\![](u)',
  '&#33;[](w)',
  '**\\![](u)**',
]
const line = () => some(4, () => pick(pick([TEXT, KEPT, ['[a][q]', '![x][q]']]))).join(pick(['', ' ']))
const definition = () =>
  pick(['', '', ' ', '   ']) +
  `[${pick(['q', 'r', '//'])}]: ${pick(['u', '<a b>', 'https://e.com/?a=1&b=2'])}` +
  pick(['', ' "t"', ' (备注)', ' "x\n    - y"', '\n"t"', " 'x\n     # y\n z'"])

const within = (text: string, first: string, further: string) =>
  text
    .split('\n')
    .map((l, i) => (i === 0 ? first + l : l && further + l))
    .join('\n')

function block(depth: number): string {
  const inner = () => blocks(depth - 1)
  const kind = random() * (depth ? 1 : 0.6)
  if (kind < 0.3) return some(3, definition).join('\n')
  if (kind < 0.38) return `| ${line()} | b |\n| --- | --- |\n| ${line()} | ${line()} |`
  if (kind < 0.45) return `# ${line()}`
  if (kind < 0.6) return line()
  if (kind < 0.7) return within(inner(), pick(['> ', '>', '>   ', '>\t']), '> ')
  if (kind < 0.78) return within(inner(), `[^${Math.floor(random() * 1e9)}]: `, '    ')
  const first = pick([1, 3, 999999998])
  const [ordered, gap, task] = [random() < 0.5, pick([' ', '  ', '    ']), random() < 0.4]
  return some(3, (i) => {
    const marker = (ordered ? `${Math.min(first + i, 999999999)}.` : '-') + gap
    return within((task ? `[ ] ${line()}\n\n` : '') + inner(), marker, ' '.repeat(marker.length))
  }).join('\n\n')
}
const blocks = (depth: number): string => some(3, () => block(depth)).join('\n\n')

// As the editor holds it. The spaces a further line of a definition starts with say nothing.
const schema = getSchema(extensions)
const meaning = (markdown: string) =>
  JSON.stringify(schema.nodeFromJSON(markdownToDoc(markdown)), (key, value) =>
    key === 'value' && /^\s*\[/.test(value) ? value.replace(/\n\s*/g, '\n').trim() : value,
  )

it('says the same after a save, and a second save changes nothing', () => {
  for (let i = 0; i < 60; i++) {
    const source = blocks(i % 3)
    const once = docToMarkdown(markdownToDoc(source))
    expect(meaning(once), source).toBe(meaning(source))
    expect(docToMarkdown(markdownToDoc(once)), source).toBe(once)
  }
})
