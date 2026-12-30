import { describe, expect, it } from 'vitest'
import { barsOf } from './barsOf'

// jsdom lays nothing out: a block stands where the test says.
function block(kind: string, top: number, height: number, ...inside: HTMLElement[]) {
  const el = document.createElement('div')
  el.dataset.diff = kind
  Object.defineProperties(el, { offsetTop: { value: top }, offsetHeight: { value: height } })
  el.append(...inside)
  return el
}
function lines(...blocks: HTMLElement[]) {
  const root = document.createElement('div')
  root.append(...blocks)
  return barsOf(root, null).map((b) => [b.kind, b.top, b.top + b.height])
}

describe('barsOf', () => {
  it('leaves a space between the lines of blocks that touch, however they are rounded', () => {
    // Rows, a heading, paragraphs and code, one right under the other: the second begins a pixel too high.
    const at = [
      [0, 41],
      [40, 40],
      [80, 27],
      [107, 21],
      [128, 200],
    ]
    const drawn = lines(...at.map(([top, height], i) => block(i % 2 ? 'ins' : 'fmt', top, height)))
    expect(drawn).toHaveLength(at.length)
    drawn.forEach(([, top, end], i) => {
      expect(Number(end) - Number(top)).toBeGreaterThanOrEqual(12)
      if (i > 0) expect(Number(top) - Number(drawn[i - 1][2])).toBeGreaterThanOrEqual(4)
    })
  })

  it('makes room in the line of a block for the one of a block in it', () => {
    expect(lines(block('ins', 0, 200, block('fmt', 80, 40)))).toEqual([
      ['ins', 3, 77],
      ['ins', 123, 197],
      ['fmt', 83, 117],
    ])
    // Nothing is left beside it that would be worth a line.
    expect(lines(block('ins', 0, 60, block('fmt', 5, 50)))).toEqual([['fmt', 8, 52]])
    // Changed in the same way it is one.
    expect(lines(block('ins', 0, 60, block('ins', 5, 50)))).toEqual([['ins', 3, 57]])
  })
})
