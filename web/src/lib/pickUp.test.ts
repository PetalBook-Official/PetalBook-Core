import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { installDomShims } from '@/testing/harness'
import { touch, wait } from '@/testing/drag'
import { pickable, pressing, scrollNear, type Held } from './pickUp'

installDomShims()

let held: Held & { [K in keyof Held]: ReturnType<typeof vi.fn> }
let lift: ReturnType<typeof vi.fn>
let off: () => void
const row = () => document.querySelector<HTMLElement>('#row')!
const link = () => document.querySelector<HTMLElement>('#row a')!

function make(handle = false) {
  document.body.innerHTML = '<ul><li id="row"><a href="/x"><i>Name</i></a><button>Star</button></li></ul>'
  held = { frame: vi.fn(), drop: vi.fn(), cancel: vi.fn() } as typeof held
  lift = vi.fn(() => held)
  off = pickable(row(), () => ({ lift: lift as never, handle }))
}
beforeEach(() => make())
afterEach(() => {
  window.dispatchEvent(new Event('blur'))
  off()
})

const mouse = (el: EventTarget, type: string, x: number, y: number, more: object = {}) => {
  const e = new MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y, ...more })
  Object.assign(e, { pointerType: 'mouse', isPrimary: true })
  el.dispatchEvent(e)
  return e
}
const key = (k: string) => {
  const e = new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true })
  window.dispatchEvent(e)
  return e
}

describe('a mouse', () => {
  it('picks up once it has moved a few pixels, and the click that ends it opens nothing', () => {
    const opened = vi.fn((e: Event) => e.preventDefault())
    row().addEventListener('click', opened)
    mouse(link(), 'pointerdown', 10, 10)
    mouse(window, 'pointermove', 12, 12)
    expect(lift).not.toHaveBeenCalled()
    mouse(window, 'pointermove', 10, 18)
    expect(lift).toHaveBeenCalledWith(10, 10, { finger: false, within: null })
    expect(document.documentElement.hasAttribute('data-picking')).toBe(true)
    mouse(window, 'pointerup', 10, 60)
    expect(held.drop).toHaveBeenCalledWith(10, 18)
    mouse(link(), 'click', 10, 60)
    expect(opened).not.toHaveBeenCalled()
    expect(document.documentElement.hasAttribute('data-picking')).toBe(false)
  })

  it('without having moved is a click', () => {
    const opened = vi.fn((e: Event) => e.preventDefault())
    row().addEventListener('click', opened)
    mouse(link(), 'pointerdown', 10, 10)
    mouse(window, 'pointerup', 10, 10)
    mouse(link(), 'click', 10, 10)
    expect(opened).toHaveBeenCalledOnce()
    expect(lift).not.toHaveBeenCalled()
  })

  it('does not start on a button in the row, nor with another button or Control', () => {
    for (const [el, more] of [
      [row().querySelector('button')!, {}],
      [link(), { button: 2 }],
      [link(), { ctrlKey: true }],
    ] as const) {
      mouse(el, 'pointerdown', 10, 10, more)
      mouse(window, 'pointermove', 10, 40)
      mouse(window, 'pointerup', 10, 40)
    }
    expect(lift).not.toHaveBeenCalled()
  })

  it('never lets the system drag the link', () => {
    mouse(link(), 'pointerdown', 10, 10)
    const e = new Event('dragstart', { bubbles: true, cancelable: true })
    link().dispatchEvent(e)
    expect(e.defaultPrevented).toBe(true)
  })

  it('puts back on Escape, which nothing else hears, and on leaving the window', () => {
    const other = vi.fn()
    document.addEventListener('keydown', other)
    mouse(link(), 'pointerdown', 10, 10)
    mouse(window, 'pointermove', 10, 40)
    expect(key('Escape').defaultPrevented).toBe(true)
    expect(held.cancel).toHaveBeenCalledOnce()
    mouse(window, 'pointermove', 10, 80)
    mouse(window, 'pointerup', 10, 80)
    expect(lift).toHaveBeenCalledOnce()
    expect(held.drop).not.toHaveBeenCalled()
    expect(other).not.toHaveBeenCalled()
    document.removeEventListener('keydown', other)
    mouse(link(), 'pointerdown', 10, 10)
    mouse(window, 'pointermove', 10, 40)
    window.dispatchEvent(new Event('blur'))
    expect(held.cancel).toHaveBeenCalledTimes(2)
  })
})

describe('a finger', () => {
  it('that moves at once scrolls', async () => {
    await touch(link(), 'touchstart')
    expect(pressing()).toBe(true)
    expect((await touch(link(), 'touchmove', 5, 40)).defaultPrevented).toBe(false)
    expect(pressing()).toBe(false)
    await wait(350)
    expect(lift).not.toHaveBeenCalled()
  })

  it('that rested picks up; from then on the page does not scroll, and no click comes', async () => {
    await touch(link(), 'touchstart')
    await wait(350)
    expect(lift).toHaveBeenCalledWith(5, 5, { finger: true, within: null })
    expect((await touch(link(), 'touchmove', 5, 60)).defaultPrevented).toBe(true)
    const end = await touch(link(), 'touchend')
    expect(end.defaultPrevented).toBe(true)
    expect(held.drop).toHaveBeenCalledWith(5, 60)
  })

  it('let go where it rested puts back and asks for the menu there', async () => {
    const menu = vi.fn()
    row().addEventListener('contextmenu', menu)
    await touch(link(), 'touchstart', 7, 9)
    await wait(350)
    await touch(link(), 'touchend')
    expect(held.cancel).toHaveBeenCalledOnce()
    expect(held.drop).not.toHaveBeenCalled()
    expect(menu.mock.calls[0]![0]).toMatchObject({ clientX: 7, clientY: 9 })
  })

  it('on a handle picks up at once and asks for no menu', async () => {
    off()
    make(true)
    const menu = vi.fn()
    row().addEventListener('contextmenu', menu)
    await touch(link(), 'touchstart')
    expect((await touch(link(), 'touchmove', 5, 12)).defaultPrevented).toBe(true)
    expect(lift).toHaveBeenCalledOnce()
    await touch(link(), 'touchend')
    expect(held.drop).toHaveBeenCalled()
    expect(menu).not.toHaveBeenCalled()
  })

  it('put back by a second one', async () => {
    await touch(link(), 'touchstart')
    await wait(350)
    await touch(document.body, 'touchstart', 90, 90)
    expect(held.cancel).toHaveBeenCalledOnce()
  })
})

it('a source inside another is given to the outer one', () => {
  const outer = vi.fn(() => held)
  const list = document.querySelector('ul')!
  const more = pickable(list, () => ({ lift: outer }))
  mouse(link(), 'pointerdown', 10, 10)
  mouse(window, 'pointermove', 10, 40)
  expect(lift).not.toHaveBeenCalled()
  expect(outer).toHaveBeenCalledWith(10, 10, { finger: false, within: expect.objectContaining({ lift }) })
  more()
})

it('scrolls the innermost list that has room, by how near the pointer is to its edge', () => {
  const box = (scrollHeight: number, scrollTop: number) => {
    const el = document.createElement('div')
    Object.defineProperties(el, { scrollHeight: { value: scrollHeight }, clientHeight: { value: 400 } })
    el.getBoundingClientRect = () => ({ left: 0, right: 100, top: 0, bottom: 400 }) as DOMRect
    el.scrollTop = scrollTop
    return el
  }
  const [full, room] = [box(800, 400), box(800, 100)]
  scrollNear([full, room], 50, 200)
  expect([full.scrollTop, room.scrollTop]).toEqual([400, 100])
  scrollNear([full, room], 50, 395)
  expect(full.scrollTop).toBe(400)
  expect(room.scrollTop).toBeGreaterThan(100)
  const slow = room.scrollTop
  scrollNear([room], 50, 350)
  expect(room.scrollTop - slow).toBeLessThan(slow - 100)
})
