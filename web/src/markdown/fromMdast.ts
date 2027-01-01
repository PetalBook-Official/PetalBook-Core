// mdast -> editor document (ProseMirror JSON).
//
// Constructs the editor has no form for are rewritten on load, once:
//   - reference-style links and images become inline ones, and the
//     definitions they pointed to are dropped (one that nothing refers to is
//     kept as it is written, see kept.ts);
//   - a task list and a plain one that were one list are two.

import type { DocJSON, MdNode } from './types'
import { EMPTY_PARAGRAPH } from './toMdast'
import { withoutLastLines } from './openHtml'
import { takeAlert } from './alerts'
import { definitionsSource, isBare, unusedDefinitions } from './kept'
import { LAST_NUMBER, printer } from './processors'

// What is read along with the tree: its text, and the definitions that stay in the page.
export interface Source {
  text: string
  unused: Set<MdNode>
}
export const sourceOf = (tree: MdNode, markdown: string): Source => ({
  // (The parser counts from after a byte order mark.)
  text: markdown.replace(/^\uFEFF/, ''),
  unused: unusedDefinitions(tree),
})

// Link definitions of the document being loaded, by normalized identifier.
type Definitions = Map<string, MdNode>
type Mark = NonNullable<DocJSON['marks']>[number]

export function collectDefinitions(node: MdNode, into: Definitions = new Map()): Definitions {
  if (node.type === 'definition' && !into.has(node.identifier)) into.set(node.identifier, node)
  for (const child of node.children ?? []) collectDefinitions(child, into)
  return into
}

function inlineFromMdast(
  nodes: MdNode[] = [],
  defs: Definitions,
  source: Source,
  marks: Mark[] = [],
  { inCell = false } = {},
): DocJSON[] {
  const out: DocJSON[] = []
  const push = (node: DocJSON) => out.push(marks.length ? { ...node, marks: [...(node.marks ?? []), ...marks] } : node)
  const nested = (children: MdNode[] | undefined, extra: Mark[]) =>
    out.push(...inlineFromMdast(children, defs, source, [...marks, ...extra], { inCell }))
  // A link with no text has nothing to carry its address: it is kept as it is written.
  const bare = (node: MdNode, url: string, title: string | null) => {
    const { start, end } = node.position!
    let value = source.text.slice(start.offset, end.offset)
    // Over more than one line, or by reference: written anew, as one line.
    if (node.type !== 'link' || /[\r\n]/.test(value)) {
      const link = { type: 'link', url, title, children: node.children }
      value = printer.stringify({ type: 'root', children: [{ type: 'paragraph', children: [link] }] } as any).trim()
    } else if (inCell) value = unescapeCell(value)
    push({ type: 'rawInline', attrs: { value } })
  }
  for (const node of nodes) {
    switch (node.type) {
      case 'text':
        if (node.value) push({ type: 'text', text: node.value })
        break
      case 'inlineCode':
        out.push({ type: 'text', text: node.value, marks: [{ type: 'code' }, ...marks] })
        break
      case 'break':
        push({ type: 'hardBreak' })
        break
      case 'strong':
        nested(node.children, [{ type: 'bold' }])
        break
      case 'emphasis':
        nested(node.children, [{ type: 'italic' }])
        break
      case 'delete':
        nested(node.children, [{ type: 'strike' }])
        break
      case 'link':
        if (isBare(node)) bare(node, node.url, node.title ?? null)
        else nested(node.children, [{ type: 'link', attrs: { href: node.url, title: node.title ?? null } }])
        break
      case 'image':
        // Keeps the marks it sits in, so an image inside a link stays linked.
        push({ type: 'image', attrs: { src: node.url, alt: node.alt || null, title: node.title ?? null } })
        break
      case 'linkReference': {
        const def = defs.get(node.identifier)
        if (def && isBare({ ...node, url: def.url, title: def.title })) bare(node, def.url, def.title ?? null)
        else if (def) nested(node.children, [{ type: 'link', attrs: { href: def.url, title: def.title ?? null } }])
        else {
          // No such definition: Markdown shows the brackets as written.
          push({ type: 'text', text: '[' })
          nested(node.children, [])
          push({
            type: 'text',
            text: node.referenceType === 'full' ? `][${node.label}]` : node.referenceType === 'collapsed' ? '][]' : ']',
          })
        }
        break
      }
      case 'imageReference': {
        const def = defs.get(node.identifier)
        if (def) push({ type: 'image', attrs: { src: def.url, alt: node.alt || null, title: def.title ?? null } })
        else
          push({
            type: 'text',
            text: `![${node.alt ?? ''}]${node.referenceType === 'full' ? `[${node.label}]` : node.referenceType === 'collapsed' ? '[]' : ''}`,
          })
        break
      }
      case 'inlineMath':
        push({ type: 'mathInline', attrs: { value: node.value, display: Boolean(node.display) } })
        break
      case 'escapedDollar':
        push({ type: 'text', text: '$', marks: [{ type: 'escapedDollar' }] })
        break
      case 'html':
        // With its marks: a link or bold round a line break or HTML is part of the page.
        if (inCell && /^<br\s*\/?>$/i.test(node.value)) push({ type: 'hardBreak' })
        else {
          // A pipe inside a table cell is written `\|`; the cell holds the pipe.
          const value = inCell ? unescapeCell(node.value) : node.value
          push({ type: 'rawInline', attrs: { value } })
        }
        break
      case 'footnoteReference':
        push({ type: 'footnoteRef', attrs: { id: node.identifier } })
        break
      default:
        throw new Error(`unhandled inline mdast node "${node.type}"`)
    }
  }
  return out
}

const unescapeCell = (value: string) => value.replace(/\\([\\|])/g, (m, c) => (c === '|' ? c : m))

const withContent = (node: DocJSON, content: DocJSON[]): DocJSON => (content.length ? { ...node, content } : node)

// `inside`: the blocks stand in a list item or a note, at any depth. `nested`: in any of those or in a quote.
export function blocksFromMdast(
  nodes: MdNode[] = [],
  defs: Definitions,
  source: Source,
  inside = false,
  nested = false,
): DocJSON[] {
  const out: DocJSON[] = []
  for (let index = 0; index < nodes.length; index++) {
    const node = nodes[index]
    switch (node.type) {
      case 'paragraph':
        out.push(withContent({ type: 'paragraph' }, inlineFromMdast(node.children, defs, source)))
        break
      case 'heading':
        out.push(
          withContent({ type: 'heading', attrs: { level: node.depth } }, inlineFromMdast(node.children, defs, source)),
        )
        break
      case 'list': {
        // The editor has separate task and bullet lists; a Markdown list may
        // mix both, so split it into runs.
        let run: DocJSON | null = null
        for (const [at, item] of node.children!.entries()) {
          const isTask = typeof item.checked === 'boolean'
          const kind = isTask ? 'taskList' : node.ordered ? 'orderedList' : 'bulletList'
          if (!run || run.type !== kind) {
            run = { type: kind, content: [] }
            // Its number goes on from the one of the item, also after a run of the other kind.
            if (node.ordered) run.attrs = { start: Math.min((node.start ?? 1) + at, LAST_NUMBER) }
            out.push(run)
          }
          let content = blocksFromMdast(item.children, defs, source, true, true)
          if (!content.length || content[0].type !== 'paragraph') content = [{ type: 'paragraph' }, ...content]
          run.content!.push(
            isTask ? { type: 'taskItem', attrs: { checked: item.checked }, content } : { type: 'listItem', content },
          )
        }
        break
      }
      case 'blockquote':
        {
          const callout = takeAlert(node, source.text)
          const content = blocksFromMdast(callout?.children ?? node.children, defs, source, inside, true)
          out.push({ type: 'blockquote', ...(callout ? { attrs: { alert: callout.alert } } : {}), content })
        }
        break
      case 'code':
        out.push(
          withContent(
            { type: 'codeBlock', attrs: { language: [node.lang, node.meta].filter(Boolean).join(' ') || null } },
            node.value ? [{ type: 'text', text: node.value }] : [],
          ),
        )
        break
      case 'thematicBreak':
        out.push({ type: 'horizontalRule' })
        break
      case 'table': {
        // Markdown lets rows differ in length; the editor's table is a grid.
        // Every row is filled up at its end to the longest one here, so that no
        // cell changes column when the table is first edited (the table
        // extension would otherwise pad some rows at their start), and a cell
        // beyond the header's width is shown instead of silently dropped.
        const width = Math.max(...node.children!.map((row) => row.children!.length))
        out.push({
          type: 'table',
          content: node.children!.map((row, r) => ({
            type: 'tableRow',
            content: Array.from({ length: width }, (_, c) => {
              const cell = row.children![c]
              return {
                type: r === 0 ? 'tableHeader' : 'tableCell',
                ...(node.align?.[c] ? { attrs: { align: node.align[c] } } : {}),
                content: [
                  withContent(
                    { type: 'paragraph' },
                    cell ? inlineFromMdast(cell.children, defs, source, [], { inCell: true }) : [],
                  ),
                ],
              }
            }),
          })),
        })
        break
      }
      case 'math':
        out.push({ type: 'mathBlock', attrs: { value: node.value, meta: node.meta ?? '' } })
        break
      case 'html':
        if (node.value === EMPTY_PARAGRAPH) out.push({ type: 'paragraph' })
        else out.push({ type: 'rawBlock', attrs: { value: inside ? withoutLastLines(node.value) : node.value } })
        break
      case 'footnoteDefinition':
        out.push({
          type: 'footnoteDef',
          attrs: { id: node.identifier },
          content: blocksFromMdast(node.children, defs, source, true, true),
        })
        break
      case 'definition': {
        // One in use went into its links, and on its own shows nothing.
        if (!source.unused.has(node)) break
        // Those on the lines right after it stay with it: written apart, an empty line would come between them.
        const together = [node]
        while (
          source.unused.has(nodes[index + 1]) &&
          nodes[index + 1].position!.start.line === nodes[index].position!.end.line + 1
        )
          together.push(nodes[++index])
        out.push({ type: 'rawBlock', attrs: { value: definitionsSource(source.text, together, nested) } })
        break
      }
      default:
        throw new Error(`unhandled block mdast node "${node.type}"`)
    }
  }
  return out
}
