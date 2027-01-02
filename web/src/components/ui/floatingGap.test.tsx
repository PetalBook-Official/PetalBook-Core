// @vitest-environment jsdom
// @ts-expect-error: a test runs in Node, whose types the app does not load
import { readFileSync } from 'node:fs'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { capsuleOf, edgeRoom, fitOverKeyboard, gapFrom, placedBy } from './floatingGap'

// The room around what floats and around what opens from it (jsdom does no layout: the boxes are said here).

const box = (el: Element, top: number, bottom: number, left = 0, right = 44) =>
  (el.getBoundingClientRect = () =>
    ({ top, bottom, left, right, width: right - left, height: bottom - top }) as DOMRect)

function pointer(coarse: boolean, wide = true) {
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: query.includes('coarse') ? coarse && (!query.includes('width') || wide) : false,
  }))
}

afterEach(() => {
  vi.unstubAllGlobals()
  document.body.innerHTML = ''
})

function inCapsule() {
  document.body.innerHTML = '<div class="bar-group"><button>x</button></div>'
  const button = document.querySelector('button')!
  box(document.querySelector('.bar-group')!, 8, 52)
  box(button, 12, 48)
  return button
}

describe('the room between a button and what it opens', () => {
  it('is 10 px from the capsule or circle of a floating bar, not from the button inside it', () => {
    pointer(true)
    const button = inCapsule()
    expect(gapFrom(button, 'bottom')).toBe(14)
    expect(gapFrom(button, 'top')).toBe(14)
    document.body.innerHTML = '<button class="bar-button">x</button>'
    const alone = document.querySelector('button')!
    box(alone, 8, 52)
    expect(gapFrom(alone, 'bottom')).toBe(10)
  })
  it('is 10 px from the row’s capsules for a bare icon in a top bar', () => {
    pointer(true)
    document.body.innerHTML = '<header data-fold="0"><button>x</button></header>'
    const bare = document.querySelector('button')!
    box(bare, 12, 48)
    expect(gapFrom(bare, 'bottom')).toBe(14)
  })
  it('is 6 px elsewhere, and with a mouse, where no bar floats', () => {
    pointer(false)
    expect(gapFrom(inCapsule(), 'bottom')).toBe(6)
    pointer(true)
    document.body.innerHTML = '<button>x</button>'
    expect(gapFrom(document.querySelector('button'), 'bottom')).toBe(6)
    expect(gapFrom(null, 'bottom')).toBe(6)
  })
  it('keeps what opens as far from the sides of the screen as the bars are', () => {
    pointer(true)
    expect(edgeRoom()).toEqual({ top: 8, bottom: 8, left: 16, right: 16 })
    pointer(true, false)
    expect(edgeRoom().left).toBe(12)
    pointer(false)
    expect(edgeRoom().left).toBe(8)
    // A shell that says what is over the window's edges: the more of the two.
    expect(edgeRoom({ top: 50, right: 5, bottom: 39, left: 5 })).toEqual({ top: 50, bottom: 39, left: 8, right: 8 })
  })
})

describe('what opens from the save state beside a title', () => {
  it('stands by the whole capsule, so that its place does not move with the title', () => {
    pointer(true)
    document.body.innerHTML = '<div data-slot="bar-page-title">A title<button>x</button></div>'
    const button = document.querySelector('button')!
    expect(capsuleOf(button)).toBe(button.parentElement)
    pointer(false)
    expect(capsuleOf(button)).toBe(button)
    expect(capsuleOf(null)).toBeNull()
  })
})

describe('the safe areas', () => {
  it('are kept clear as the bars keep them: the more of the two', () => {
    pointer(true)
    const none = undefined
    expect(edgeRoom(none, { top: 0, right: 62, bottom: 21, left: 62 })).toEqual({
      top: 8,
      bottom: 21,
      left: 62,
      right: 62,
    })
  })
})

describe('the tokens', () => {
  const css = (path: string) => (readFileSync(path, 'utf8') as string).replace(/\/\*[\s\S]*?\*\//g, '')
  it('put a floating bar 16 px from the sides from 360 wide up and 12 px below that', () => {
    const bars = css('src/bars.css')
    expect(bars).toMatch(/:root \{[^}]*--bar-side: 12px;/)
    expect(bars).toMatch(/@media \(pointer: coarse\) and \(width >= 360px\) \{\s*:root \{\s*--bar-side: 16px;/)
    for (const file of ['src/components/layout/topBarStyles.ts', 'src/components/skeletons.tsx'])
      expect(readFileSync(file, 'utf8'), file).toContain('var(--bar-side)')
  })
  it('put a floating bar 8 px from the top where there is no safe area', () => {
    const bars = css('src/bars.css')
    // 44 px of buttons over a line of 1 px, in a row of 61: 8 px over and under. With a safe area the row stays 56.
    expect(bars).toContain('--bar-raise: clamp(0px, calc((1px - var(--app-top)) * 9999), 5px);')
    expect(css('src/index.css')).toContain('--topbar-h: calc(var(--top-row) + var(--app-top) + var(--bar-raise));')
  })
  it('give a popover with words or a button 14 px on a touch screen and 12 with a mouse', () => {
    const index = css('src/index.css')
    expect(index).toMatch(/--popover-pad: 0\.75rem;/)
    expect(index).toMatch(/@media \(pointer: coarse\) \{\s*:root \{\s*--popover-pad: 0\.875rem;/)
    const popover = readFileSync('src/components/ui/popover.tsx', 'utf8')
    expect(popover).toContain('p-(--popover-pad)')
    expect(popover).toContain('gap-2.5')
  })
})

describe('a popover over the keyboard', () => {
  const root = document.documentElement
  afterEach(() => {
    root.removeAttribute('data-keyboard')
    root.removeAttribute('style')
  })
  const open = (top: number, bottom: number) => {
    vi.stubGlobal('innerHeight', 568)
    const at = document.body.appendChild(document.createElement('div'))
    box(at, top, bottom)
    root.setAttribute('data-keyboard', '')
    root.style.setProperty('--keyboard', '253px')
    const stop = fitOverKeyboard(at)
    const moved = at.style.translate
    stop()
    return moved
  }
  it('is moved up from behind it, into the top where it is too high, and stays where it is in view', () => {
    expect(open(98, 376)).toBe('0px -69px')
    expect(open(200, 510)).toBe('0px -192px')
    expect(open(-40, 200)).toBe('0px 48px')
    expect(open(20, 300)).toBe('')
  })
})

describe('what opens from a bar that stays while the page scrolls', () => {
  it('stays with it, and from a button of the page it goes with the page', () => {
    for (const [position, method] of [
      ['sticky', 'fixed'],
      ['fixed', 'fixed'],
      ['relative', 'absolute'],
    ]) {
      document.body.innerHTML = `<div style="position:${position}"><span><button>x</button></span></div>`
      expect(placedBy(document.querySelector('button'))).toBe(method)
    }
    expect(placedBy(null)).toBe('absolute')
  })
})
