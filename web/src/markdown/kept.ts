// What a page shows no form of and keeps as it was written: a link definition that nothing refers to, and a link with
// no text. Each is a raw block or a raw chip of the editor, whose value is the Markdown itself.

import { blockParser, parser } from './processors'
import type { DocJSON, MdNode } from './types'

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
  // Cheap first: pasted text of any length is asked about.
  if (!/^\[(?:\s|&#?\w{1,31};)*\]\(/.test(value)) return false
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

// The source of the definitions `nodes`, which are on lines after each other. At the top of the page it is what the page
// has, with the indent of the first. In a quote, a list item or a note each starts where the text of that does, and
// the lines are without what is the container's (`source` of a definition, see processors.ts).
export function definitionsSource(source: string, nodes: MdNode[], nested: boolean): string {
  if (nested) return nodes.map((node) => node.source).join('\n')
  const end: number = nodes[nodes.length - 1].position.end.offset
  let start: number = nodes[0].position.start.offset
  const lineStart = source.lastIndexOf('\n', start - 1) + 1
  if (/^ {0,3}$/.test(source.slice(lineStart, start))) start = lineStart
  return source.slice(start, end).replace(/\r\n?/g, '\n')
}

// Definitions as they are written in their place. The indent that a definition may have would make it part of a list
// before it, whose items may have become narrower, and inside a container it is not read. A tab at the start of a
// further line is as wide as its place makes it, so there it is written as spaces.
export function writeDefinitions(
  value: string,
  { afterList, nested }: { afterList: boolean; nested: boolean },
): string {
  const lines = value.split('\n')
  return lines
    .map((line, i) => {
      if ((afterList || nested) && (i === 0 || /^ {0,3}\[/.test(line))) return line.trimStart()
      return nested && i > 0 ? expandIndent(line) : line
    })
    .join('\n')
}

const expandIndent = (line: string) =>
  line.replace(/^[ \t]+/, (indent) => {
    let width = 0
    for (const c of indent) width += c === '\t' ? 4 - (width % 4) : 1
    return ' '.repeat(width)
  })

// Whether a node of the editor is one of these: what a reader of the page is not shown.
export const isUnseen = (type: string, value: unknown): boolean =>
  (type === 'rawBlock' && isDefinitions(String(value ?? ''))) ||
  (type === 'rawInline' && isEmptyLink(String(value ?? '')))

// The document as it is read: without what is not shown, and without a paragraph that held nothing else.
export function forReading(doc: DocJSON): DocJSON {
  if (!doc.content) return doc
  const content: DocJSON[] = []
  for (const child of doc.content) {
    if (isUnseen(child.type!, child.attrs?.value)) continue
    const read = forReading(child)
    // (A list item and a cell begin with a paragraph, whatever is in it.)
    const emptied = read !== child && read.type === 'paragraph' && !read.content?.length
    if (emptied && !/Item$|Cell$|Header$/.test(doc.type!)) continue
    content.push(read)
  }
  if (content.length === doc.content.length && content.every((child, i) => child === doc.content![i])) return doc
  // A page, a quote and a note hold something.
  if (!content.length && /^(?:doc|blockquote|footnoteDef)$/.test(doc.type!)) content.push({ type: 'paragraph' })
  return { ...doc, content }
}
