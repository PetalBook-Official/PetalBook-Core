import ts from 'typescript'
// @ts-expect-error: a test runs in Node, whose types the app does not load
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

// One style of motion everywhere (docs/design/motion.md, "Tokens"): no duration and no curve but the tokens, no
// transition of everything, no animation of its own. What has to differ is named below, with the reason.

const SOURCES = import.meta.glob<string>(['/src/**/*.{ts,tsx}', '!/src/**/*.test.*', '!/src/testing/**'], {
  query: '?raw',
  import: 'default',
  eager: true,
})
const SHEETS = ['bars', 'edges', 'fields', 'index', 'motion', 'sheets', 'titlebar', 'toast']

const DURATION = /^duration-(?:press|fast|base|slow|rise|sink|page|0)$/
const EASE = /^ease-(?:enter|leave|move|page|out)$/
const ANIMATE = /^animate-(?:in|out|spin|pulse|none)$/
// What goes from one place or size to another; a change of color or opacity alone has Tailwind's own time, 150 ms.
const MOVES =
  /^transition(?:-transform|-\[[^\]]*(?:transform|translate|scale|width|height|margin|padding|left|right|top|grid|inset|dashoffset)[^\]]*\])?$/
// The answer to a press is a small thing under the finger: a time of its own is enough.
const PRESSED = /(?:^|[\s:])(?:group-)?active(?:\/\w+)?:(?:[^\s:]+:)*-?(?:scale|translate)/

// The words of the classes, without their variants.
const words = (unit: string) =>
  unit.split(/\s+/).map((w) => w.replace(/^(?:(?:[^\s:[\]]|\[[^\]]*\]|\([^)]*\))+:)+/, '').replace(/^!|!$/g, ''))

export function faults(unit: string): string[] {
  const all = words(unit)
  const out = all.filter(
    (w) =>
      w === 'transition-all' ||
      (/^duration-[[(\d]/.test(w) && !DURATION.test(w)) ||
      (/^ease-(?:linear|in$|in-out|\[|\()/.test(w) && !EASE.test(w)) ||
      (/^animate-[a-z[(]/.test(w) && !ANIMATE.test(w)) ||
      /^delay-[[(\d]/.test(w),
  )
  const timed = all.some((w) => DURATION.test(w))
  // (A word on its own is the name of a property, not a class.)
  if (
    unit !== 'transition' &&
    all.some((w) => MOVES.test(w)) &&
    !(timed && (all.some((w) => EASE.test(w)) || PRESSED.test(unit)))
  )
    out.push('a movement without its time and curve')
  if (all.some((w) => /^animate-(?:in|out)$/.test(w)) && !timed) out.push('an animation without its time')
  return out
}

// The classes of one element: everything said in one `className` or `cn()`, else one string.
function units(path: string, text: string): string[] {
  const file = ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX)
  const out: string[] = []
  const strings = (node: ts.Node, into: string[]) => {
    if (ts.isStringLiteralLike(node) || ts.isTemplateHead(node) || ts.isTemplateMiddle(node) || ts.isTemplateTail(node))
      into.push(node.text)
    ts.forEachChild(node, (c) => strings(c, into))
  }
  const look = (node: ts.Node) => {
    const whole =
      (ts.isJsxAttribute(node) && node.name.getText() === 'className') ||
      (ts.isCallExpression(node) && node.expression.getText() === 'cn') ||
      ts.isTemplateExpression(node) ||
      ts.isStringLiteralLike(node)
    if (!whole) return void ts.forEachChild(node, look)
    const said: string[] = []
    strings(node, said)
    out.push(said.join(' '))
  }
  look(file)
  return out
}

// A duration or a curve in a stylesheet or a script that is not one of the tokens.
const RAW_CSS =
  /(?<![\w-])(?:transition|animation)(?:-duration|-timing-function|-delay)?\s*:[^;{}]*?(?:\b\d*\.?\d+m?s\b|cubic-bezier|\bease-in\b|ease-in-out|\blinear\b|\bease(?![\w-]))[^;{}]*;/g
const RAW_SCRIPT = /cubic-bezier\(\s*[\d.]|\bflow\([^;]{0,200}?\bms: *\d+|animate\([^;]{0,200}?duration: *\d+/g

const found = (): string[] => {
  const out: string[] = []
  for (const [path, text] of Object.entries(SOURCES)) {
    const file = path.replace('/src/', '')
    for (const unit of units(path, text)) for (const f of faults(unit)) out.push(`${file}: ${f}`)
    if (file !== 'lib/motion.ts')
      for (const m of text.replace(/^\s*\/\/.*$/gm, '').matchAll(RAW_SCRIPT)) out.push(`${file}: ${m[0]}`)
  }
  for (const name of SHEETS) {
    // (What is in a `var()` is a value of its own; a fallback there is not seen.)
    const css = (readFileSync(`src/${name}.css`, 'utf8') as string)
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/var\((?:[^()]|\((?:[^()]|\([^()]*\))*\))*\)/g, 'V')
    for (const m of css.matchAll(RAW_CSS)) out.push(`${name}.css: ${m[0].replace(/\s+/g, ' ')}`)
  }
  return [...new Set(out)].sort()
}

// What stays as it is, and why.
const EXCEPTIONS: Record<string, string> = {
  'components/todos/TodoRow.tsx: delay-150': 'the words of a ticked to-do wait for the tick, then dim',
  'index.css: animation-duration: 0.01ms !important;': 'less motion: every animation is over at once',
  'index.css: animation-delay: 0ms !important;': 'less motion',
  'index.css: transition-duration: 0.01ms !important;': 'less motion',
  'index.css: transition-delay: 0ms !important;': 'less motion',
  'index.css: animation: pb-upload-spin 0.8s linear infinite;': 'a spinner turns at one speed all the time',
  'edges.css: transition: border-bottom-width max(V, 250ms) V;': 'with the keyboard, and no quicker than it moves',
  'edges.css: transition: flex-basis max(V, 250ms) V;': 'with the keyboard',
  'edges.css: transition: grid-template-rows max(V, 250ms) V, opacity V ease-out;': 'with the keyboard',
  'edges.css: transition: padding-bottom max(V, 250ms) V;': 'with the keyboard',
  'motion.css: transition-duration: 0ms;': 'pressing down takes no time',
  'motion.css: animation-duration: 0s;': 'nothing fades on a page that slides',
  'motion.css: animation: pb-going 1.2s ease-in-out infinite;': 'a line that runs for as long as the way out takes',
  'lib/keyboardMove.ts: cubic-bezier(0': 'the curve the system moves its keyboard with',
}

describe('the motion of the sources', () => {
  it('reads them', () => expect(Object.keys(SOURCES).length).toBeGreaterThan(400))

  it.each([
    ['transition-all duration-base', ['transition-all']],
    ['transition-colors duration-150', ['duration-150']],
    ['data-closed:ease-in-out', ['ease-in-out']],
    ['animate-bounce', ['animate-bounce']],
    ['transition-transform', ['a movement without its time and curve']],
    ['transition-[width] duration-base', ['a movement without its time and curve']],
    ['animate-in fade-in-0', ['an animation without its time']],
  ])('finds what is wrong in %s', (unit, said) => expect(faults(unit)).toEqual(said))

  it.each([
    'transition-colors',
    'transition-transform duration-base ease-move',
    'transition-transform duration-fast group-active/nav:scale-95',
    '[&_svg]:transition-[stroke] data-open:animate-in duration-base ease-enter',
  ])('leaves %s alone', (unit) => expect(faults(unit)).toEqual([]))

  it('has only the tokens', () => expect(found().filter((f) => !(f in EXCEPTIONS))).toEqual([]))

  it('lists no exception that is gone', () => {
    const has = new Set(found())
    expect(Object.keys(EXCEPTIONS).filter((e) => !has.has(e))).toEqual([])
  })
})
