// @vitest-environment jsdom
// @ts-expect-error: a test runs in Node, whose types the app does not load
import { readFileSync } from 'node:fs'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { exitGhostSwitch } from '@/components/ui/exitGhost'
import { MS } from '@/lib/motion'
import { below, reheight } from './topRowMotion'

// The row above the app, and what stands under it. jsdom lays nothing out: the heights are given.

let played: { el: Element; frames: Keyframe[]; ms: number }[] = []
let height = 52
let bar: HTMLElement
let page: HTMLElement
const set = (px: number) => () => void (height = px)

beforeAll(() => {
  exitGhostSwitch.off = false
  Object.assign(Element.prototype, {
    animate(this: Element, frames: Keyframe[], { duration }: KeyframeAnimationOptions) {
      played.push({ el: this, frames, ms: Number(duration) })
      return {}
    },
  })
})
afterAll(() => {
  exitGhostSwitch.off = true
  delete (Element.prototype as { animate?: unknown }).animate
})
beforeEach(() => {
  played = []
  height = 52
  vi.stubGlobal('matchMedia', () => ({ matches: false }))
  document.body.innerHTML = `
    <div data-top-row=""></div>
    <div data-slot="sidebar-inset"><header class="bar-strip"></header></div>
    <div data-slot="auth-shell"></div>`
  bar = document.querySelector('[data-top-row]')!
  page = document.querySelector('header')!
  Object.defineProperty(bar, 'offsetHeight', { get: () => height })
  page.getBoundingClientRect = () => new DOMRect(0, height, 100, 56)
})
afterEach(() => vi.unstubAllGlobals())

describe('a row that gets another height', () => {
  it('goes there together with what is under it', () => {
    reheight(bar, set(60))
    const of = (el: Element) => played.find((p) => p.el === el)
    expect(of(bar)).toMatchObject({ ms: MS.base, frames: [{ height: '52px' }, { height: '60px' }] })
    expect(of(page)).toMatchObject({ ms: MS.base, frames: [{ transform: 'translateY(-8px)' }, {}] })
  })
  it('stays still where nothing moves: the first height, while it is not shown', () => {
    page.getBoundingClientRect = () => new DOMRect(0, 0, 100, 56)
    reheight(bar, set(60))
    expect(height).toBe(60)
    expect(played).toEqual([])
  })
  it('leaves the motion it comes with alone', () => {
    Object.assign(bar, { getAnimations: () => [{ playState: 'running' }] })
    reheight(bar, set(60))
    expect(height).toBe(60)
    expect(played).toEqual([])
  })
})

describe('the pages around the app', () => {
  it('move with the row', () => {
    expect(below()).toContain(document.querySelector('[data-slot="auth-shell"]'))
  })
  it('move by what is under their bar, where that is inside them (the shell of an editor)', () => {
    const inset = document.querySelector('[data-slot="sidebar-inset"]')!
    inset.innerHTML =
      '<div id="shell"><header class="bar-strip"></header><div id="text"></div>' +
      '<div style="overflow-y: auto"><p id="scrolled"></p></div></div>'
    const ids = below().map((el) => el.id)
    expect(ids).toEqual(expect.arrayContaining(['text', 'scrolled']))
    expect(ids).not.toContain('shell')
  })
  it('begin under it', () => {
    const css: string = readFileSync('src/edges.css', 'utf8')
    const tops = [...css.matchAll(/([^{}]*\[data-slot="auth-shell"\][^{}]*)\{[^{}]*border-top-width: ([^;]+);/g)]
    expect(tops.map((m) => m[2])).toEqual([
      'max(var(--safe-top), var(--app-top))',
      'max(var(--layer-top), var(--app-top))',
    ])
    // Where the row is, that is its height (--banner-h, and the second row's).
    expect(css).toMatch(
      /\[data-announcing\][^{}]*\{[^{}]*--app-top: calc\(var\(--viewas-h\) \+ var\(--under-banner\)\)/,
    )
  })
})
