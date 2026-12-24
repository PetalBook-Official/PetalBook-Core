import type { DocJSON } from './types'
import { withoutLastLines } from './openHtml'

const isCode = (node: DocJSON) => (node.marks ?? []).some((m) => m.type === 'code')
const sameMarks = (a: DocJSON, b: DocJSON) => JSON.stringify(a.marks ?? []) === JSON.stringify(b.marks ?? [])

// Code with the same marks as one text. Written apart, two pieces would read back as one longer piece with backticks
// in it. The editor splits code only where an escaped dollar sign is (its mark says nothing in code, which holds a
// dollar sign as it is), and a line break in the code of a heading leaves a space that stands alone.
function joinCode(content: DocJSON[]): DocJSON[] {
  if (!content.some(isCode)) return content
  const out: DocJSON[] = []
  for (const child of content) {
    const node = isCode(child) ? { ...child, marks: child.marks!.filter((m) => m.type !== 'escapedDollar') } : child
    const last = out[out.length - 1]
    if (last?.type === 'text' && node.type === 'text' && isCode(node) && sameMarks(last, node))
      out[out.length - 1] = { ...last, text: last.text! + node.text! }
    else out.push(node)
  }
  return out
}

// Things an editor document can hold that Markdown cannot, and that nobody can
// see: spaces and line breaks at the very end of a paragraph, heading or table
// cell, and empty paragraphs at the end of the document (where the cursor
// rests). It also applies two structural rules of Markdown: a table has exactly
// one header row, and a heading is a single line (a line break in it becomes a
// space). They are dropped on save, so compare documents after this step.
// The empty lines at the end of an unfinished HTML block that ends a list item or a note go too (see openHtml.ts).
// Full-width spaces are left alone: they are visible indentation in Chinese.
export function normalizeDoc(json: DocJSON): DocJSON {
  const visit = (node: DocJSON, inside = false): DocJSON => {
    if (node.type === 'codeBlock' || !node.content) return node
    inside ||= node.type === 'listItem' || node.type === 'taskItem' || node.type === 'footnoteDef'
    let content = node.content.map((child) => visit(child, inside))
    const end = content[content.length - 1]
    if (inside && end?.type === 'rawBlock')
      content[content.length - 1] = { ...end, attrs: { ...end.attrs, value: withoutLastLines(end.attrs!.value) } }
    // A Markdown heading is a single line.
    if (node.type === 'heading') {
      content = content.map((child) =>
        child.type === 'hardBreak'
          ? { type: 'text', text: ' ', ...(child.marks ? { marks: child.marks } : {}) }
          : child,
      )
    }
    if (node.type === 'paragraph' || node.type === 'heading') {
      content = [...joinCode(content)]
      for (;;) {
        const last = content[content.length - 1]
        if (!last) break
        if (last.type === 'hardBreak') content.pop()
        else if (last.type === 'text' && !isCode(last) && /[ \t]$/.test(last.text ?? '')) {
          const text = (last.text ?? '').replace(/[ \t]+$/, '')
          if (text) {
            content[content.length - 1] = { ...last, text }
            break
          }
          content.pop()
        } else break
      }
    }
    // A Markdown table always has exactly one header row, the first. If the
    // header row was deleted in the editor, the next row takes its place.
    if (node.type === 'table') {
      content = content.map((row, r) => ({
        ...row,
        content: (row.content ?? []).map((cell) => ({ ...cell, type: r === 0 ? 'tableHeader' : 'tableCell' })),
      }))
    }
    // A table cell is trimmed on both sides by Markdown itself.
    if ((node.type === 'tableCell' || node.type === 'tableHeader') && content.length) {
      content = content.map((para) => {
        const first = para.content?.[0]
        if (first?.type !== 'text' || isCode(first) || !/^[ \t]/.test(first.text ?? '')) return para
        const text = (first.text ?? '').replace(/^[ \t]+/, '')
        const inner = text ? [{ ...first, text }, ...para.content!.slice(1)] : para.content!.slice(1)
        // eslint-disable-next-line @typescript-eslint/no-unused-vars
        const { content: _c, ...p } = para
        return inner.length ? { ...p, content: inner } : p
      })
    }
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    const { content: _dropped, ...rest } = node
    return content.length ? { ...rest, content } : rest
  }
  const doc = visit(json)
  const blocks = [...(doc.content ?? [])]
  while (blocks.length && blocks[blocks.length - 1].type === 'paragraph' && !blocks[blocks.length - 1].content?.length)
    blocks.pop()
  return { ...doc, content: blocks }
}
