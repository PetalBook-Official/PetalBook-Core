// Node's own module: the web app has no Node typings, and the test runs in Node.
// @ts-expect-error TS2591
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import layout from './AdminLayout.tsx?raw'
import settings from './SettingsPanel.tsx?raw'

const css: string = readFileSync('src/index.css', 'utf8')

// A scrollbar never sits on text: every container that scrolls reserves the room of its scrollbar (a classic one takes it
// from the box; an overlay one, as on macOS or in Firefox with overlay scrollbars, takes none, so the content keeps a
// margin of its own where it runs to the edge).

describe('scroll containers', () => {
  it('reserve the gutter of their scrollbar, once, for every container that scrolls', () => {
    const rule = /:is\(([^)]*)\)\s*\{[^}]*scrollbar-gutter:\s*stable/.exec(css)
    expect(rule, 'a rule that gives scrolling boxes scrollbar-gutter: stable').not.toBeNull()
    for (const cls of ['.overflow-y-auto', '.overflow-auto', '.overflow-y-scroll', '.overflow-scroll'])
      expect(rule![1]).toContain(cls)
  })

  it('keep the content of a full-width column off an overlay scrollbar', () => {
    // The categories column: its rows run to the column's edge, and its counts sit there.
    expect(/data-slot="setting-groups"[^>]*className="[^"]*\bpr-3\b/.test(settings)).toBe(true)
    expect(/<nav aria-label=\{tc\.nav\} className="[^"]*\bpr-3\b/.test(layout)).toBe(true)
  })
})
