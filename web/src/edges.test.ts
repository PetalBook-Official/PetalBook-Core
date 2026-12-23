// @vitest-environment jsdom
// @ts-expect-error: a test runs in Node, whose types the app does not load
import { readFileSync } from 'node:fs'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

// What edges.css says of an element, read from the rules that match it (jsdom does no layout), and that nothing goes
// round it: a layer that reaches an edge of the window takes what it must clear from its variables.

const css: string = readFileSync('src/edges.css', 'utf8')
const root = document.documentElement
let sheet: HTMLStyleElement
beforeEach(() => {
  sheet = document.createElement('style')
  // (Tailwind's own at-rule is not a browser's.)
  sheet.textContent = css.replace(/@utility bleed-x/, '.bleed-x')
  document.head.appendChild(sheet)
})
afterEach(() => {
  sheet.remove()
  document.body.innerHTML = ''
  for (const name of root.getAttributeNames()) if (name.startsWith('data-')) root.removeAttribute(name)
})

const put = (html: string) => {
  document.body.insertAdjacentHTML('beforeend', html)
  return document.body.lastElementChild!
}
const flat = (s: string) => s.replace(/\s+/g, ' ').trim()

// The rules for `el`, outside the media queries or in the one named.
function rulesFor(el: Element, media = ''): string[] {
  const from = [...sheet.sheet!.cssRules].flatMap((rule) =>
    rule instanceof CSSMediaRule ? (rule.media.mediaText === media ? [...rule.cssRules] : []) : media ? [] : [rule],
  ) as CSSStyleRule[]
  return from.filter((r) => r.selectorText && el.matches(r.selectorText)).map((r) => flat(r.cssText))
}
const said = (el: Element, media?: string) => rulesFor(el, media).join('\n')
const PHONE = '(width < 40rem)'

describe('the insets', () => {
  it("are the shell's or env()'s, never the two together", () => {
    for (const side of ['top', 'right', 'bottom', 'left'])
      expect(css).toContain(`--safe-${side}: var(--shell-${side}, env(safe-area-inset-${side}, 0px));`)
  })
  it('are taken from the page itself only where a shell gives it the whole window', () => {
    const page = put('<div data-slot="sidebar-inset"></div>')
    expect(said(page)).not.toContain('padding')
    root.setAttribute('data-edges', '')
    expect(said(page)).toContain('padding-right: var(--main-r)')
  })
})

describe('what lies over the page', () => {
  it('has a dialog in the middle of what is in view, no taller than that', () => {
    const rules = said(put('<div data-layer="dialog"></div>'))
    expect(rules).toContain('top: var(--view-middle)')
    expect(rules).toContain('left: var(--view-center)')
    expect(rules).toMatch(/max-height: [^;]*var\(--view-room\)/)
    expect(css).toMatch(/--view-room: calc\(var\(--view-h\) - var\(--safe-top\) - var\(--view-under\)\)/)
  })
  it('has the ground of a sheet reach the edge under a border as wide as what it clears, the keyboard too', () => {
    for (const [side, edges] of [
      ['bottom', ['--window-under', '--safe-left', '--safe-right']],
      ['left', ['--safe-top', '--window-under', '--safe-left']],
      ['right', ['--safe-top', '--window-under', '--safe-right']],
      ['top', ['--safe-top', '--safe-left', '--safe-right']],
    ] as const) {
      const rules = said(put(`<div data-layer="sheet" data-side="${side}"></div>`))
      const widths = /border-width: ([^;]*(?:var|calc)[^;]*);/.exec(rules)?.[1] ?? ''
      for (const edge of edges) expect(widths, side).toContain(edge)
    }
    expect(css).toMatch(/--window-under: max\(var\(--layer-under\), calc\(var\(--keyboard\) - var\(--view-top\)\)\)/)
  })
  it('has the search, the settings and a dialog that is the whole phone clear all four', () => {
    for (const [html, media] of [
      ['<div data-layer="window"></div>', '(width < 48rem)'],
      ['<div data-layer="dialog" data-full></div>', PHONE],
    ]) {
      const rules = said(put(html), media)
      for (const edge of ['--safe-top', '--safe-right', '--window-under', '--safe-left'])
        expect(rules, html).toContain(edge)
    }
  })
})

describe("the row shared with the system's status", () => {
  const bar = () => put('<main data-slot="sidebar-inset"><header class="bar-line"></header></main>').firstElementChild!
  const hidden = (el: Element) => said(el).includes('border-bottom-color: transparent')

  it('has the line only once the page is scrolled, and only there', () => {
    const el = bar()
    expect(hidden(el)).toBe(false)
    root.setAttribute('data-status-row', '')
    expect(hidden(el)).toBe(true)
    root.setAttribute('data-scrolled', '')
    expect(hidden(el)).toBe(false)
  })
  it('keeps the line where the page scrolls inside itself, and under a banner', () => {
    root.setAttribute('data-status-row', '')
    const el = bar()
    root.setAttribute('data-scoped', '')
    expect(hidden(el)).toBe(false)
    root.removeAttribute('data-scoped')
    el.insertAdjacentHTML('afterend', '<div data-full-height></div>')
    expect(hidden(el)).toBe(false)
  })
})

// ---- the guard ----

const sources = import.meta.glob<string>(['/src/**/*.{ts,tsx,css}', '!/src/**/*.test.*', '!/src/testing/**'], {
  query: '?raw',
  import: 'default',
  eager: true,
})

// Fixed, and right to say nothing of the insets.
const FREE: Record<string, string> = {
  'components/editor/PageLinkPicker.tsx': 'placed at the caret',
  'components/editor/slash/SlashMenu.tsx': 'placed at the caret',
  'components/ui/data-table.tsx': 'follows the pointer',
  'components/editor/table/TableControls.tsx': 'an empty sheet for handles placed at the table',
  'components/editor/block/BlockHandleLayer.tsx': 'an empty sheet for handles placed at the block',
  'components/editor/EditorToolbar.tsx': 'invisible, for measuring',
  'components/editor/KeyboardBar.tsx': 'an empty sheet that takes the press outside',
  'components/editor/EditorSession.tsx': 'the page itself, whose bars clear the edges',
  'components/ui/sidebar.tsx': 'its inner part clears the edges (edges.css)',
  'components/drop/DropPage.tsx': 'a ground over the whole window with a line of text in its middle',
}
// Settled in edges.css by what they are, or by variables of it.
const SETTLED =
  /var\(--(safe|app-top|topbar-h|bottom-inset|float-under|row-l)|-\(--(safe|app-top|topbar-h|bottom-inset|float-under)|window-banner/

describe('the sources', () => {
  it('ask env() for the insets in edges.css alone', () => {
    const others = Object.entries(sources).filter(([p, s]) => /env\(safe-area/.test(s) && p !== '/src/edges.css')
    expect(others.map(([p]) => p)).toEqual([])
  })
  it('have no fixed layer that forgets the edges: use a dialog or a sheet, or the variables of edges.css', () => {
    const forgot: string[] = []
    for (const [path, source] of Object.entries(sources)) {
      if (!path.endsWith('.tsx') || path.replace('/src/', '') in FREE) continue
      for (const [, classes] of source.matchAll(
        /["'`]([^"'`\n]*(?<![\w:-])fixed (?=[^"'`\n]*(?:inset|top|left|right|bottom|z-)-?)[^"'`\n]*)/g,
      )) {
        // Only a ground that dims the page.
        if (/inset-0/.test(classes) && /bg-black\//.test(classes)) continue
        if (SETTLED.test(classes)) continue
        // One of the shared layers says which it is, just before or after its classes.
        const at = source.indexOf(classes)
        if (/data-layer=|data-peek=/.test(source.slice(Math.max(0, at - 900), at + classes.length + 900))) continue
        forgot.push(`${path}: ${classes.slice(0, 80)}`)
      }
    }
    expect(forgot).toEqual([])
  })
  it('say how tall a dialog or a sheet may be with --layer-cap, not with a height of the window', () => {
    const own: string[] = []
    for (const [path, source] of Object.entries(sources))
      for (const [tag] of source.matchAll(/<(?:Alert)?(?:Dialog|Sheet)Content\b(?:=>|[^>])*>/g))
        if (/\bmax-h-\[[^\]]*\d[sdl]?vh|\bh-[sd]?vh|\bh-\[[^\]]*\d[sdl]?vh/.test(tag)) own.push(path)
    expect(own).toEqual([])
  })
  it('has every exception still there', () => {
    for (const path of Object.keys(FREE)) expect(sources[`/src/${path}`], path).toMatch(/\bfixed\b/)
  })
})
