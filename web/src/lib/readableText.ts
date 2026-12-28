// The text of a page for a chat or a mail (docs/design/apps.md §7.11): the title, an empty line, then the page without
// its Markdown. Headings are lines, lists keep "- " and "1.", to-dos "[ ]" and "[x]", a link is "words (address)", a
// table is split by tabs, a picture is its description. A link to another page is its words. No address that only this
// device can open is written.

import { parser } from '@/markdown/processors'
import { collectDefinitions } from '@/markdown/fromMdast'
import type { MdNode } from '@/markdown/types'
import { isInnerAddress } from './sendableAddress'

const SENT = /^(?:https?|mailto):/i

export function readableText(title: string, markdown: string): string {
  const tree = parser.runSync(parser.parse(markdown)) as MdNode
  const body = blocks(tree.children ?? [], collectDefinitions(tree))
  return [title.trim(), body].filter(Boolean).join('\n\n')
}

type Definitions = ReturnType<typeof collectDefinitions>

const blocks = (nodes: MdNode[], defs: Definitions): string =>
  nodes
    .map((n) => block(n, defs))
    .filter((t) => t !== '')
    .join('\n\n')

function block(node: MdNode, defs: Definitions): string {
  switch (node.type) {
    case 'paragraph':
    case 'heading':
      return inline(node.children, defs).trim()
    case 'blockquote':
      return blocks(node.children ?? [], defs)
    case 'list':
      return list(node, defs)
    case 'code':
    case 'math':
      return node.value ?? ''
    case 'table':
      return (node.children ?? [])
        .map((row) => (row.children ?? []).map((cell) => inline(cell.children, defs).trim()).join('\t'))
        .join('\n')
    case 'html':
      return textOfHtml(node.value ?? '')
    case 'footnoteDefinition':
      return `[${node.identifier}] ${blocks(node.children ?? [], defs)}`
    // A rule and a link's definition show no words.
    default:
      return ''
  }
}

function list(node: MdNode, defs: Definitions): string {
  const loose = node.spread === true
  return (node.children ?? [])
    .map((item, i) => {
      const number = node.ordered ? `${(node.start ?? 1) + i}. ` : '- '
      const box = typeof item.checked === 'boolean' ? (item.checked ? '[x] ' : '[ ] ') : ''
      const mark = box && !node.ordered ? box : number + box
      const inside = (item.children ?? [])
        .map((c) => block(c, defs))
        .filter(Boolean)
        .join(loose ? '\n\n' : '\n')
      return mark + inside.replace(/\n(?=.)/g, `\n${' '.repeat(number.length)}`)
    })
    .join(loose ? '\n\n' : '\n')
}

const inline = (nodes: MdNode[] | undefined, defs: Definitions): string =>
  (nodes ?? []).map((n) => span(n, defs)).join('')

function span(node: MdNode, defs: Definitions): string {
  switch (node.type) {
    case 'text':
    case 'inlineCode':
    case 'inlineMath':
      return node.value ?? ''
    case 'escapedDollar':
      return '$'
    case 'break':
      return '\n'
    case 'link':
      return link(inline(node.children, defs), node.url)
    case 'linkReference': {
      const def = defs.get(node.identifier)
      return link(inline(node.children, defs), def?.url ?? '')
    }
    case 'image':
    case 'imageReference':
      return node.alt ?? ''
    case 'html':
      return /^<br\s*\/?>$/i.test(node.value ?? '') ? '\n' : textOfHtml(node.value ?? '')
    case 'footnoteReference':
      return `[${node.identifier}]`
    default:
      return inline(node.children, defs)
  }
}

function link(words: string, address: string): string {
  const inner = isInnerAddress(address)
  // Words that are the address itself say it once, and not at all when only this device can open it.
  const same = words === address || `mailto:${words}` === address || `http://${words}` === address
  if (same) return inner ? '' : words
  if (!SENT.test(address) || inner) return words
  return words ? `${words} (${address})` : address
}

// Read with a parser that runs nothing and loads nothing: the words alone.
function textOfHtml(html: string): string {
  const read = new DOMParser().parseFromString(html.replace(/<br\s*\/?>/gi, '\n'), 'text/html')
  read.querySelectorAll('script, style, template, noscript').forEach((n) => n.remove())
  return (read.body.textContent ?? '').trim()
}
