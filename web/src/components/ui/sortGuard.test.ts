import { describe, expect, it } from 'vitest'

// Every list that is put in order by hand uses components/ui/sortable, and everything that is picked up lib/pickUp. What
// used to be made by hand each time does not come back: the system's drag, and arrow buttons beside a row.
const sources = import.meta.glob(['/src/**/*.{ts,tsx}', '!/src/**/*.test.{ts,tsx}', '!/src/testing/**'], {
  query: '?raw',
  import: 'default',
  eager: true,
}) as Record<string, string>
const files = Object.entries(sources).map(([name, code]) => ({ name: name.replace('/src/', ''), code }))

// The system's own drag, and why. (Files that come from outside are dropped: nothing is dragged there.)
const DRAGS: Record<string, string> = {
  'components/editor/block/BlockHandleLayer.tsx': 'a block is dragged into the text, which the editor takes as a drop',
  'lib/ownLinks.ts': 'it keeps the links of the app from being dragged as addresses',
}

describe('putting things in order', () => {
  it('no element is dragged by the system', () => {
    const found = files
      .filter((f) => /(?<!\[)\bdraggable(?!=\{false\})(?==|:)|\bonDragStart\b/.test(f.code))
      .map((f) => f.name)
    expect(found).toEqual(Object.keys(DRAGS))
  })

  it('no list has buttons of its own that move an entry', () => {
    // (A block of the text is moved in the text, by its own menu.)
    const own = ['components/editor/editTools.tsx', 'components/editor/block/BlockHandleLayer.tsx']
    const found = files
      .filter((f) => !own.includes(f.name))
      .filter((f) =>
        /\b(onMoveUp|onMoveDown|moveUpLabel|moveDownLabel)\b|\bt\w*\.[\w.]*\b(moveUp|moveDown)\b/.test(f.code),
      )
      .map((f) => f.name)
    expect(found).toEqual([])
  })

  it('what is moved by an arrow key or a menu goes through the same words', () => {
    const found = files.filter((f) => /\bt\.sort\.(up|down|left|right)\b/.test(f.code)).map((f) => f.name)
    expect(found.sort()).toEqual([
      'components/admin/links/LinksPanel.tsx',
      'components/board/BoardView.tsx',
      'components/files/FileContextMenu.tsx',
      'components/ui/sortable.tsx',
    ])
  })
})
