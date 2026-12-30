import { describe, expect, it } from 'vitest'
import { boxOf, layOut } from '@/testing/drag'
import { installDomShims } from '@/testing/harness'
import { SortLine } from './sortLine'

installDomShims()

function list(n: number) {
  const ul = document.createElement('ul')
  const items = Array.from({ length: n }, () => ul.appendChild(document.createElement('li')))
  boxOf(ul, { x: 0, y: 0, w: 200, h: 400 })
  return { ul, items }
}
const moved = (items: HTMLElement[]) => items.map((el) => el.style.transform)

describe('the places of a list while one of it is carried', () => {
  it('down a column: those between make way by its height, and go back', () => {
    const { ul, items } = list(4)
    layOut(items)
    const line = new SortLine(ul, items, 0)
    expect(line.axis).toBe('y')
    expect(line.near({ x: 0, y: 85 })).toBe(2)
    line.show(2)
    expect(moved(items)).toEqual(['', 'translate3d(0px, -40px, 0px)', 'translate3d(0px, -40px, 0px)', ''])
    line.show(1)
    expect(moved(items)).toEqual(['', 'translate3d(0px, -40px, 0px)', '', ''])
    line.clear()
    expect(moved(items)).toEqual(['', '', '', ''])
  })

  it('rows of unequal height: it stands right after those before it', () => {
    const { ul, items } = list(3)
    boxOf(items[0]!, { x: 0, y: 0, w: 200, h: 20 })
    boxOf(items[1]!, { x: 0, y: 24, w: 200, h: 60 })
    boxOf(items[2]!, { x: 0, y: 88, w: 200, h: 20 })
    const line = new SortLine(ul, items, 0)
    expect([0, 1, 2].map((i) => line.place(i).y)).toEqual([0, 64, 88])
  })

  it('across a row', () => {
    const { ul, items } = list(3)
    layOut(items, { across: true })
    const line = new SortLine(ul, items, 2)
    expect(line.axis).toBe('x')
    line.show(line.near({ x: 10, y: 0 }))
    expect(moved(items)).toEqual(['translate3d(200px, 0px, 0px)', 'translate3d(200px, 0px, 0px)', ''])
  })

  it('in two columns every one goes to the place of its neighbor', () => {
    const { ul, items } = list(4)
    items.forEach((el, i) => boxOf(el, { x: (i % 2) * 200, y: Math.floor(i / 2) * 40, w: 200, h: 40 }))
    const line = new SortLine(ul, items, 0)
    expect(line.axis).toBe('grid')
    line.show(line.near({ x: 190, y: 42 }))
    expect(moved(items)).toEqual([
      '',
      'translate3d(-200px, 0px, 0px)',
      'translate3d(200px, -40px, 0px)',
      'translate3d(-200px, 0px, 0px)',
    ])
  })

  it('one of another list finds room among them', () => {
    const { ul, items } = list(2)
    layOut(items)
    const line = new SortLine(ul, items, -1, { w: 200, h: 100 })
    line.show(1)
    expect(moved(items)).toEqual(['', 'translate3d(0px, 100px, 0px)'])
    line.show(null)
    expect(moved(items)).toEqual(['', ''])
  })
})
