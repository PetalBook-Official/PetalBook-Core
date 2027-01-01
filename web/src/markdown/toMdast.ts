// editor document (ProseMirror JSON) -> mdast.

import type { DocJSON, MdNode } from './types'
import { joinFirstFormula, joinFormulas, markDollars, mathSpanEnd, texOnOneLine } from './math'
import { writeAddresses } from './addresses'
import { ended, opensToTheEnd } from './openHtml'
import { alertOf, putAlert } from './alerts'
import { isDefinitions, writeDefinitions } from './kept'
import { blockParser } from './processors'

// An empty paragraph has no Markdown form of its own; a line holding only this
// HTML tag stands for it, and fromMdast.ts turns it back.
export const EMPTY_PARAGRAPH = '<br>'
const WRAPPING: Record<string, string> = { bold: 'strong', italic: 'emphasis', strike: 'delete' }

type Mark = NonNullable<DocJSON['marks']>[number]
interface Item {
  node: DocJSON
  marks: Mark[]
  // The text starts a line, where two dollar signs would open a block formula.
  lineStart?: boolean
  // What is written after the text, where a formula that opens in it could close.
  rest?: string
}

// A link with no text (kept.ts), the one chip that is not HTML. It cannot stand in another link, which would no longer
// be one: that link ends before it and goes on after it.
const isEmptyLinkChip = (node: DocJSON) => node.type === 'rawInline' && String(node.attrs!.value).startsWith('[')

const sameMark = (a: Mark, b: Mark) =>
  a.type === b.type && JSON.stringify(a.attrs ?? {}) === JSON.stringify(b.attrs ?? {})

function inlineToMdast(nodes: DocJSON[] = []): MdNode[] {
  // Flat runs with mark sets -> nested tree. At each step wrap the longest
  // run that shares one mark.
  const items: Item[] = nodes.map((n, i) => ({
    node: n,
    marks: (n.marks ?? []).filter(
      (m) => m.type !== 'code' && m.type !== 'escapedDollar' && !(m.type === 'link' && isEmptyLinkChip(n)),
    ),
    lineStart: i === 0 || nodes[i - 1].type === 'hardBreak',
    rest: n.text?.includes('$')
      ? nodes
          .slice(i + 1)
          .map((next, j) => linkEnd(nodes[i + j], next) + roughly(next))
          .join('') + linkEnd(nodes[nodes.length - 1])
      : '',
  }))
  return wholeBoldItalic(writeAddresses(nest(items)))
}

// Bold and italic over the same text, which starts and ends with a letter: `***` opens and closes it whatever stands
// next to it. The writer itself looks at each of the two alone, and would write a letter before or after them as a
// character reference (`&#x61;***b***`). With struck-out text within, it may write the letters inside as such, which
// `***` does not open or close, and has to choose the marks itself.
function wholeBoldItalic(nodes: MdNode[]): MdNode[] {
  return nodes.map((node) => {
    if (!node.children) return node
    const inner: MdNode[] = node.children.length === 1 ? (node.children[0].children ?? []) : []
    const [first, last] = [inner[0], inner[inner.length - 1]]
    const whole =
      node.type === 'emphasis' &&
      node.children[0].type === 'strong' &&
      first?.type === 'text' &&
      /^[\p{L}\p{N}]/u.test(first.value) &&
      last.type === 'text' &&
      /[\p{L}\p{N}]$/u.test(last.value) &&
      !inner.some((n) => n.type === 'delete')
    return whole ? { type: 'boldItalic', children: inner } : { ...node, children: wholeBoldItalic(node.children) }
  })
}

// What is written after a node where a link ends: its address could close a formula that opens in its text.
function linkEnd(node: DocJSON, next?: DocJSON): string {
  const link = node.marks?.find((m) => m.type === 'link')
  if (!link || next?.marks?.some((m) => sameMark(m, link))) return ''
  return `](${link.attrs!.href}${link.attrs!.title ? ` "${link.attrs!.title}"` : ''})`
}

// About what a node is written as, as far as dollar signs go.
function roughly(node: DocJSON): string {
  if (node.marks?.some((m) => m.type === 'escapedDollar')) return 'x'
  if (node.type === 'text') return node.marks?.some((m) => m.type === 'code') ? `\`${node.text}\`` : node.text!
  if (node.type === 'mathInline') {
    const fence = node.attrs!.display ? '$$' : '$'
    return fence + node.attrs!.value + fence
  }
  if (node.type === 'footnoteRef') return `[^${node.attrs!.id}]`
  if (node.type === 'rawInline') return node.attrs!.value
  return node.type === 'hardBreak' ? '\\\n' : 'x'
}

// Which of two marks over the same text stands outside. A link, so that it never gets split by emphasis; then italic,
// with bold in it: `***so***` is read that way round, and the writer has to take underscores for the other one, which
// open nothing next to a letter or a Chinese character wherever the rules of CommonMark alone hold.
const outermost = (mark: Mark) => ['link', 'italic', 'bold', 'strike'].indexOf(mark.type)

function nest(items: Item[]): MdNode[] {
  const out: MdNode[] = []
  let i = 0
  while (i < items.length) {
    const item = items[i]
    if (item.marks.length === 0) {
      out.push(...[leaf(item.node, item.lineStart, item.rest)].flat())
      i++
      continue
    }
    let best: { mark: Mark; end: number } | null = null
    for (const mark of item.marks) {
      let j = i
      while (j < items.length && items[j].marks.some((m) => sameMark(m, mark))) j++
      if (!best || j > best.end || (j === best.end && outermost(mark) < outermost(best.mark))) best = { mark, end: j }
    }
    const chosen = best!
    const inner = items
      .slice(i, chosen.end)
      .map((it) => ({ ...it, marks: it.marks.filter((m) => !sameMark(m, chosen.mark)) }))
    out.push(...wrap(chosen.mark, nest(inner)))
    i = chosen.end
  }
  return out
}

function wrap(mark: Mark, children: MdNode[]): MdNode[] {
  if (mark.type === 'link') {
    const { href: url, title = null } = mark.attrs!
    // A link that shows its address is written as `<address>`, where a dollar sign is only a character.
    const text = children.map((c) => (c.type === 'escapedDollar' ? '$' : c.type === 'text' ? c.value : '\n')).join('')
    const whole = children.length > 1 && !title && text === url && /^[a-z][a-z+.-]+:[^\0- <>\x7f]*$/i.test(url)
    return [{ type: 'link', url, title, children: whole ? [{ type: 'text', value: text }] : children }]
  }
  const type = WRAPPING[mark.type]
  if (!type) return children
  // Markdown cannot open or close emphasis next to whitespace. Whitespace at
  // the edge of a bold/italic run looks the same outside it, so move it out.
  const before: MdNode[] = []
  const after: MdNode[] = []
  // Nor next to a line break.
  while (children[0]?.type === 'break') before.push(children.shift()!)
  while (children[children.length - 1]?.type === 'break') after.unshift(children.pop()!)
  const first = children[0]
  if (first?.type === 'text') {
    const m = first.value.match(/^\s+/)
    if (m) {
      before.push({ type: 'text', value: m[0] })
      first.value = first.value.slice(m[0].length)
    }
  }
  const last = children[children.length - 1]
  if (last?.type === 'text') {
    const m = last.value.match(/\s+$/)
    if (m) {
      after.unshift({ type: 'text', value: m[0] })
      last.value = last.value.slice(0, -m[0].length)
    }
  }
  const kept = children.filter((c) => c.type !== 'text' || c.value !== '')
  return kept.length ? [...before, { type, children: kept }, ...after] : [...before, ...after]
}

// The text of a run, with the dollar signs that would read back as the start of math written as escaped ones, so
// that a price or a pair of dollar signs typed in the editor stays text. A dollar sign that already was escaped
// when the page was read (the escapedDollar mark) is written escaped again.
const PUNCTUATION = /[!-/:-@[-`{-~]/

// The first dollar sign of `value` that would start math as the text is written when the ones in `escaped` are
// escaped, or -1. It looks at the written form (a backslash before punctuation is doubled by the writer), because
// an escaped dollar sign inside a would-be formula changes where that formula ends.
function startsMath(value: string, escaped: Set<number>): number {
  let s = ''
  const at: number[] = [] // for each written character: the index of the live dollar sign it is, or -1
  for (let i = 0; i < value.length; i++) {
    const c = value[i]
    if (c === '$' && escaped.has(i)) {
      s += '\\$'
      at.push(-1, -1)
    } else if (c === '\\') {
      const double = i + 1 < value.length && PUNCTUATION.test(value[i + 1])
      s += double ? '\\\\' : '\\'
      at.push(-1)
      if (double) at.push(-1)
    } else {
      s += c
      at.push(c === '$' ? i : -1)
    }
  }
  for (let j = 0; j < s.length; j++) {
    if (at[j] < 0 || (j > 0 && at[j - 1] >= 0)) continue
    if (mathSpanEnd(s, j) >= 0) return at[j]
  }
  return -1
}

function textNodes(value: string, escapedAll: boolean, lineStart: boolean, rest = ''): MdNode[] {
  if (!value.includes('$')) return [{ type: 'text', value }]
  const escaped = new Set<number>()
  if (escapedAll) for (let i = 0; i < value.length; i++) if (value[i] === '$') escaped.add(i)
  // Two dollar signs at the start of a line open a block formula.
  for (let i = 0; i + 1 < value.length; i++) {
    if ((i === 0 ? lineStart : value[i - 1] === '\n') && value[i] === '$' && value[i + 1] === '$') {
      escaped.add(i)
      escaped.add(i + 1)
    }
  }
  for (;;) {
    const at = startsMath(value + rest, escaped)
    if (at < 0 || at >= value.length) break
    escaped.add(at)
    if (value[at + 1] === '$') escaped.add(at + 1)
  }
  const out: MdNode[] = []
  let from = 0
  for (let i = 0; i < value.length; i++) {
    if (!escaped.has(i)) continue
    if (i > from) out.push({ type: 'text', value: value.slice(from, i) })
    out.push({ type: 'escapedDollar' })
    from = i + 1
  }
  if (value.length > from) out.push({ type: 'text', value: value.slice(from) })
  return out
}

function leaf(node: DocJSON, lineStart = false, rest = ''): MdNode | MdNode[] {
  switch (node.type) {
    case 'text': {
      const marks = node.marks ?? []
      if (marks.some((m) => m.type === 'code')) return { type: 'inlineCode', value: node.text }
      return textNodes(
        node.text ?? '',
        marks.some((m) => m.type === 'escapedDollar'),
        lineStart,
        rest,
      )
    }
    case 'mathInline':
      return { type: 'inlineMath', value: node.attrs!.value, display: Boolean(node.attrs!.display) }
    case 'hardBreak':
      return { type: 'break' }
    case 'image':
      return { type: 'image', url: node.attrs!.src, alt: node.attrs!.alt ?? '', title: node.attrs!.title ?? null }
    case 'rawInline':
      return { type: isEmptyLinkChip(node) ? 'emptyLink' : 'html', value: node.attrs!.value }
    case 'footnoteRef':
      // No `label`: it would be written as it is, with the backslashes the id still holds.
      return { type: 'footnoteReference', identifier: node.attrs!.id }
    default:
      throw new Error(`no Markdown form for inline node "${node.type}"`)
  }
}

// A hard break at the very end of a block has no Markdown form and no visible
// effect; drop it.
function trimTrailingBreaks(children: MdNode[]): MdNode[] {
  while (children.length && children[children.length - 1].type === 'break') children.pop()
  return children
}

// A reference that starts a line, with a colon after it, would be read as the start of a note: the colon is escaped.
function keepReferences(children: MdNode[]): MdNode[] {
  return children.flatMap((node, i) => {
    const before = children[i - 2]
    const starts = children[i - 1]?.type === 'footnoteReference' && (!before || before.type === 'break')
    if (!starts || node.type !== 'text' || !node.value.startsWith(':')) return [node]
    return [{ type: 'escapedColon' }, { ...node, value: node.value.slice(1) }]
  })
}

// Whether HTML at the start of a line ends the text before it. The name of the tag, with what follows it, tells.
const ending = new Map<string, boolean>()
function endsText(html: string): boolean {
  const tag = /^<(?:[!?]|\/?[^\s/>]{0,20}\/?)/.exec(html)?.[0] ?? ''
  let ends = ending.get(tag)
  if (ends === undefined) {
    ends = (blockParser.parse(`a\n${/^.*/.exec(html)![0]}`) as MdNode).children!.length > 1
    ending.set(tag, ends)
  }
  return ends
}

// Marks HTML that is to be written as part of the text (`htmlInText` in processors.ts): what starts a further line and
// would there be a block of its own, and what has further lines that start with a space.
function keepInText(children: MdNode[]): MdNode[] {
  return children.map((node, i) => {
    if (node.children) return { ...node, children: keepInText(node.children) }
    const before = children[i - 1]
    const starts = before?.type === 'break' || (before?.type === 'text' && /[\r\n]$/.test(before.value))
    if (node.type !== 'html') return node
    const ends = starts && endsText(node.value)
    return ends || /[\r\n][ \t]/.test(node.value) ? { ...node, type: 'lineHtml', ends } : node
  })
}

// `nested`: the blocks stand in a list item, a quote or a note.
export function blocksToMdast(
  nodes: DocJSON[] = [],
  { inItem = false, inTask = false, nested = false } = {},
): MdNode[] {
  const out: MdNode[] = []
  for (const [index, node] of nodes.entries()) {
    switch (node.type) {
      case 'paragraph': {
        let children = keepReferences(trimTrailingBreaks(inlineToMdast(node.content)))
        // The box of a task is written before its first paragraph, which so does not start the line (see math.ts).
        if (!inTask || index > 0) {
          children = joinFirstFormula(children)
          // A tag that would open an HTML block here: an empty link, which leaves nothing in the page, keeps it in
          // the paragraph.
          if (children[0]?.type === 'html' && opensToTheEnd(children[0].value))
            children.unshift({ type: 'link', url: '', children: [] })
        } else if (children[0]?.type === 'inlineMath') children[0].afterBox = true
        if (children.length) out.push({ type: 'paragraph', children: markDollars(keepInText(children)) })
        // The editor requires a list item to start with a paragraph. When
        // that paragraph is empty and a non-paragraph follows, the item really
        // starts with that block ("- > quote"); alone, it is an empty item.
        // Before another paragraph it is a visible blank line and is kept.
        else if (!(inItem && index === 0 && nodes[1]?.type !== 'paragraph'))
          out.push({ type: 'html', value: EMPTY_PARAGRAPH })
        break
      }
      case 'heading': {
        // Only the first two levels have a form that holds more than one line.
        const content = trimTrailingBreaks(inlineToMdast(node.content))
        const { level } = node.attrs!
        const children = level > 2 ? joinFormulas(content) : joinFirstFormula(content, true)
        out.push({ type: 'heading', depth: level, children: markDollars(level > 2 ? children : keepInText(children)) })
        break
      }
      case 'bulletList':
      case 'orderedList':
      case 'taskList': {
        const items = (node.content ?? []).map((item) => {
          const children = blocksToMdast(item.content, { inItem: true, inTask: node.type === 'taskList', nested: true })
          return {
            type: 'listItem',
            checked: node.type === 'taskList' ? Boolean(item.attrs?.checked) : null,
            // Without an empty line, what follows a list would belong to its last item.
            // (A list whose first number is not 1 would belong to a definition before it.)
            spread: children.some((c, i) => i > 0 && (c.type !== 'list' || children[i - 1].type === 'definitions')),
            children,
          }
        })
        out.push({
          type: 'list',
          // A task list has a number where it was read from a numbered one.
          ordered: node.type === 'orderedList' || node.attrs?.start != null,
          start: node.type === 'orderedList' ? (node.attrs?.start ?? 1) : (node.attrs?.start ?? null),
          spread: items.some((it) => it.spread),
          children: items,
        })
        break
      }
      case 'blockquote':
        {
          const children = blocksToMdast(node.content, { nested: true })
          // A callout without a word in it is its first line alone.
          const none = children.length === 1 && children[0].type === 'html' && children[0].value === EMPTY_PARAGRAPH
          const callout = alertOf(node) && putAlert(node.attrs!.alert, none ? [] : children)
          out.push({ type: 'blockquote', children: callout || children })
        }
        break
      case 'codeBlock': {
        // The attribute holds the whole info string ("js title=a.js"); Markdown
        // splits it into the language and the rest.
        const [, lang = null, meta = null] = (node.attrs?.language ?? '').match(/^(\S+)(?:\s+(.*))?$/) ?? []
        out.push({ type: 'code', lang, meta: meta || null, value: (node.content ?? []).map((n) => n.text).join('') })
        break
      }
      case 'horizontalRule':
        out.push({ type: 'thematicBreak' })
        break
      case 'table':
        out.push({
          type: 'table',
          align: (node.content?.[0]?.content ?? []).map((cell) => cell.attrs?.align ?? null),
          children: (node.content ?? []).map((row) => ({
            type: 'tableRow',
            children: (row.content ?? []).map((cell) => ({ type: 'tableCell', children: cellToMdast(cell) })),
          })),
        })
        break
      case 'rawBlock':
        if (isDefinitions(node.attrs!.value))
          out.push({
            type: 'definitions',
            value: writeDefinitions(node.attrs!.value, { afterList: out[out.length - 1]?.type === 'list', nested }),
          })
        else out.push({ type: 'html', value: node.attrs!.value })
        break
      case 'mathBlock':
        out.push({ type: 'math', value: node.attrs!.value, meta: node.attrs!.meta || null })
        break
      case 'footnoteDef':
        out.push({
          type: 'footnoteDefinition',
          identifier: node.attrs!.id,
          children: blocksToMdast(node.content, { nested: true }),
        })
        break
      default:
        throw new Error(`no Markdown form for block node "${node.type}"`)
    }
  }
  // The last block may stay open: nothing follows it.
  return out.map((node, i) =>
    node.type === 'html' && i < out.length - 1 ? { ...node, value: ended(node.value) } : node,
  )
}

// A node of a cell as one line of a row can hold it, at any depth (inside a link or bold too).
function oneLine(node: MdNode): MdNode {
  if (node.type === 'break') return { type: 'html', value: '<br>' }
  // HTML is written as it is: a newline would end the row and a bare pipe the cell.
  if (node.type === 'html' || node.type === 'emptyLink') {
    const value = node.value.replace(/\r\n?|\n/g, ' ')
    return { ...node, value: value.replace(/\\[\\|]|\|/g, (m: string) => (m === '|' ? '\\|' : m)) }
  }
  if (node.type === 'inlineMath') return { ...node, value: texOnOneLine(node.value) }
  return node.children ? { ...node, children: node.children.map(oneLine) } : node
}

// A GFM table cell is one line of inline content. Paragraphs inside a cell are
// joined; line breaks become <br>, the only form a table row can carry.
function cellToMdast(cell: DocJSON): MdNode[] {
  const out: MdNode[] = []
  ;(cell.content ?? []).forEach((para, i) => {
    if (i > 0) out.push({ type: 'html', value: '<br>' })
    out.push(...trimTrailingBreaks(inlineToMdast(para.content)).map(oneLine))
  })
  return out
}
