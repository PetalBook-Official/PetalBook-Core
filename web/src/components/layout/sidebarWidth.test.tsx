// @vitest-environment jsdom
import { act } from 'react'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { click, installDomShims, settle } from '@/testing/harness'
import { inLine, recordMotion } from '@/testing/motion'
import { openApp, setWidth, type PhoneApp } from '@/testing/phoneApp'

// The sidebar beside the page as the window crosses the width at which it starts shut: the page is at its new width in
// one step and the sidebar alone slides. A room that shrank as well would make the page, for a moment, narrower than it
// is before or after, and what goes by its width would change and change back.

beforeAll(installDomShims)
const motion = recordMotion()
let app: PhoneApp | undefined
beforeEach(() => localStorage.clear())
afterEach(async () => {
  await app?.close()
  app = undefined
})

const slot = (name: string) => document.querySelector<HTMLElement>(`[data-slot="${name}"]`)!
const played = (name: string) => motion.all().filter((p) => p.el.dataset.slot === name)
const sidebar = () => slot('sidebar').dataset.state

async function open(width: number, coarse = false) {
  app = await openApp((fx) => `/s/${fx.data.spaces[0]!.info.id}/`, { width, coarse })
  await settle(() => !!document.querySelector('[data-slot="home"]'), 'home')
  motion.start(inLine())
}

describe('the sidebar as the window changes its width', () => {
  it('slides alone as the window shuts it and as it opens it', async () => {
    await open(1200)
    expect(sidebar()).toBe('expanded')
    await act(async () => setWidth(900))
    expect(sidebar()).toBe('collapsed')
    expect(played('sidebar-gap')).toHaveLength(0)
    expect(played('sidebar-container')).toHaveLength(1)
    // Over the page, and under its bar, for as long as it is on the way.
    expect(played('sidebar-container')[0]!.frames.map((f) => f.zIndex)).toEqual([25, 25])
    motion.clear()
    await act(async () => setWidth(1200))
    expect(sidebar()).toBe('expanded')
    expect(played('sidebar-gap')).toHaveLength(0)
    expect(played('sidebar-container')).toHaveLength(1)
  })

  it('slides alone on a touch screen that is turned: its button and the name of the page are in place at once', async () => {
    await open(1200, true)
    expect(sidebar()).toBe('expanded')
    await act(async () => setWidth(800))
    expect(sidebar()).toBe('collapsed')
    expect(played('sidebar-container')).toHaveLength(1)
    for (const name of ['sidebar-gap', 'sidebar-trigger', 'bar-name', 'bar-back']) expect(played(name)).toHaveLength(0)
  })

  // On the way the panel has a translation of the motion before, and already the place of the new state.
  it('turns round on the way from where it is', async () => {
    await open(1200)
    const wide = () => slot('sidebar-container').getBoundingClientRect().width
    const look = window.getComputedStyle
    const onTheWay = (el: Element, x: number) =>
      vi.spyOn(window, 'getComputedStyle').mockImplementation((e, p) => {
        const style = look(e, p)
        if (e !== el) return style
        return new Proxy(style, {
          get: (of, key) => {
            if (key === 'translate') return `${x}px`
            const value: unknown = Reflect.get(of, key, of)
            return typeof value === 'function' ? (value.bind(of) as unknown) : value
          },
        })
      })
    await act(async () => setWidth(900))
    expect(played('sidebar-container')[0]!.frames[0]!.translate).toBe(`${wide()}px 0`)
    motion.clear()
    // Shutting, it is 40 px from out of sight.
    const spy = onTheWay(slot('sidebar-container'), 40)
    await act(async () => setWidth(1200))
    spy.mockRestore()
    expect(played('sidebar-container')[0]!.frames[0]!.translate).toBe(`${40 - wide()}px 0`)
  })

  it('takes the page with it when its button is pressed, also after the window has changed', async () => {
    await open(1200)
    await act(async () => setWidth(900))
    motion.clear()
    await click(slot('sidebar-trigger'))
    expect(sidebar()).toBe('expanded')
    expect(played('sidebar-gap')).toHaveLength(1)
    expect(played('sidebar-container')).toHaveLength(1)
  })

  // Less motion makes every transition take a moment (index.css): a room with one stands a frame at its old width.
  it('has no transition of the stylesheet on its room or itself', async () => {
    await open(1200)
    for (const name of ['sidebar-gap', 'sidebar-container']) expect(slot(name).classList).toContain('transition-none')
  })
})
