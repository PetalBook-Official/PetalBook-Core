// @ts-expect-error: a test runs in Node, whose types the app does not load
import { readFileSync } from 'node:fs'
import ts from 'typescript'
import { describe, expect, it } from 'vitest'

// iOS zooms the page when a field with text under 16 px takes the focus. fields.css gives every field 16 px on a touch
// screen in one rule; what could go round that rule is found here, in the source: a size a field is given that the rule
// does not reach.

const only = <T>(all: Record<string, T>) => Object.entries(all).filter(([path]) => !/\.test\.tsx?$/.test(path))
const code = only(import.meta.glob<string>('/src/**/*.{ts,tsx}', { query: '?raw', import: 'default', eager: true }))
const read = (path: string): string => readFileSync(path, 'utf8')
const sheets = ['index', 'motion', 'edges', 'sheets', 'bars', 'titlebar'].map((n) => [n, read(`src/${n}.css`)] as const)

// What is typed or chosen in: the elements, and the components that draw them.
const FIELD = /^(input|textarea|select)$|(Input|Textarea|Select|Field)$/
const NOT_TYPED = /^["'](button|checkbox|color|file|hidden|image|radio|range|reset|submit)["']$/

// In px, as far as it is a size on its own; what depends on what is around it is taken for too small.
function px(size: string): number {
  const at = /^([\d.]+)(px|rem|pt)$/.exec(size.trim())
  return at ? parseFloat(at[1]!) * { px: 1, rem: 16, pt: 4 / 3 }[at[2] as 'px' | 'rem' | 'pt'] : 0
}
const reached = (size: string) => /^var\(--text-(xs|sm|base|lg|\d?xl)\)$/.test(size.trim()) || px(size) >= 16

const words = new Map<string, string>()
for (const [, text] of code)
  for (const [, name, value] of text.matchAll(/\bconst (\w+)(?:: string)? =\s*(['"`][^;]*?['"`])\n/g))
    words.set(name!, value!)

// What the constants say that a piece of code names.
function named(node: ts.Node): string {
  if (ts.isIdentifier(node)) return words.get(node.text) ?? ''
  let all = ''
  ts.forEachChild(node, (child) => void (all += ` ${named(child)}`))
  return all
}
// The classes and the style of each field in a file, with the constants they are put together from.
function fieldsIn(path: string, text: string): { at: string; looks: string }[] {
  const file = ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX)
  const found: { at: string; looks: string }[] = []
  const visit = (node: ts.Node) => {
    if ((ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) && FIELD.test(node.tagName.getText())) {
      const attrs = node.attributes.properties.filter(ts.isJsxAttribute)
      const own = (name: string) => attrs.find((a) => a.name.getText() === name)?.initializer
      if (!NOT_TYPED.test(own('type')?.getText() ?? '')) {
        const looks = [own('className'), own('style')].map((a) => (a ? `${a.getText()} ${named(a)}` : '')).join(' ')
        found.push({ at: `${path}:${file.getLineAndCharacterOfPosition(node.getStart()).line + 1}`, looks })
      }
    }
    ts.forEachChild(node, visit)
  }
  visit(file)
  return found
}
const goesRound = (looks: string) =>
  /\bfontSize\b|\[font(-size)?:|text-\(length:/.test(looks) ||
  (!looks.includes('pointer-coarse:text-base!') &&
    [...looks.matchAll(/text-\[(?:length:)?([\d.]+[a-z%]+)\]/g)].some(([, size]) => !reached(size!)))

const fields = code.filter(([path]) => path.endsWith('.tsx')).flatMap(([path, text]) => fieldsIn(path, text))

// The sizes a style sheet gives to a field, by its element or by a class that a field has.
function sizesIn(css: string): { rule: string; size: string }[] {
  const classes = new Set(fields.flatMap(({ looks }) => looks.match(/\bpb-[\w-]+/g) ?? []))
  const plain = css.replace(/\/\*[\s\S]*?\*\//g, '')
  return [...plain.matchAll(/([^{};]+)\{([^{}]*)\}/g)].flatMap(([, rule, body]) => {
    const size = /(?:^|[;\s])font-size:\s*([^;]+)/.exec(body!)?.[1]
    if (!size || rule!.includes('::')) return []
    const field = rule!.split(',').some((one) => {
      const end = one
        .trim()
        .split(/[\s>+~]+/)
        .at(-1)!
      return (
        /^(input|textarea|select)\b/.test(end) || (end.match(/\.[\w-]+/g) ?? []).some((c) => classes.has(c.slice(1)))
      )
    })
    return field ? [{ rule: rule!.trim(), size: size.trim() }] : []
  })
}

describe('text of 16 px in every field of a touch screen', () => {
  const css = read('src/fields.css').replace(/\/\*[\s\S]*?\*\//g, '')

  it('is one rule for all of them', () => {
    expect(read('src/index.css')).toContain('@import "./fields.css";')
    expect(css).toMatch(/@layer base \{\s*@media \(pointer: coarse\) \{/)
    const [, all, says] = /(input:not\([^{]*)\{([^}]*)\}/.exec(css)!
    for (const one of ['textarea', 'select', '.cm-editor']) expect(all).toContain(one)
    // (A date is chosen in a wheel, but the field takes the focus as any other.)
    for (const one of ['date', 'search', 'text', 'number', 'password']) expect(all).not.toContain(`"${one}"`)
    for (const one of ['--text-xs: 16px', '--text-sm: 16px', 'font-size: max(16px, 1em)']) expect(says).toContain(one)
    expect(css).toMatch(/\[contenteditable\]:not\(\[contenteditable="false"\]\) \{\s*font-size: max\(16px, 1em\)/)
  })

  it('is not gone round by a size of a field’s own', () => {
    expect(fields.length).toBeGreaterThan(150)
    expect(fields.filter(({ looks }) => goesRound(looks)).map(({ at, looks }) => `${at} ${looks}`)).toEqual([])
  })

  it('is not gone round by a style sheet', () => {
    const sizes = sheets.flatMap(([name, text]) => sizesIn(text).map((s) => ({ name, ...s })))
    // The title, the subtitle and the source of a formula, at least: that they are found is what the rest is worth.
    expect(sizes.map((s) => s.rule).join('\n')).toMatch(/\.pb-title[\s\S]*\.pb-subtitle[\s\S]*\.pb-math-input/)
    expect(sizes.filter((s) => !reached(s.size))).toEqual([])
  })

  it('is not gone round by an editor of source text', () => {
    const editors = code.filter(([, text]) => /new EditorView\(/.test(text))
    expect(editors.length).toBeGreaterThan(0)
    for (const [path, text] of editors)
      for (const [, size] of text.matchAll(/fontSize: '([^']+)'/g))
        expect(reached(size!), `${path}: ${size}`).toBe(true)
  })

  it('leaves the zoom to the person', () => {
    expect(read('index.html')).not.toMatch(/maximum-scale|user-scalable/)
  })

  it('would find a new field that is too small', () => {
    const looks = (jsx: string) => fieldsIn('/src/new.tsx', `const a = ${jsx}`).map((f) => goesRound(f.looks))
    expect(looks('<input className="text-[13px]" />')).toEqual([true])
    expect(looks('<Textarea style={{ fontSize: 12 }} />')).toEqual([true])
    expect(looks('<select className="md:text-[0.9em]" />')).toEqual([true])
    expect(looks('<input className="text-sm md:text-xs" />')).toEqual([false])
    expect(looks('<input className="text-[1.25rem]" />')).toEqual([false])
    expect(looks('<input type="checkbox" className="text-[10px]" />')).toEqual([])
    expect(sizesIn('.a input { font-size: 0.8rem; }').map((s) => reached(s.size))).toEqual([false])
    expect(sizesIn('.a .pb-title { font-size: 14px; }').map((s) => reached(s.size))).toEqual([false])
  })
})
