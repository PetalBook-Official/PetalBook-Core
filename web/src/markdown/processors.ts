// Markdown text <-> mdast. The same rules must be used everywhere Markdown is
// rendered (editor, server, publishing): the CJK-friendly emphasis rules are
// not standard CommonMark.

import { unified, type Processor } from 'unified'
import type { Code, Construct, Effects, Extension, State, TokenizeContext } from 'micromark-util-types'
import remarkParse from 'remark-parse'
import remarkStringify from 'remark-stringify'
import remarkGfm from 'remark-gfm'
import remarkCjkFriendly from 'remark-cjk-friendly'
import remarkCjkFriendlyStrike from 'remark-cjk-friendly-gfm-strikethrough'
import { defaultHandlers } from 'mdast-util-to-markdown'
import { gfmFootnoteToMarkdown } from 'mdast-util-gfm-footnote'
import { gfmTableToMarkdown } from 'mdast-util-gfm-table'
import { gfmTaskListItemToMarkdown } from 'mdast-util-gfm-task-list-item'
import { mathSyntax, mathFromMarkdown, mathToMarkdown } from './math'
import { codeInCells, codeInCellsToMarkdown, wrapTables } from './tableBars'

// The unified plugin API hands plugins a Processor as `this`; the data bag it
// exposes is typed per extension, so the extension lists are reached untyped.
type ToMarkdownData = { toMarkdownExtensions?: unknown[] }
const toMarkdownExtensions = (processor: Processor) =>
  ((processor.data() as ToMarkdownData).toMarkdownExtensions ??= [])

// Math notation (see math.ts): read as nodes of their own, so that their text
// never goes through Markdown escaping, and written back as it was.
function remarkMath(this: Processor) {
  const data = this.data() as { micromarkExtensions?: unknown[]; fromMarkdownExtensions?: unknown[] }
  const extensions = (data.micromarkExtensions ??= [])
  const at = extensions.push(mathSyntax('')) - 1
  const parse = this.parser as any
  if (parse)
    this.parser = (text: string, file: unknown) => {
      extensions[at] = mathSyntax(text)
      return parse(text, file)
    }
  ;(data.fromMarkdownExtensions ??= []).push(mathFromMarkdown)
  toMarkdownExtensions(this).push(mathToMarkdown)
}

const isBlank = (code: Code) => code === 32 || code === -1 || code === -2
const blankLine: Construct = {
  partial: true,
  tokenize(effects, ok, nok) {
    const rest: State = (code) => {
      if (!isBlank(code)) {
        effects.exit('linePrefix')
        return code === null || code < -2 ? ok(code) : nok(code)
      }
      effects.consume(code)
      return rest
    }
    return (code) => {
      if (!isBlank(code)) return code === null || code < -2 ? ok(code) : nok(code)
      effects.enter('linePrefix')
      return rest(code)
    }
  },
}

// A line of blanks in a note loses the indent of the note, as every other line does. The footnote extension leaves it,
// so that in a code block the line would grow by four spaces with each save.
function footnoteLines(extension: Extension): Extension {
  const note = extension.document?.[91]
  if (!note) return extension
  const wrap = (construct: Construct): Construct => {
    const inner = construct.continuation!
    const tokenize = function (this: TokenizeContext, effects: Effects, ok: State, nok: State): State {
      const blank: State = (code) => {
        let size = 0
        const indent: State = (next) => {
          if (size < 4 && isBlank(next)) {
            size++
            effects.consume(next)
            return indent
          }
          effects.exit('gfmFootnoteDefinitionIndent' as any)
          return ok(next)
        }
        if (!isBlank(code)) return ok(code)
        effects.enter('gfmFootnoteDefinitionIndent' as any)
        return indent(code)
      }
      // A line without an indent of its own is not the note's: the extension takes that of a note round it for one.
      const indented = inner.tokenize.call(this, effects, ok, nok)
      return effects.check(blankLine, blank, (code) => (isBlank(code) ? indented(code) : nok(code)))
    }
    return { ...construct, continuation: { ...inner, tokenize } }
  }
  const wrapped = [note].flat().map((c) => (c.name === 'gfmFootnoteDefinition' ? wrap(c) : c))
  return { ...extension, document: { ...extension.document, 91: wrapped } }
}

// See tableBars.ts.
function remarkTableBars(this: Processor) {
  const data = this.data() as { micromarkExtensions?: Extension[]; fromMarkdownExtensions?: unknown[] }
  data.micromarkExtensions = wrapTables(data.micromarkExtensions ?? []).map(footnoteLines)
  ;(data.fromMarkdownExtensions ??= []).push(codeInCells)
  toMarkdownExtensions(this).push(codeInCellsToMarkdown)
}

// Keeps the source of a definition, for one that stays in the page (kept.ts). In a quote, a list item or a note its
// further lines start with what is the container's, which only the reader itself can tell from what is theirs.
function remarkDefinitionSource(this: Processor) {
  const data = this.data() as { fromMarkdownExtensions?: unknown[] }
  ;(data.fromMarkdownExtensions ??= []).push({
    enter: {
      definition(this: any, token: any) {
        // Once with the tabs as spaces, for the start of each line: how wide a tab is depends on its place.
        const spaced: string[] = this.sliceSerialize(token, true).split(/\r\n?|\n/)
        const lines: string[] = this.sliceSerialize(token).split(/\r\n?|\n/)
        const source = lines
          .map((line, i) => (i ? /^ */.exec(spaced[i])![0] + line.replace(/^[ \t]+/, '') : line))
          .join('\n')
        this.enter({ type: 'definition', identifier: '', label: null, title: null, url: '', source }, token)
      },
    },
  })
}

// An address with its backslashes taken out where Markdown reads it the same without: before an `&` that no
// character reference follows, and before parentheses that are in pairs. `written` is the address as the writer has
// it, and `url` what it stands for.
function plainAddress(written: string, url: string): string {
  // (Three deep is what every reader of Markdown has to follow.)
  let depth = 0
  let deepest = 0
  for (const c of url) {
    if (c === '(') deepest = Math.max(deepest, ++depth)
    else if (c === ')' && --depth < 0) break
  }
  const paired = depth === 0 && deepest <= 3
  return written.replace(/\\([\s\S])/g, (escape, c: string, at: number) => {
    if (c === '(' || c === ')') return paired ? c : escape
    const reference = /^(?:#\d{1,7}|#[xX][\da-fA-F]{1,6}|[A-Za-z][A-Za-z0-9]{0,31});/
    return c === '&' && !reference.test(written.slice(at + 2)) ? c : escape
  })
}

// The writer's own link and picture, with the address written plainly.
function plainly(handle: any) {
  const handler = (node: any, parent: any, state: any, info: any) => {
    const safe = state.safe
    state.safe = (input: string, config: any) => {
      const written = safe.call(state, input, config)
      const address = input === node.url && (config.after === ')' || config.after === ' ' || config.after === '>')
      return address && /[(<]$/.test(config.before) ? plainAddress(written, input) : written
    }
    try {
      return handle(node, parent, state, info)
    } finally {
      state.safe = safe
    }
  }
  handler.peek = handle.peek
  return handler
}

function remarkPlainAddresses(this: Processor) {
  toMarkdownExtensions(this).push({
    handlers: { link: plainly(defaultHandlers.link), image: plainly(defaultHandlers.image) },
  })
}

// The highest number an item of a list can have: one digit more and it is text.
export const LAST_NUMBER = 999999999

export const parser = unified()
  .use(remarkParse)
  .use(remarkGfm, { singleTilde: false })
  .use(remarkTableBars)
  .use(remarkDefinitionSource)
  .use(remarkCjkFriendly)
  .use(remarkCjkFriendlyStrike, { singleTilde: false })
  .use(remarkMath)

// Reads which blocks a text is, and nothing inside them: for the first line of pasted text, which the constructs
// within a line can make very slow to read.
export const blockParser = unified()
  .use(remarkParse)
  .use(function blocksOnly(this: Processor) {
    const data = this.data() as { micromarkExtensions?: unknown[] }
    const inline = ['attention', 'autolink', 'characterEscape', 'characterReference', 'codeText', 'htmlText']
    ;(data.micromarkExtensions ??= []).push({
      disable: { null: [...inline, 'labelStartImage', 'labelStartLink', 'labelEnd'] },
    })
  })

export const printer = unified()
  .use(remarkGfm, { singleTilde: false, tablePipeAlign: false })
  .use(remarkTableBars)
  .use(remarkCjkFriendly)
  .use(remarkCjkFriendlyStrike, { singleTilde: false })
  .use(remarkMath)
  // The CJK plugins replace handlers that the task-list serializer builds on,
  // which silently drops "[ ]" / "[x]". Registering it again afterwards
  // restores the checkboxes.
  .use(function taskListLast(this: Processor) {
    toMarkdownExtensions(this).push(gfmTaskListItemToMarkdown())
  })
  .use(function lastNumbers(this: Processor) {
    const listItem = (node: any, parent: any, state: any, info: any) => {
      const first = parent?.start ?? 1
      const over =
        parent?.ordered &&
        first + parent.children.length > LAST_NUMBER &&
        first + parent.children.indexOf(node) > LAST_NUMBER
      const numbered = over ? { ...parent, start: LAST_NUMBER, children: [node] } : parent
      return defaultHandlers.listItem(node, numbered, state, info)
    }
    toMarkdownExtensions(this).push({ handlers: { listItem } })
  })
  // What kept.ts names, written as it is. The writer has to know that such a chip starts with a bracket: an
  // exclamation mark before it is escaped.
  .use(function keptAsWritten(this: Processor) {
    const emptyLink = (node: any) => node.value
    emptyLink.peek = () => '['
    const definitions = (node: any) => node.value
    toMarkdownExtensions(this).push({ handlers: { emptyLink, definitions } })
  })
  // See `wholeBoldItalic` in toMdast.ts.
  .use(function boldItalicWhole(this: Processor) {
    const boldItalic = (node: any, _parent: any, state: any, info: any) => {
      const exit = state.enter('strong')
      const tracker = state.createTracker(info)
      tracker.move('***')
      const text = state.containerPhrasing(node, { ...tracker.current(), before: '*', after: '*' })
      exit()
      return `***${text}***`
    }
    boldItalic.peek = () => '*'
    toMarkdownExtensions(this).push({ handlers: { boldItalic } })
  })
  // Text runs on into a list that starts with an empty item or with a number other than 1, unless an empty line parts
  // them. The writer knows this of the list itself, and not of one that starts its first item (`- 3. x`).
  .use(function listsAfterText(this: Processor) {
    const join = (left: any, right: any) => {
      if (left.type !== 'paragraph') return
      for (let node = right; node; node = node.children?.[0]) {
        if (node.type === 'listItem' && !node.children.length) return 1
        if (node.type === 'list' && node.ordered && (node.start ?? 1) !== 1) return 1
        if (!['list', 'listItem', 'blockquote'].includes(node.type)) return
      }
    }
    toMarkdownExtensions(this).push({ join: [join] })
  })
  // HTML in a text (see `keepInText` in toMdast.ts). Where it starts a further line, four spaces keep the line in the
  // text. The reader takes up to three from each further line of the HTML itself, so one that has some left had them.
  .use(function htmlInText(this: Processor) {
    const lineHtml = (node: any, _parent: any, _state: any, info: any) =>
      (node.ends && /[\r\n]/.test(info.before) ? '    ' : '') + node.value.replace(/([\r\n])(?=[ \t])/g, '$1   ')
    lineHtml.peek = () => '<'
    toMarkdownExtensions(this).push({ handlers: { lineHtml } })
  })
  // Unpadded tables keep diffs to the edited row, but the serializer then
  // writes one-dash delimiter cells. Widen them to the conventional three.
  .use(function tableDelimiters(this: Processor) {
    const base = gfmTableToMarkdown({ tablePipeAlign: false }).handlers!.table!
    toMarkdownExtensions(this).push({
      handlers: {
        table(node: any, parent: any, state: any, info: any) {
          const lines = base(node, parent, state, info).split('\n')
          if (lines.length > 1) lines[1] = lines[1].replace(/(:?)-+(:?)/g, '$1---$2')
          return lines.join('\n')
        },
      },
    })
  })
  // A label is the source it was read from: escaping it again would make another label of it, and the note would
  // lose its reference (`[^r&d]`) or grow with each save.
  .use(function footnoteLabels(this: Processor) {
    const base = gfmFootnoteToMarkdown().handlers!.footnoteDefinition!
    const footnoteReference = (node: any, _parent: any, state: any) => {
      const label: string = node.identifier
      return `[^${state.stack.includes('tableCell') ? label.replace(/\\[\\|]|\|/g, (m) => (m === '|' ? '\\|' : m)) : label}]`
    }
    footnoteReference.peek = () => '['
    toMarkdownExtensions(this).push({
      handlers: {
        footnoteReference,
        // See `keepReferences` in toMdast.ts.
        escapedColon: () => '\\:',
        footnoteDefinition: (node: any, parent: any, state: any, info: any) =>
          `[^${node.identifier}]` +
          base({ ...node, identifier: 'x', label: 'x' }, parent, state, info).slice('[^x]'.length),
      },
    })
  })
  .use(remarkPlainAddresses)
  // See addresses.ts.
  .use(function bareAddresses(this: Processor) {
    const bareAddress = (node: any) => node.value
    bareAddress.peek = (node: any) => node.value.charAt(0)
    toMarkdownExtensions(this).push({ handlers: { bareAddress } })
  })
  .use(remarkStringify, {
    bullet: '-',
    emphasis: '*',
    strong: '*',
    rule: '-',
    fences: true,
    listItemIndent: 'one',
    incrementListMarker: true,
  })
