import type { Mark, Node } from '@tiptap/pm/model'

// A line of code that a comparison marks as added or removed: where it starts in the block, and its mark.
export interface ChangedLine {
  at: number
  mark: Mark
}

const changeOf = (node: Node) => node.marks.find((m) => m.type.name === 'diffIns' || m.type.name === 'diffDel')

// The lines of a code block that changed (src/diff/blocks.ts, `mergeCode`). A line is what its text is. An empty one has
// nothing but its line break, which stands before it, or after it as long as no line that stayed has come.
export function changedLines(block: Node): ChangedLine[] {
  const lines: { at: number; text: string; mark?: Mark; before?: Mark; after?: Mark }[] = [{ at: 0, text: '' }]
  block.forEach((child, offset) => {
    const mark = changeOf(child)
    let at = offset
    for (const [i, part] of (child.text ?? '').split('\n').entries()) {
      if (i > 0) {
        lines.at(-1)!.after = mark
        lines.push({ at, text: '', before: mark })
      }
      const line = lines.at(-1)!
      if (part && !line.text) line.mark = mark
      line.text += part
      at += part.length + 1
    }
  })
  let stayed = false
  return lines.flatMap(({ at, text, mark, before, after }) => {
    const found = text ? mark : stayed ? before : after
    stayed ||= !mark && text.trim() !== ''
    return found ? [{ at, mark: found }] : []
  })
}
