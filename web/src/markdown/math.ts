// Math notation in Markdown: `$...$` inline, `$$...$$` inline or, as a block,
// a `$$` line, the formula's lines, and a closing `$$` line.
//
// The formula's text is kept exactly as written. The parser reads it without
// any Markdown escaping (a backslash before punctuation is TeX, not an
// escape), and the writer puts it back as it is. Two rules from the common
// math extensions keep prices text:
//   - a single `$` opens a formula only when what follows is not a space, and
//     closes it only when what comes before is not a space and no digit
//     follows: `$5 and $6` is text, `$a^2$` is a formula;
//   - `\$` is a dollar sign, and is kept as `\$` (the escapedDollar node), so
//     "\$5 and \$6" and "$5 and $6" both come back as they were written.
// A `$$` formula may hold anything but `$$`.
// Two dollar signs with a text after them open a block only when a line of
// dollar signs closes it in the same paragraph, and three or more only when such
// a line follows at all; else they would take in the rest of the page.

import { math } from 'micromark-extension-math'
import type { Code, Construct, Extension, State, TokenizeContext, Effects } from 'micromark-util-types'
import type { MdNode } from './types'
import { escapeBars, unescapeBars } from './tableBars'

const DOLLAR = 36
const BACKSLASH = 92
const SPACE = 32

const isEol = (code: Code): boolean => code !== null && code < -2
const isBlank = (code: Code): boolean => code === SPACE || code === -2 || code === -1 || isEol(code)
const isDigit = (code: Code): boolean => code !== null && code >= 48 && code <= 57

// Where a math span that starts at `s[from]` ends (the index after its closing
// dollar signs), or -1 when `s[from]` does not start one. The same rules as the
// tokenizer below, on a plain string: the writer uses it to know which dollar
// signs of a text would read back as math, so it can escape them. With
// `escapes` off, a backslash is only a character: that is how it stands in the
// text of a document, where the writer doubles it before a dollar sign.
export function mathSpanEnd(s: string, from: number, escapes = true): number {
  if (s[from] !== '$') return -1
  let open = 0
  while (s[from + open] === '$') open++
  if (open > 2) return -1
  const start = from + open
  if (start >= s.length) return -1
  const blank = (c: string) => /\s/.test(c)
  if (open === 1 && blank(s[start])) return -1
  for (let i = start; i < s.length; i++) {
    const c = s[i]
    if (c === '\\') {
      if (escapes && (s[i + 1] === '$' || s[i + 1] === '\\')) i++
      continue
    }
    if (c !== '$') continue
    let run = 0
    while (s[i + run] === '$') run++
    if (open === 2) {
      if (run === 2) return i + 2
      i += run - 1
      continue
    }
    if (run === 1 && !blank(s[i - 1]) && !/[0-9]/.test(s[i + 1] ?? '')) return i + 1
    return -1
  }
  return -1
}

function tokenizeMathText(this: TokenizeContext, effects: Effects, ok: State, nok: State): State {
  let sizeOpen = 0
  let size = 0
  let previous: Code = null
  let sequence: { type: string } | undefined

  const start: State = (code) => {
    effects.enter('mathText' as any)
    effects.enter('mathTextSequence' as any)
    return open(code)
  }
  const open: State = (code) => {
    if (code === DOLLAR) {
      effects.consume(code)
      sizeOpen++
      return open
    }
    if (sizeOpen > 2) return nok(code)
    effects.exit('mathTextSequence' as any)
    if (code === null) return nok(code)
    if (sizeOpen === 1 && isBlank(code)) return nok(code)
    return between(code)
  }
  const between: State = (code) => {
    if (code === null) return nok(code)
    if (isEol(code)) {
      effects.enter('lineEnding')
      effects.consume(code)
      effects.exit('lineEnding')
      previous = code
      return between
    }
    if (code === DOLLAR) {
      sequence = effects.enter('mathTextSequence' as any)
      size = 0
      return close(code)
    }
    effects.enter('mathTextData' as any)
    return data(code)
  }
  const data: State = (code) => {
    if (code === null || code === DOLLAR || isEol(code)) {
      effects.exit('mathTextData' as any)
      return between(code)
    }
    effects.consume(code)
    previous = code
    return code === BACKSLASH ? escaped : data
  }
  // After a backslash: a dollar sign or another backslash does not count as
  // a delimiter or an escape of what follows.
  const escaped: State = (code) => {
    if (code === DOLLAR || code === BACKSLASH) {
      effects.consume(code)
      previous = code
      return data
    }
    return data(code)
  }
  const close: State = (code) => {
    if (code === DOLLAR) {
      effects.consume(code)
      size++
      return close
    }
    if (sizeOpen === 2) {
      if (size === 2) {
        effects.exit('mathTextSequence' as any)
        effects.exit('mathText' as any)
        return ok(code)
      }
      // One dollar sign (or more than two) inside a `$$` formula is part of it.
      ;(sequence as { type: string }).type = 'mathTextData'
      previous = DOLLAR
      return data(code)
    }
    if (size === 1 && !isBlank(previous) && !isDigit(code)) {
      effects.exit('mathTextSequence' as any)
      effects.exit('mathText' as any)
      return ok(code)
    }
    return nok(code)
  }
  return start
}

function tokenizeEscapedDollar(this: TokenizeContext, effects: Effects, ok: State, nok: State): State {
  return (code) => {
    effects.enter('escapedDollar' as any)
    effects.consume(code)
    return (next) => {
      if (next !== DOLLAR) return nok(next)
      effects.consume(next)
      effects.exit('escapedDollar' as any)
      return ok
    }
  }
}

const mathText: Construct = {
  name: 'mathText',
  tokenize: tokenizeMathText,
  // Not in the middle of a run of dollar signs, unless the one before is escaped.
  previous(this: TokenizeContext, code: Code) {
    if (code !== DOLLAR) return true
    const tail: string | undefined = this.events[this.events.length - 1]?.[1].type
    return tail === 'characterEscape' || tail === 'escapedDollar'
  },
}
const escapedDollar: Construct = { name: 'escapedDollar', tokenize: tokenizeEscapedDollar }

// A line that holds nothing but dollar signs, in whatever quotes.
const FENCE = /^[ \t>]*(\${2,})[ \t]*$/

// What stands before the dollar signs of a line: how many quotes, and how far in after the last of them.
const place = (before: string) => ({
  quotes: before.split('>').length - 1,
  indent: before.length - before.lastIndexOf('>') - 1,
})

// Whether the dollar signs at `lines[at][from]`, which start a line of a block, open a block formula. `prefix` is how
// far they are indented in the list item, quote or note they stand in. The reader gives a construct one line at a
// time and cannot take back what it took for a formula, so this looks ahead in the source. `lastFence` is the last
// line of three dollar signs or more.
function opensBlock(lines: string[], at: number, from: number, prefix: number, lastFence: () => number): boolean {
  const [, fence, text] = /^(\$*)(.*)$/.exec(lines[at].slice(from))!
  if (fence.length > 2) return lastFence() > at
  if (!text.trim()) return true
  // The first line of a note begins after its label, the others after four spaces.
  const start = place(lines[at].slice(0, from - prefix).replace(/\[\^[^\]]*\]:[ \t]*/, '    '))
  for (let i = at + 1; i < lines.length && !/^[ \t>]*$/.test(lines[i]); i++) {
    if (!lines[i].includes('$$')) continue
    if (!FENCE.test(lines[i])) return false
    const end = place(lines[i].slice(0, lines[i].indexOf('$')))
    // The space after the mark of a quote may be left out.
    const inside = end.indent - start.indent + (start.quotes ? 1 : 0)
    return end.quotes === start.quotes && inside >= 0 && end.indent - start.indent < 4
  }
  return false
}

// The block form is the library's fenced one: `$$` on a line of its own.
const mathFlow = math().flow![DOLLAR] as Construct

// The syntax for reading `source`.
export function mathSyntax(source: string): Extension {
  let lines: string[] | undefined
  let last: number | undefined
  const split = () => (lines ??= source.split(/\r\n|\r|\n/))
  const lastFence = () => (last ??= split().findLastIndex((line) => FENCE.exec(line)?.[1].startsWith('$$$')))
  const flow: Construct = {
    ...mathFlow,
    tokenize(this: TokenizeContext, effects: Effects, ok: State, nok: State) {
      const start = mathFlow.tokenize.call(this, effects, ok, nok)
      return (code) => {
        const { line, column } = this.now()
        const tail = this.events[this.events.length - 1]?.[1]
        const prefix = tail?.type === 'linePrefix' ? tail.end.column - tail.start.column : 0
        return opensBlock(split(), line - 1, column - 1, prefix, lastFence) ? start(code) : nok(code)
      }
    },
  }
  return { flow: { [DOLLAR]: flow }, text: { [DOLLAR]: mathText, [BACKSLASH]: escapedDollar } }
}

// ---- mdast -----------------------------------------------------------------
//
// math (block): { value, meta }, inlineMath: { value, display }, escapedDollar.

export const mathFromMarkdown = {
  enter: {
    mathFlow(this: any, token: any) {
      this.enter({ type: 'math', meta: null, value: '' }, token)
    },
    mathFlowFenceMeta(this: any) {
      this.buffer()
    },
    mathText(this: any, token: any) {
      this.enter({ type: 'inlineMath', value: '', display: false }, token)
    },
    escapedDollar(this: any, token: any) {
      this.enter({ type: 'escapedDollar' }, token)
    },
  },
  exit: {
    mathFlowFenceMeta(this: any) {
      const data = this.resume()
      this.stack[this.stack.length - 1].meta = data
    },
    mathFlowFence(this: any) {
      // The closing fence has nothing to start.
      if (this.data.mathFlowInside) return
      this.buffer()
      this.data.mathFlowInside = true
    },
    mathFlow(this: any, token: any) {
      const data = this.resume().replace(/^(\r?\n|\r)|(\r?\n|\r)$/g, '')
      const node = this.stack[this.stack.length - 1]
      this.exit(token)
      node.value = data
      this.data.mathFlowInside = undefined
    },
    mathFlowValue(this: any, token: any) {
      this.config.enter.data.call(this, token)
      this.config.exit.data.call(this, token)
    },
    mathText(this: any, token: any) {
      const raw: string = this.sliceSerialize(token)
      const display = raw.startsWith('$$')
      const size = display ? 2 : 1
      const node = this.stack[this.stack.length - 1]
      let value = raw.slice(size, raw.length - size)
      // A pipe inside a table cell is written `\|`; the cell holds the pipe.
      if (this.stack.some((n: MdNode) => n.type === 'tableCell')) value = unescapeBars(value)
      node.value = value
      node.display = display
      this.exit(token)
    },
    escapedDollar(this: any, token: any) {
      this.exit(token)
    },
  },
}

const longestRun = (s: string, ch: string) => {
  let longest = 0
  for (const m of s.matchAll(new RegExp(`\\${ch}+`, 'g'))) longest = Math.max(longest, m[0].length)
  return longest
}

// Whether `$value$` (or `$$value$$`) reads back as the same formula.
// `digitNext`: a digit follows in the text, which stops a single-dollar formula from closing.
const reads = (value: string, display: boolean, digitNext = false) => {
  const text = display ? `$$${value}$$` : `$${value}$`
  return mathSpanEnd(digitNext ? text + '5' : text, 0) === text.length && !/\r?\n[ \t]*\r?\n/.test(value)
}

// Marks each formula of a paragraph or heading that a dollar sign follows on the line where it ends, in whatever bold
// or link either of them stands: two dollar signs at the start of a line open a block formula only when no other
// follows on that line. One pass, from the end.
export function markDollars(children: MdNode[]): MdNode[] {
  let dollar = false
  const visit = (node: MdNode) => {
    if (node.type === 'inlineMath') node.dollarAfter = dollar
    if (node.type === 'inlineMath' || node.type === 'escapedDollar') {
      dollar = true
      return
    }
    if (node.type === 'break') dollar = false
    // An address and a title are written after what the link holds.
    for (const text of [node.title, node.url, node.alt, node.value]) {
      const first: string = /^[^\r\n]*/.exec(text ?? '')![0]
      if (first.includes('$')) dollar = true
      else if (text && first.length < text.length) dollar = false
    }
    for (let i = (node.children?.length ?? 0) - 1; i >= 0; i--) visit(node.children![i])
  }
  visit({ type: 'paragraph', children })
  return children
}

// Where the last line of a formula starts.
const lastLine = (value: string) => Math.max(value.lastIndexOf('\n'), value.lastIndexOf('\r')) + 1

// How far the last line of a formula with line breaks is indented, in columns. A tab goes to the next multiple of
// four, counted from the edge of the page and not from the list item or quote (`shift` columns wide) it stands in.
function lastIndent(value: string, shift: number): number {
  let column = shift
  for (const c of value.slice(lastLine(value))) {
    if (c === '\t') column += 4 - (column % 4)
    else if (c === ' ') column++
    else return Infinity
  }
  return column - shift
}

// Whether `$$value$$` at the start of a line would open a block formula: when its first line is empty, or when the next
// one with two dollar signs holds nothing else.
function takesMore(value: string): boolean {
  const [first, ...rest] = `${value}$$`.split(/\r\n|\r|\n/)
  if (!rest.length || first.includes('$')) return false
  return !first.trim() || FENCE.test(rest.find((line) => line.includes('$$'))!)
}

// A line that would end the paragraph it stands in: a list, a quote, a heading, a rule, a table, code or HTML.
const ENDS_PARAGRAPH =
  /[\r\n] {0,3}(?:(?:[-+*]|\d{1,9}[.)])(?:[ \t]|$)|[>`~<]|#{1,6}(?:[ \t]|$)|=+[ \t]*$|[-*_|:][-*_|: \t]*$|\[\^)/m

// A `$$` formula with line breaks, so written that neither its first nor its last line opens a block formula, which
// would take all that follows into it.
function severalLines(node: MdNode, parent: MdNode, info: any): string {
  let value: string = node.value
  // The end: four spaces keep the line part of the paragraph, and in TeX they are one space, as the line break is.
  if (!node.dollarAfter && lastIndent(value, info.lineShift) < 4) value = `${value.slice(0, lastLine(value))}    `
  const out = `$$${value}$$`
  const lineStart = !node.afterBox && (info.before === '' || /[\r\n]$/.test(info.before))
  if (!lineStart || !takesMore(value)) return out
  // The start: four spaces again after a line of the paragraph. As its first line that would be code, so there an
  // empty link, which leaves nothing in the page, stands before a formula that `joinFirstFormula` left as it is.
  const previous = parent?.children?.[parent.children.indexOf(node) - 1]
  const continues = previous?.type === 'break' || (previous?.type === 'text' && /[\r\n]$/.test(previous.value))
  return (continues ? '    ' : '[]()') + out
}

// A formula with its line breaks, and the indent after each, made one space.
const joined = (value: string) => value.replace(/(?:\r\n?|\n)[ \t]*/g, ' ')

// A formula with line breaks that is the first thing in its paragraph is written on one line where it would open a block
// formula or one of its lines would end the paragraph, and always in a heading (`always`). A line break and the indent after it are one space in TeX. A formula
// with a TeX comment, which would take in the lines after it, stays as it is, and so does one that opens no block.
export function joinFirstFormula(children: MdNode[], always = false): MdNode[] {
  const [first, next, ...rest] = children
  if (first?.type !== 'inlineMath' || !/^[^$\r\n]*[\r\n]/.test(first.value)) return children
  if (!always && !takesMore(first.value) && !ENDS_PARAGRAPH.test(first.value)) return children
  const display = first.display || (next?.type === 'text' && /^[0-9]/.test(next.value))
  const lines: string = first.value.replace(/\r\n?/g, '\n')
  const comment = texOnOneLine(lines) !== lines.replace(/\n/g, ' ')
  if (!display || comment || !reads(lines, true)) return children
  return [{ ...first, value: joined(lines) }, ...(next ? [next] : []), ...rest]
}

// The formulas of a heading that is one line, at any depth, as in a table cell: without their TeX comments, which would
// take in what follows.
export function joinFormulas(children: MdNode[]): MdNode[] {
  return children.map((node) => {
    if (node.type === 'inlineMath')
      return { ...node, value: texOnOneLine(node.value.replace(/(\r\n?|\n)[ \t]*/g, '\n')) }
    return node.children ? { ...node, children: joinFormulas(node.children) } : node
  })
}

function inlineMath(node: MdNode, parent: MdNode, state: any, info: any): string {
  const value: string = node.value ?? ''
  const display = Boolean(node.display)
  const next = parent?.children?.[parent.children.indexOf(node) + 1]
  const digitNext = next?.type === 'text' && /^[0-9]/.test(next.value)
  // A formula the editor holds that Markdown could not read back as one (empty,
  // or with a bare dollar sign) is written as the text it is; one that a digit
  // follows is written with two dollar signs, which do not mind.
  const form = reads(value, display, digitNext) ? display : !display && reads(value, true) ? true : null
  if (form !== null) {
    const out = !form ? `$${value}$` : /[\r\n]/.test(value) ? severalLines(node, parent, info) : `$$${value}$$`
    // A cell is one line of a row, which a bare pipe would end.
    return state.stack.includes('tableCell') ? escapeBars(out) : out
  }
  return state.safe(`$${value}$`, info).replace(/\$/g, '\\$')
}
inlineMath.peek = () => '$'

function escapedDollarHandler(): string {
  return '\\$'
}
escapedDollarHandler.peek = () => '\\'

function mathBlock(node: MdNode, _parent: unknown, state: any, info: any): string {
  const raw: string = node.value ?? ''
  const tracker = state.createTracker(info)
  // Two dollar signs with a text after them open a block only up to an empty line.
  const least = node.meta && /^[ \t]*$/m.test(raw) ? 3 : 2
  const sequence = '$'.repeat(Math.max(longestRun(raw, '$') + 1, least))
  const exit = state.enter('mathFlow')
  let out = tracker.move(sequence)
  if (node.meta) {
    const subexit = state.enter('mathFlowMeta')
    out += tracker.move(state.safe(node.meta, { after: '\n', before: out, encode: ['$'], ...tracker.current() }))
    subexit()
  }
  out += tracker.move('\n')
  if (raw) out += tracker.move(raw + '\n')
  out += tracker.move(sequence)
  exit()
  return out
}

export const mathToMarkdown = {
  unsafe: [
    { character: '\r', inConstruct: 'mathFlowMeta' },
    { character: '\n', inConstruct: 'mathFlowMeta' },
    { character: '$', inConstruct: 'mathFlowMeta' },
    // Two dollar signs at the start of a line open a block formula.
    { atBreak: true, character: '$', after: '\\$' },
  ],
  handlers: { math: mathBlock, inlineMath, escapedDollar: escapedDollarHandler },
}

// Commands whose braced argument is an address: a `%` in it is only a character.
const ADDRESS = /\\(?:href|url|includegraphics)(?![A-Za-z])[ \t\n]*/y
const VERB = /\\verb(?:\*(?=[^\n])|(?![A-Za-z*\n]))/y

// The index after the group that opens at `s[from]`, or the length of `s` when it is not closed.
function groupEnd(s: string, from: number, open: string, close: string): number {
  let depth = 0
  for (let i = from; i < s.length; i++) {
    if (s[i] === '\\') i++
    else if (s[i] === open) depth++
    else if (s[i] === close && --depth === 0) return i + 1
  }
  return s.length
}

// For each place, where its character comes next on the same line.
function nextSame(s: string): number[] {
  const next = new Array<number>(s.length).fill(-1)
  const seen = new Map<string, number>()
  for (let i = s.length - 1; i >= 0; i--) {
    if (s[i] === '\n') seen.clear()
    next[i] = seen.get(s[i]) ?? -1
    seen.set(s[i], i)
  }
  return next
}

// A formula on one line, for a table cell. A TeX comment runs to the end of its line: it is left out, or it would
// take what followed it along. One pass, so that no formula takes longer than it is long.
export function texOnOneLine(value: string): string {
  const s = value.replace(/\r\n?/g, '\n')
  if (!s.includes('\n')) return s
  const next = s.includes('\\verb') ? nextSame(s) : []
  let out = ''
  let from = 0 // what is before it is in `out`
  for (let i = 0; i < s.length; i++) {
    if (s[i] === '%') {
      const end = s.indexOf('\n', i)
      if (end < 0) break
      out += `${s.slice(from, i)} `
      from = end + 1
      i = end
    } else if (s[i] === '\\') {
      VERB.lastIndex = ADDRESS.lastIndex = i
      if (VERB.test(s)) {
        const close = next[VERB.lastIndex]
        i = close > 0 ? close : VERB.lastIndex - 1
      } else if (ADDRESS.test(s)) {
        let at = ADDRESS.lastIndex
        if (s[at] === '[') at = groupEnd(s, at, '[', ']')
        while (/[ \t\n]/.test(s[at] ?? '')) at++
        i = (s[at] === '{' ? groupEnd(s, at, '{', '}') : at) - 1
      } else i++
    }
  }
  return (out + s.slice(from)).replace(/\n/g, ' ')
}
