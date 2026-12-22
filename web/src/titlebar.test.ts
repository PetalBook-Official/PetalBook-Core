// @vitest-environment jsdom
// @ts-expect-error: a test runs in Node, whose types the app does not load
import { readFileSync } from 'node:fs'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

// What titlebar.css says of an element, read from the rules that match it. (jsdom does no layout and knows no
// app-region, so the rules themselves are asked.)

const css: string = readFileSync('src/titlebar.css', 'utf8')
const root = document.documentElement
let sheet: HTMLStyleElement
beforeEach(() => {
  sheet = document.createElement('style')
  // jsdom drops a property it does not know; a custom one it keeps.
  sheet.textContent = css.replace(/(?<!-)app-region:/g, '--app-region:')
  document.head.appendChild(sheet)
  root.setAttribute('data-titlebar', '')
})
afterEach(() => {
  sheet.remove()
  document.body.innerHTML = ''
  for (const name of root.getAttributeNames()) if (name.startsWith('data-')) root.removeAttribute(name)
})

// The parts of a selector list (a comma inside parentheses is not between two of them).
const parts = (list: string) => list.split(/,(?![^(]*\))/).map((s) => s.trim())

// The values `prop` is given for `el` (or its ::before), outside the media queries.
function values(el: Element, prop: string, pseudo = ''): string[] {
  const found: string[] = []
  for (const rule of [...sheet.sheet!.cssRules] as CSSStyleRule[]) {
    const value = rule.selectorText && rule.style.getPropertyValue(prop)
    if (!value) continue
    const own = parts(rule.selectorText)
      .filter((s) => (pseudo ? s.endsWith(pseudo) : !s.includes('::')))
      .map((s) => (pseudo ? s.slice(0, -pseudo.length) : s))
    if (own.some((s) => el.matches(s))) found.push(value)
  }
  return found
}
const put = (html: string, at: Element = document.body) => {
  at.insertAdjacentHTML('beforeend', html)
  return at.lastElementChild!
}
const app = () => put('<div id="root"></div>')

describe('what drags the window', () => {
  it('is the banner while there is one, and the bar under it says nothing of dragging', () => {
    root.setAttribute('data-scoped', '')
    root.setAttribute('data-titlebar-covered', '')
    const at = app()
    const banner = put('<div data-titlebar-row data-titlebar-banner></div>', at)
    const bar = put('<header data-titlebar-row><button>x</button></header>', at)
    expect(values(banner, '--app-region')).toEqual(['drag'])
    // Not `none`: said out loud it counts as `no-drag`, and the sticky bar would cut its box out of the banner.
    expect(values(bar, '--app-region')).toEqual([])
    expect(values(bar.firstElementChild!, '--app-region')).toEqual(['no-drag'])
    root.removeAttribute('data-titlebar-covered')
    expect(values(bar, '--app-region')).toEqual(['drag'])
  })

  it('is not cut by what scrolls under the row', () => {
    const at = app()
    for (const slot of ['sidebar-content', 'sidebar-group-content', 'admin-page-content'])
      expect(values(put(`<div data-slot="${slot}"></div>`, at), '--app-region'), slot).toEqual([])
    expect(values(put('<ul role="listbox"></ul>', at), '--app-region')).toEqual([])
  })

  it('is cut by every popup', () => {
    app()
    const popups = [
      'alert-dialog',
      'context-menu',
      'dialog',
      'dropdown-menu',
      'dropdown-menu-sub',
      'popover',
      'sheet',
      'tooltip',
    ]
    for (const name of popups) {
      const el = put(`<div><div data-slot="${name}-content"></div></div>`).firstElementChild!
      expect(values(el, '--app-region'), name).toContain('no-drag')
    }
    const list = put('<div><div role="listbox"></div></div>').firstElementChild!
    expect(values(list, '--app-region')).toContain('no-drag')
  })
})

it('leaves the trail of the administration to the strip, so that the buttons over it stay cut out', () => {
  const at = app()
  const lead = put('<div data-slot="admin-lead" data-titlebar-row><button>x</button></div>', at)
  const trail = put('<header data-slot="admin-topbar" data-titlebar-row><a href="/">x</a></header>', at)
  expect(values(lead.firstElementChild!, '--app-region')).toEqual(['no-drag'])
  expect(values(trail, '--app-region')).toEqual([])
  expect(values(trail.firstElementChild!, '--app-region')).toEqual(['no-drag'])
})

it('starts a dialog that is the whole of a narrow window under the row, however it says so', () => {
  app()
  const narrow = [...sheet.sheet!.cssRules].filter(
    (r): r is CSSMediaRule => r instanceof CSSMediaRule && r.conditionText.includes('639px'),
  )
  const rules = narrow.flatMap((m) => [...m.cssRules] as CSSStyleRule[])
  for (const name of ['max-sm:inset-0', 'max-sm:top-0 max-sm:left-0']) {
    const el = put(`<div data-layer="dialog" class="${name}"></div>`)
    expect(rules.filter((r) => el.matches(r.selectorText)).map((r) => r.style.top)).toEqual(['var(--titlebar-h)'])
  }
})

describe('the room a page without a top bar leaves', () => {
  const inset = (inside: string) => put(`<main data-slot="sidebar-inset">${inside}</main>`, app())

  it('is left once: the administration leaves its own', () => {
    root.setAttribute('data-titlebar-bare', '')
    const room = (el: Element) => [...values(el, 'padding-top'), ...values(el, 'height', '::before')]
    expect(room(inset('<div data-slot="admin-layout"></div>'))).toEqual([])
    document.body.innerHTML = ''
    expect(room(inset('<div data-skeleton="admin-frame"></div>'))).toEqual([])
    document.body.innerHTML = ''
    expect(room(inset('<p>Not found</p>'))).toEqual(['var(--titlebar-h)'])
  })

  it('has a ground, so that what scrolls goes under it', () => {
    root.setAttribute('data-titlebar-bare', '')
    expect(values(inset('<p>Not found</p>'), 'background', '::before')).toEqual(['var(--background)'])
    for (const slot of ['auth-shell', 'view-as-ended', 'tenant-verify'])
      expect(values(put(`<div data-slot="${slot}"></div>`), 'background', '::before'), slot).toEqual([
        'var(--background)',
      ])
  })
})

it('shows a short name of the trail whole until the last step', () => {
  const bar = put('<header data-fold="3"><nav><ol><li><a>x</a></li></ol></nav></header>', app())
  const name = bar.querySelector('li')!
  // (jsdom drops the value itself, which it does not know: the rule is asked for by its text.)
  const rule = css.match(
    /(html\[data-titlebar\] header\[data-fold\]:not[^{]*)\{\s*min-width: calc-size\(max-content/,
  )![1]
  expect(name.matches(rule)).toBe(true)
  bar.setAttribute('data-fold', '4')
  expect(name.matches(rule)).toBe(false)
  expect(values(name, 'min-width')).toEqual(['0px'])
})

it('lets no size in the top bar change by a transition, which its fit would measure halfway', () => {
  const bar = put('<header data-fold="0"><button>x</button></header>', app())
  const [moves] = values(bar.firstElementChild!, 'transition-property')
  expect(moves).toContain('background-color')
  expect(moves).not.toMatch(/all|width|padding|font|gap/)
})

describe('the top bar on its last step', () => {
  const bar = (fold: number) =>
    put(
      `<header data-fold="${fold}"><div data-slot="bar-title"></div><div data-slot="grab-room"></div></header>`,
      app(),
    )

  it('gives up the room to grab first, and then the title, before a button comes under the controls', () => {
    const [title, room] = bar(4).children
    expect(values(title, 'min-width').map(parseFloat)).toEqual([0])
    expect(values(title, 'overflow-x')).toEqual(['clip'])
    // So much more that the title loses nothing, not the part of a pixel that would cut the name in it.
    expect(Number(values(room, 'flex-shrink')[0])).toBeGreaterThan(1e5)
    // (jsdom does not know calc-size.) A short name counts whole in what the title asks for.
    expect(css).toMatch(/> \[data-slot="bar-title"\] \{[^}]*\swidth: calc-size\(max-content, min\(size, 8rem\)\);/)
    expect(values(title, 'flex')).toEqual(['1 1 auto'])
  })

  it('keeps both while there is something left to fold', () => {
    const [title, room] = bar(3).children
    expect(values(title, 'min-width')).toEqual([])
    expect(values(room, 'flex-shrink')).toEqual([])
  })
})

describe('the scrollbar’s column at the right', () => {
  // What @base-ui/react leaves on the two while a modal dialog is open, and while it measures before.
  const lock = (html: string, body: string) => {
    root.setAttribute('style', html)
    document.body.setAttribute('style', body)
  }
  afterEach(() => lock('', ''))

  it('is given to the page while a modal dialog is open, so that what dims the page reaches it', () => {
    root.setAttribute('data-titlebar-end', '')
    expect(values(document.body, 'padding-right')).toEqual([])
    lock('scrollbar-gutter: stable;', 'overflow-y: hidden;')
    expect(values(document.body, 'padding-right')).toEqual([])
    lock('scrollbar-gutter: stable;', 'overflow: hidden;')
    expect(values(document.body, 'padding-right')).toEqual(['12px'])
    expect(css).toMatch(/:has\(> body\[style\*="overflow: hidden"\]\) \{\s*scrollbar-gutter: auto !important;/)
    // Only in a window whose controls are over the page: a browser keeps what it had.
    root.removeAttribute('data-titlebar-end')
    expect(values(document.body, 'padding-right')).toEqual([])
  })

  it('draws the bar’s line as a border, which is rounded as the bar’s own is at every scale', () => {
    const [button] = [...css.matchAll(/::-webkit-scrollbar-button[^{]*\{([^}]*)\}/g)]
    expect(button[1]).toContain('border-bottom: 1px solid var(--titlebar-line)')
    expect(css).not.toContain('linear-gradient')
  })
})
