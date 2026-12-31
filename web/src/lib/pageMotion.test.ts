// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest'

// Which way a page comes in. Every test has the module anew: it remembers how each entry was come to.

type Motion = typeof import('./pageMotion')
let m: Motion
let ownStep: () => void
let now = 0
beforeEach(async () => {
  vi.restoreAllMocks()
  vi.resetModules()
  now = 0
  vi.spyOn(performance, 'now').mockImplementation(() => (now += 2000))
  ownStep = (await import('./swiped')).ownStep
  m = await import('./pageMotion')
  m.stepTo('POP', false, 0)
})
// A step in the history, and what the browser says of it.
const pop = (idx: number, drawn: boolean | null = false) => {
  window.dispatchEvent(
    Object.assign(new PopStateEvent('popstate'), drawn === null ? {} : { hasUAVisualTransition: drawn }),
  )
  return m.stepTo('POP', false, idx)
}

describe('the way of a page', () => {
  it('is deeper for one that is opened, and back for one that is come back to', () => {
    expect(m.stepTo('PUSH', false, 1)).toBe('deeper')
    expect(m.stepTo('PUSH', false, 2)).toBe('deeper')
    expect(pop(1)).toBe('back')
    expect(pop(2)).toBe('deeper')
    expect(pop(0)).toBe('back')
  })

  it('is level between the places of the bar, there and back', () => {
    vi.spyOn(performance, 'now').mockImplementation(() => (now += 1))
    m.goLevel()
    expect(m.stepTo('PUSH', false, 1)).toBe('level')
    expect(m.stepTo('PUSH', false, 2)).toBe('deeper')
    expect(pop(1)).toBe('back')
    expect(pop(0)).toBe('level')
    expect(pop(1)).toBe('level')
  })

  it('is back for a new entry that leads out, and deeper where that is taken back', () => {
    vi.spyOn(performance, 'now').mockImplementation(() => (now += 1))
    expect(m.stepTo('PUSH', false, 1)).toBe('deeper')
    m.goUp()
    expect(m.stepTo('PUSH', false, 2)).toBe('back')
    expect(pop(1)).toBe('deeper')
    expect(pop(2)).toBe('back')
    expect(pop(1)).toBe('deeper')
    expect(pop(0)).toBe('back')
  })

  it('is back past the tabs of a page', () => {
    vi.spyOn(performance, 'now').mockImplementation(() => (now += 1))
    m.stepTo('PUSH', false, 1)
    m.goLevel()
    expect(m.stepTo('PUSH', false, 2)).toBe('level')
    expect(pop(0)).toBe('back')
    expect(pop(2)).toBe('deeper')
  })

  it('is deeper for what is pressed after a press in the sidebar that led nowhere', () => {
    vi.spyOn(performance, 'now').mockImplementation(() => (now += 1))
    m.goLevel()
    window.dispatchEvent(new Event('pointerdown'))
    expect(m.stepTo('PUSH', false, 1)).toBe('deeper')
    expect(pop(0)).toBe('back')
  })

  it('is back where Back takes the page’s place, and level for any other that does', () => {
    m.stepTo('PUSH', false, 1)
    expect(m.stepTo('REPLACE', true, 1)).toBe('back')
    expect(m.stepTo('REPLACE', false, 1)).toBe('level')
  })

  it('is none where the browser has drawn it, and level where it does not say', () => {
    m.stepTo('PUSH', false, 1)
    expect(pop(0, true)).toBe('none')
    expect(pop(1, false)).toBe('deeper')
    if (!('hasUAVisualTransition' in PopStateEvent.prototype)) expect(pop(0, null)).toBe('level')
  })

  it('is known where the app asked for the step, in any browser', () => {
    vi.spyOn(performance, 'now').mockImplementation(() => (now += 1))
    m.stepTo('PUSH', false, 1)
    ownStep()
    expect(pop(0, null)).toBe('back')
  })
})
