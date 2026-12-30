// What a page shows no form of and keeps as it was written: a link definition that nothing refers to, and a link with
// no text. Each is a raw block or a raw chip of the editor, whose value is the Markdown itself.

import { blockParser, parser } from './processors'
import type { MdNode } from './types'

// Whether `value` is link definitions and nothing else.
export function isDefinitions(value: string): boolean {
  if (!/^ {0,3}\[/.test(value)) return false
  const { children } = blockParser.parse(value) as MdNode
  return !!children?.length && children.every((node) => node.type === 'definition')
}

// Whether a link leads somewhere, or has a title, and shows no text.
export const isBare = (link: MdNode): boolean =>
  !!(link.url || link.title) &&
  (link.children ?? []).every((child) => child.type === 'text' && /^\s*$/.test(child.value))

export function isEmptyLink(value: string): boolean {
  if (!value.startsWith('[')) return false
  const { children } = parser.parse(value) as MdNode
  const inner = children?.length === 1 && children[0].type === 'paragraph' ? children[0].children! : []
  return inner.length === 1 && inner[0].type === 'link' && isBare(inner[0])
}

// The definitions of a page that no link or picture of it uses: those of a name nothing refers to, and those after the
// first of a name, which Markdown never reads. (The ones in use go into their links.)
export function unusedDefinitions(tree: MdNode): Set<MdNode> {
  const first = new Map<string, MdNode>()
  const all: MdNode[] = []
  const referred = new Set<string>()
  const visit = (node: MdNode) => {
    if (node.type === 'definition') {
      all.push(node)
      if (!first.has(node.identifier)) first.set(node.identifier, node)
    }
    if (node.type === 'linkReference' || node.type === 'imageReference') referred.add(node.identifier)
    node.children?.forEach(visit)
  }
  visit(tree)
  return new Set(all.filter((node) => !referred.has(node.identifier) || first.get(node.identifier) !== node))
}

// The source of the definitions from `from` to `to`. In a quote or a list item, what each further line starts with is
// the container's and not theirs; at the top of the page the indent of the first is theirs.
export function definitionsSource(source: string, from: MdNode, to: MdNode, nested: boolean): string {
  let start: number = from.position.start.offset
  const lineStart = source.lastIndexOf('\n', start - 1) + 1
  if (!nested && /^ {0,3}$/.test(source.slice(lineStart, start))) start = lineStart
  const lines = source.slice(start, to.position.end.offset).split(/\r\n?|\n/)
  if (!nested) return lines.join('\n')
  const prefix = new RegExp(`^[ \\t>]{0,${from.position.start.column - 1}}`)
  return lines.map((line, i) => (i === 0 ? line : line.replace(prefix, ''))).join('\n')
}
