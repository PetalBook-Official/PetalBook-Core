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
  sheet.textContent = css.replace(/@utility ([\w-]+)/g, '.$1')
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

describe('the bars', () => {
  it('keep their first and last buttons out of the round corners, or of what is at the sides if that is more', () => {
    for (const side of ['left', 'right']) expect(css).toContain(`max(var(--safe-${side}), var(--corner))`)
    const page = said(put('<main data-slot="sidebar-inset"></main>'))
    expect(page).toMatch(/--clear-l: [^;]*var\(--bar-l, 0px\)[^;]*var\(--main-l\)/)
    expect(page).toMatch(/--clear-r: [^;]*var\(--main-r\)/)
    const classes = (path: string) => sources[`/src/${path}`]!
    const bars = classes('components/layout/topBarStyles.ts')
    for (const bar of ['topBarFrame', 'topBarPanelFrame']) {
      const its = new RegExp(`${bar} =[^;]*`).exec(bars)![0]
      expect(its, bar).toMatch(/pr-\[max\(var\(--bar-side\),var\(--clear-r\)/)
    }
    // The strip of tools has --bar-side of its own.
    expect(classes('components/layout/frames.ts')).toMatch(/editorStrip = 'bar-clear /)
    expect(classes('components/editor/EditorSession.tsx')).toMatch(/`\$\{editorStrip\} sticky /)
    expect(classes('components/editor/KeyboardBar.tsx')).toMatch(/barInsets =[^;]*var\(--corner\)[^;]*var\(--corner\)/)
  })
  it('have a panel over the page start at its own left, and end where the window does', () => {
    const panel = said(put('<div data-slot="peek" data-peek="overlay"></div>'))
    expect(panel).toContain('--clear-l: 0px')
    expect(panel).toMatch(/--clear-r: max\(0px, calc\(var\(--corner\) - var\(--safe-right\)\)\)/)
  })
  it('have a panel laid out over a keyboard begin under the top of the window, and be that much less high', () => {
    expect(said(put('<div data-slot="peek"></div>'))).toContain('--kb-top: max(var(--layer-top), var(--banner-h))')
    const shell = sources['/src/components/editor/EditorSession.tsx']!
    expect(shell).toContain('data-[keyboard-shell]:top-(--kb-top)')
    expect(shell).toContain('data-[keyboard-shell]:h-[calc(var(--vvh)-var(--kb-top)+var(--kb-more,0px))]')
  })
  it('have the close button and the foot of a panel at the right keep out of the round corners', () => {
    const panel = put(
      '<div data-layer="sheet" data-side="right"><div data-slot="sheet-footer"></div><div data-slot="layer-corner"><button data-slot="sheet-close"></button></div></div>',
    )
    const clear = /max\(var\(--(?:press|foot)-side\), calc\(var\(--corner\) - var\(--safe-right\)\)\)/
    expect(said(panel.querySelector('[data-slot="sheet-close"]')!)).toMatch(clear)
    expect(said(panel.querySelector('[data-slot="sheet-footer"]')!)).toMatch(clear)
  })
  it("have the sidebar's foot above what is at the bottom of the window, in a browser too", () => {
    expect(css).toMatch(/--side-foot: var\(--shell-rest, var\(--safe-bottom\)\);/)
    for (const slot of ['sidebar-footer', 'admin-foot']) {
      const el = put(
        `<div data-slot="sidebar-container"><aside><div data-slot="${slot}"></div></aside></div>`,
      ).querySelector(`[data-slot="${slot}"]`)!
      expect(said(el), slot).toMatch(/padding-bottom: max\([^;]*var\(--side-foot\)\)/)
      expect(said(el), slot).toMatch(/padding-left: max\(0\.75rem, [^;]*var\(--corner\)/)
    }
    const head = put('<div data-slot="sidebar-container"><div data-slot="sidebar-head"></div></div>').firstElementChild!
    root.setAttribute('data-corner', '')
    expect(said(head)).toMatch(/margin-left: [^;]*var\(--corner\)/)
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
      ['left', ['--layer-top', '--window-under', '--safe-left']],
      ['right', ['--layer-top', '--window-under', '--safe-right']],
      ['top', ['--layer-top', '--safe-left', '--safe-right']],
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
      const el = put(html)
      // (The search and the settings leave the bottom to their lists, but not a keyboard.)
      root.toggleAttribute('data-keyboard', media !== PHONE)
      const rules = said(el, media)
      for (const edge of ['--layer-top', '--safe-right', '--window-under', '--safe-left'])
        expect(rules, html).toContain(edge)
    }
  })
  it('has the lists of the search and the settings run to the foot of the screen, with their end above what is there', () => {
    const narrow = '(width < 48rem)'
    const panel = put('<div data-layer="window"><div data-pane-scroll=""></div></div>')
    const list = panel.firstElementChild!
    expect(said(panel, narrow)).toMatch(/var\(--safe-right\) 0(px)? var\(--safe-left\)/)
    expect(said(panel, narrow)).not.toContain('--window-under')
    expect(said(list, narrow)).toContain('scroll-padding-bottom: var(--layer-under)')
    expect(css).toMatch(/\[data-pane-scroll\]::after \{[^}]*height: var\(--layer-under\)/)
    // Over a keyboard they end there, with nothing left free twice.
    root.setAttribute('data-keyboard', '')
    expect(said(panel, narrow)).toContain('border-bottom-width: var(--window-under)')
    expect(said(list, narrow)).toMatch(/scroll-padding-bottom: 0/)
    // Beside a sidebar they are dialogs, which clear all that by where they stand.
    expect(said(list)).toBe('')
    for (const [path, lists] of [
      ['search/SearchDialog', 1],
      ['settings/SettingsRoute', 1],
      ['settings/SettingsList', 1],
    ] as const)
      expect(sources[`/src/components/${path}.tsx`]!.split('data-pane-scroll').length - 1, path).toBe(lists)
  })
  it('has the tint of a foot go on to the edge, and no foot of another color than its side strips in a shared window', () => {
    for (const kind of ['data-sheet', 'data-full']) {
      const layer = put(`<div data-layer="dialog" ${kind}><div data-slot="dialog-footer"></div></div>`)
      const foot = layer.firstElementChild!
      expect(said(layer, PHONE), kind).toMatch(/border-bottom-color: color-mix\([^;]*var\(--muted\)/)
      expect(said(foot, PHONE), kind).toContain('border-radius: 0')
      // Opaque: content of the sharing dialogs scrolls under it.
      expect(said(foot, PHONE), kind).toMatch(
        /background-color: color-mix\(in srgb, var\(--muted\) 50%, var\(--popover\)\)/,
      )
      root.setAttribute('data-edges', '')
      expect(said(layer, PHONE), kind).toMatch(/border-bottom-color: transparent/)
      expect(said(foot, PHONE), kind).toContain('background-color: var(--popover)')
      root.removeAttribute('data-edges')
    }
    // The other foot of a dialog that asks first.
    const asks = put('<div data-layer="dialog" data-sheet><div data-slot="alert-dialog-footer"></div></div>')
    expect(said(asks, PHONE)).toContain('border-bottom-color: color-mix')
  })
  it('leaves room for what is between the head and the foot over a keyboard, and scrolls as a whole instead', () => {
    const body = put('<div data-layer="dialog"><div data-slot="dialog-body"></div></div>').firstElementChild!
    expect(said(body)).not.toContain('min-height')
    root.setAttribute('data-keyboard', '')
    // Only where the part in view is low: a dialog with one field would be stretched.
    expect(said(body)).toMatch(/min-height: clamp\(0px, calc\(\(24rem - var\(--view-room\)\) \* 9999\), 8rem\)/)
    expect(said(body.parentElement!)).toContain('overflow-y: auto')
  })
  it('scrolls only as a whole on a phone on its side with a keyboard', () => {
    const body = put('<div data-layer="dialog"><div data-slot="dialog-body"></div></div>').firstElementChild!
    const aside = '(height < 30rem) and (orientation: landscape)'
    expect(said(body, aside)).toBe('')
    root.setAttribute('data-keyboard', '')
    expect(said(body, aside)).toMatch(/overflow: visible/)
    expect(said(body, aside)).toMatch(/min-height: auto/)
    // (Some callers cap it, with a class.)
    expect(said(body, aside)).toMatch(/max-height: none/)
  })
  it('has a popover no taller than what the keyboard leaves', () => {
    const popover = put('<div data-slot="popover-content"></div>')
    expect(said(popover)).toBe('')
    root.setAttribute('data-keyboard', '')
    expect(said(popover)).toMatch(/max-height: [^;]*var\(--view-h\) - var\(--safe-top\)/)
  })
})

describe("the system's window buttons in the first row", () => {
  const html = /\nhtml\[data-window-controls\] \{([^}]*)\}/.exec(css)![1]!

  it('have what lies over the page begin in their row, and no sooner than the safe area without them', () => {
    expect(css).toMatch(/:root \{[^]*?--layer-top: var\(--safe-top\);/)
    expect(html).toContain('--layer-top: var(--status-top)')
  })
  it('are cleared by the one variable of both kinds of title row, by the bar, and by the notice in its place', () => {
    const row = /\nhtml\[data-status-row\] \{([^}]*)\}/.exec(css)![1]!
    expect(row).toMatch(/--row-l: max\([^;]*var\(--tb-l, 0px\)\)/)
    expect(row).toMatch(/--row-end: max\([^;]*var\(--tb-r, 0px\)\)/)
    root.setAttribute('data-status-row', '')
    expect(said(put('<div class="window-banner" data-top-row=""></div>'))).toMatch(/--tb-l[^]*--tb-r|--tb-r[^]*--tb-l/)
    // The rows under the notice have the whole width again.
    expect(css).toMatch(/html:root\[data-status-row\]\[data-notice\] \{[^}]*--row-l: 0px;/)
  })
  it('are cleared by the first line of every layer that reaches them', () => {
    expect(css).toMatch(/> \[data-slot="sheet-header"\] \{[^}]*padding-left: max\([^;]*var\(--tb-l/)
    // The bar of a page shown alone is the app's own, which clears them itself.
    expect(sources['/src/components/shared/ReaderBar.tsx']).toContain('${topBarFrame}')
    expect(css).toMatch(/\[data-layer="window"\] \{\s*--panel-l: calc\(var\(--tb-l/)
    expect(css).toMatch(/\[data-full\] \{\s*--panel-l: [^;]*var\(--tb-l/)
    expect(sources['/src/components/layout/topBarStyles.ts']).toMatch(
      /topBarPanelFrame =[^;]*pl-\[max\(var\(--bar-side\),var\(--panel-l,0px\)\)\]/,
    )
  })
})

describe('the notice at the top', () => {
  const row = () => put('<div class="window-banner" data-top-row="" data-tone="quiet"></div>')
  const height = (media?: string) => /--notice-height: ([\d.]+)rem/.exec(said(root, media))?.[1]
  it('is a row of 52 px on a phone, 48 elsewhere, and 40 on a phone on its side', () => {
    expect([height(), height('(width < 768px)'), height('(height < 500px)')]).toEqual(['3', '3.25', '2.5'])
    // The later of two rules that hold wins: a low window over a narrow one.
    expect(css.indexOf('@media (height < 500px)')).toBeGreaterThan(css.indexOf('@media (width < 768px)'))
  })
  it('is as high as its words and 20 px where that is more', () => {
    root.setAttribute('data-notice', '')
    expect(said(root)).toContain('--notice-air: 1.25rem')
    const rules = said(root)
    expect(rules).toMatch(
      /--banner-h: [^;]*max\(var\(--notice-height\), var\(--notice-text, 0px\) \+ var\(--notice-air\)\)/,
    )
    root.setAttribute('data-status-row', '')
    expect(said(root)).toMatch(
      /--banner-row: max\(var\(--notice-height\), var\(--notice-text, 0px\) \+ var\(--notice-air\)/,
    )
  })
  it('fills the window from side to side and up to its top, square, with no shadow', () => {
    expect(said(root)).toMatch(/--notice-margin: 0px; --notice-radius: 0px; --notice-shadow: none;/)
    const own = said(row())
    expect(own).toMatch(/inset: 0(px)? 0(px)? auto( 0(px)?)?/)
    expect(own).toContain('border-radius: var(--notice-radius)')
  })
  it('keeps its ends 16 px in, 12 below 360 px, and 10 px to a capsule on a touch screen', () => {
    expect(said(root)).toContain('--notice-end: 0.75rem')
    expect(said(root, '(width >= 360px)')).toContain('--notice-end: 1rem')
    expect(said(root, '(pointer: coarse)')).toContain('--notice-under: 4px')
  })
  it('has its looks said in that one place', () => {
    const decided = /--notice-(height|air|end|margin|radius|shadow|under):/
    const others = Object.entries(sources).filter(([p, text]) => p !== '/src/edges.css' && decided.test(text))
    expect(others.map(([p]) => p)).toEqual([])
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
  it('keeps the line where the page scrolls inside itself, and under the notice', () => {
    root.setAttribute('data-status-row', '')
    const el = bar()
    root.setAttribute('data-notice', '')
    expect(hidden(el)).toBe(false)
    root.removeAttribute('data-notice')
    el.insertAdjacentHTML('afterend', '<div data-full-height></div>')
    expect(hidden(el)).toBe(false)
  })
})

describe('a layer lower or narrower than what is in it', () => {
  const classes = (path: string) => sources[`/src/${path}`]!
  it('has a dialog take its column no wider than itself, so that nothing scrolls sideways', () => {
    for (const path of ['components/ui/dialog.tsx', 'components/ui/alert-dialog.tsx'])
      expect(classes(path), path).toMatch(/flex flex-col [^']*\[&>\*\]:min-w-0 [^']*overflow-y-auto/)
  })
  it('has the search scroll as a whole, with room left for what it finds', () => {
    const search = classes('components/search/SearchDialog.tsx')
    expect(search).toMatch(/data-layer="window"[\s\S]{0,200}overflow-x-hidden overflow-y-auto/)
    expect(search).toContain('flex min-h-40 flex-1')
  })
  it('has the icons scroll before the rows around them run into each other', () => {
    expect(classes('components/icons/IconPickerBody.tsx')).toMatch(/-m-1 flex min-h-56 flex-1 [^"]*overflow-y-auto p-1/)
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
  'components/editor/ToolRow.tsx': 'invisible, for measuring',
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
  it('are joined to the edges where the page starts, in every layer, menu and top bar', () => {
    const has = (path: string, what: RegExp) => expect(sources[`/src/${path}`], path).toMatch(what)
    has('main.tsx', /installWindowEdges\(\)[\s\S]*createRoot\(/)
    for (const layer of ['dialog', 'alert-dialog', 'sheet'])
      has(`components/ui/${layer}.tsx`, /function \w*Overlay\([\s\S]{0,260}?useLayerEdges\(\)/)
    for (const menu of ['popover', 'tooltip', 'context-menu', 'dropdown-menu'])
      has(`components/ui/${menu}.tsx`, /collisionPadding=\{(collisionPadding \?\? )?(edges|useEdgeRoom\(\))\}/)
    has('components/layout/topBarStyles.ts', /topBarFrame =[^;]*bar-line [^;]*pr-\[max\([^\]]*var\(--row-end\)/)
    has('components/admin/AdminLayout.tsx', /bar-line [^`]*var\(--row-end\)/)
  })
  it('has every exception still there', () => {
    for (const path of Object.keys(FREE)) expect(sources[`/src/${path}`], path).toMatch(/\bfixed\b/)
  })
})
