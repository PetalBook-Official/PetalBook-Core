import { afterEach, describe, expect, it, vi } from 'vitest'
import { defaultOpen, rememberSidebar, sidebarOpenAt } from './sidebarMemory'

function memory(initial: Record<string, string> = {}) {
  const data = { ...initial }
  return {
    data,
    getItem: (k: string) => data[k] ?? null,
    setItem: (k: string, v: string) => void (data[k] = v),
  }
}

describe('the sidebar beside the page', () => {
  it('starts collapsed on a tablet and open on a desktop', () => {
    const m = memory()
    expect(defaultOpen('tablet')).toBe(false)
    expect(sidebarOpenAt('tablet', m)).toBe(false)
    expect(sidebarOpenAt('desktop', m)).toBe(true)
  })

  it('is a drawer on a phone that starts shut and is never remembered', () => {
    const m = memory()
    rememberSidebar('phone', true, m)
    expect(m.data).toEqual({})
    expect(sidebarOpenAt('phone', m)).toBe(false)
  })

  it('keeps a choice for its own width class only', () => {
    const m = memory()
    rememberSidebar('tablet', true, m)
    expect(sidebarOpenAt('tablet', m)).toBe(true)
    expect(sidebarOpenAt('desktop', m)).toBe(true)
    rememberSidebar('desktop', false, m)
    expect(sidebarOpenAt('desktop', m)).toBe(false)
    // The tablet's choice is still its own.
    expect(sidebarOpenAt('tablet', m)).toBe(true)
  })

  it('ignores what it cannot read and falls back to the default', () => {
    expect(sidebarOpenAt('tablet', memory({ 'pb.sidebar.tablet': 'yes' }))).toBe(false)
    expect(sidebarOpenAt('desktop', null)).toBe(true)
    const broken = {
      getItem: () => {
        throw new Error('blocked')
      },
    }
    expect(sidebarOpenAt('desktop', broken)).toBe(true)
    expect(() =>
      rememberSidebar('desktop', false, {
        setItem: () => {
          throw new Error('full')
        },
      }),
    ).not.toThrow()
  })
})

describe('the sidebar on a touch screen', () => {
  afterEach(() => vi.unstubAllGlobals())
  const touch = (width: number, height: number) =>
    vi.stubGlobal('window', {
      matchMedia: (q: string) => ({
        matches:
          width >= Number(/min-width: (\d+)px/.exec(q)?.[1] ?? 0) &&
          height <= Number(/max-height: (\d+)px/.exec(q)?.[1] ?? Infinity),
      }),
    })

  it.each([
    ['tablet', 951, 669, true],
    ['tablet', 900, 481, true],
    ['tablet', 899, 1200, false],
    ['tablet', 956, 440, false],
    ['tablet', 900, 480, false],
    ['desktop', 1180, 820, true],
    ['phone', 466, 678, false],
  ] as const)('at first, a %s of %i by %i: open %s', (cls, width, height, open) => {
    touch(width, height)
    expect(defaultOpen(cls)).toBe(open)
    expect(sidebarOpenAt(cls, memory())).toBe(open)
  })

  it('is as the person left it', () => {
    touch(951, 669)
    expect(sidebarOpenAt('tablet', memory({ 'pb.sidebar.tablet': '0' }))).toBe(false)
    touch(800, 1200)
    expect(sidebarOpenAt('tablet', memory({ 'pb.sidebar.tablet': '1' }))).toBe(true)
  })
})
