// Node's own module: the web app has no Node typings, and the test runs in Node.
// @ts-expect-error TS2591
import { readFileSync } from 'node:fs'
// @ts-expect-error TS2591
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import layout from './AdminLayout.tsx?raw'
import dialog from '../settings/SettingsRoute.tsx?raw'

// The test's own folder (vitest sets it; the web app's typings do not know it), so it runs from any working directory.
// @ts-expect-error TS2339
const css: string = readFileSync(resolve(import.meta.dirname, '../../index.css'), 'utf8')

// A scrollbar never sits on text: every container that scrolls reserves the room of its scrollbar (a classic one takes it
// from the box; an overlay one, as on macOS or in Firefox with overlay scrollbars, takes none, so the content keeps a
// margin of its own where it runs to the edge).

describe('scroll containers', () => {
  it('reserve the gutter of their scrollbar through one opt-in class, not on every overflow box', () => {
    expect(/@utility scroll-gutter\s*\{[^}]*scrollbar-gutter:\s*stable/.test(css)).toBe(true)
    // Menus, pickers and popups scroll too, and there an empty strip would show: nothing applies it by overflow class.
    expect(/:is\([^)]*overflow[^)]*\)\s*\{[^}]*scrollbar-gutter/.test(css)).toBe(false)
  })

  it('opt in on the console sidebar and the settings dialog body', () => {
    expect(
      /<ScrollDown\s[^>]*as="nav"[^>]*aria-label=\{tc\.nav\}\s+className=\{`[^`]*\bscroll-gutter\b/.test(layout),
    ).toBe(true)
    expect(/className="scroll-gutter [^"]*overflow-y-auto/.test(dialog)).toBe(true)
  })

  it('keep the content of a full-width column off an overlay scrollbar', () => {
    expect(/<ScrollDown\s[^>]*as="nav"[^>]*aria-label=\{tc\.nav\}\s+className=\{`[^`]*\bpr-2\b/.test(layout)).toBe(true)
  })
})
