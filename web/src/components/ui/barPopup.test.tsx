// @vitest-environment jsdom
// @ts-expect-error: a test runs in Node, whose types the app does not load
import { readFileSync } from 'node:fs'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { fitUnderBar, gapFrom } from './floatingGap'

// What opens from the top bar stands under it and takes the height that is left there (jsdom does no layout: the boxes
// are said here).

const box = (el: Element, top: number, bottom: number) =>
  (el.getBoundingClientRect = () => ({ top, bottom, left: 0, right: 44, width: 44, height: bottom - top }) as DOMRect)

function view(height: number, coarse = true) {
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: coarse && query.includes('coarse') }))
  vi.stubGlobal('innerHeight', height)
}

function bar(editBar: boolean) {
  document.body.innerHTML =
    '<header data-fold="0"><div class="bar-group"><button>x</button></div></header>' +
    (editBar ? '<div class="bar-capsule"></div>' : '') +
    '<div id="positioner"></div>'
  box(document.querySelector('.bar-group')!, 8, 52)
  box(document.querySelector('button')!, 12, 48)
  if (editBar) box(document.querySelector('.bar-capsule')!, 65, 101)
  return { button: document.querySelector('button')!, at: document.getElementById('positioner')! }
}

afterEach(() => {
  vi.unstubAllGlobals()
  document.documentElement.removeAttribute('style')
  document.body.innerHTML = ''
})

describe('what opens from the top bar', () => {
  it('stands under the edit bar where that stands below the bar', () => {
    view(440)
    // 10 under the capsule of the bar, as before.
    expect(gapFrom(bar(false).button, 'bottom')).toBe(14)
    // 10 under the edit bar: 101 + 10 - 48.
    expect(gapFrom(bar(true).button, 'bottom')).toBe(63)
  })
  it('takes the height that is left under it', () => {
    view(440)
    const { button, at } = bar(false)
    fitUnderBar(at, button)
    // 440, less 48 + 14 above and 8 below.
    expect(at.style.getPropertyValue('--bar-room')).toBe('370px')
    expect(at.hasAttribute('data-bar-sheet')).toBe(false)
  })
  it('is a sheet from the bottom where less than 160 px is left', () => {
    view(440)
    document.documentElement.style.setProperty('--keyboard', '220px')
    const { button, at } = bar(true)
    fitUnderBar(at, button)
    expect(at.hasAttribute('data-bar-sheet')).toBe(true)
    // The part in view, less a little at the top.
    expect(at.style.getPropertyValue('--bar-room')).toBe('204px')
  })
  it('leaves what opens elsewhere as it was', () => {
    view(440)
    document.body.innerHTML = '<button>x</button><div></div>'
    const at = document.querySelector('div')!
    fitUnderBar(at, document.querySelector('button'))
    expect(at.getAttributeNames()).toEqual([])
  })
  it('keeps the height and the sheet by one rule', () => {
    const css = (readFileSync('src/edges.css', 'utf8') as string).replace(/\/\*[\s\S]*?\*\//g, '')
    expect(css).toContain('max-height: min(32rem, var(--bar-room)) !important;')
    expect(css).toContain('[data-bar-sheet]')
  })
})

describe('a sheet made of rows', () => {
  it('has its icons 16 px from the side, the row’s highlight 8', () => {
    const menu = readFileSync('src/components/ui/action-menu.tsx', 'utf8') as string
    // 8 px around the list and 8 in the row.
    expect(menu).toContain("phone ? 'px-2' : 'px-1'")
    expect(menu).toContain("phone ? 'px-4' : 'px-3'")
    const css = (readFileSync('src/edges.css', 'utf8') as string).replace(/\s+/g, ' ')
    expect(css).toContain('[data-bar-sheet] [data-slot="action-menu"] [role="listbox"] { padding-inline: 0.5rem; }')
    expect(css).toContain('[data-bar-sheet] > [data-slot="dropdown-menu-content"] { padding-inline: 0.5rem; }')
  })
})
