import { describe, expect, it } from 'vitest'
import toolbar from './EditorToolbar.tsx?raw'
import table from './table/TableControls.tsx?raw'

// A menu keeps clear of what a shell reserves at the window's edges by itself (ui/dropdown-menu). A padding of its own
// would take the place of that, and the menu would go under the reserved edge.
describe("the editor's menus", () => {
  it.each([
    ['EditorToolbar.tsx', toolbar],
    ['TableControls.tsx', table],
  ])('%s gives no collision padding of its own', (_, source) => {
    expect(source).not.toContain('collisionPadding')
  })
})
