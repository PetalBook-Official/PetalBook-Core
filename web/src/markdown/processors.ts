// Markdown text <-> mdast. The same rules must be used everywhere Markdown is
// rendered (editor, server, publishing): the CJK-friendly emphasis rules are
// not standard CommonMark.

import { unified, type Processor } from 'unified'
import type { Extension } from 'micromark-util-types'
import remarkParse from 'remark-parse'
import remarkStringify from 'remark-stringify'
import remarkGfm from 'remark-gfm'
import remarkCjkFriendly from 'remark-cjk-friendly'
import remarkCjkFriendlyStrike from 'remark-cjk-friendly-gfm-strikethrough'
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
  ;(data.micromarkExtensions ??= []).push(mathSyntax)
  ;(data.fromMarkdownExtensions ??= []).push(mathFromMarkdown)
  toMarkdownExtensions(this).push(mathToMarkdown)
}

// See tableBars.ts.
function remarkTableBars(this: Processor) {
  const data = this.data() as { micromarkExtensions?: Extension[]; fromMarkdownExtensions?: unknown[] }
  data.micromarkExtensions = wrapTables(data.micromarkExtensions ?? [])
  ;(data.fromMarkdownExtensions ??= []).push(codeInCells)
  toMarkdownExtensions(this).push(codeInCellsToMarkdown)
}

export const parser = unified()
  .use(remarkParse)
  .use(remarkGfm, { singleTilde: false })
  .use(remarkTableBars)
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
