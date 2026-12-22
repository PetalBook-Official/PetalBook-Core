import { expect } from 'vitest'

// What the shared controls promise on a touch screen (jsdom has no layout, so a test reads the classes that do it).
// A compact control keeps the look it has for a mouse and carries the touch-hit utility (index.css), an invisible box that
// makes its tap area 44 px; a row is 44 px tall itself, a field is 36 px (like a default button beside it).

const HIT = /(^|\s)touch-hit(-y)?(\s|$)/
// A control drawn 44 px (or 48) big under a touch variant: any variant prefix (pointer-coarse, max-md, max-lg ...), any of
// the spellings of the size. The guard test scans the sources with the same pattern.
export const BIG_PATTERN =
  '(?:[\\w-]+:)*(?:pointer-coarse|phone|max-\\w+):-?(?:min-h|min-w|h|w|size)-(?:11|12|row|\\[44px\\]|\\[2\\.75rem\\])(?![\\w.-])'
const BIG = new RegExp(`(^|\\s)${BIG_PATTERN}`)

const cls = (el: Element | null | undefined) => el?.getAttribute('class') ?? ''

export const hasHit = (el: Element | null | undefined) => HIT.test(cls(el))
export const isBig = (el: Element | null | undefined) => BIG.test(cls(el))

// A compact control: it has the tap box and does not draw itself 44 px big on a touch screen.
export function expectCompactHit(el: Element | null | undefined, msg?: string) {
  expect(el, msg).toBeTruthy()
  expect(hasHit(el), `${msg ?? ''} needs touch-hit: ${cls(el)}`).toBe(true)
  expect(isBig(el), `${msg ?? ''} must not be 44 px big: ${cls(el)}`).toBe(false)
}

// A control that is a finger's size one way or the other: the tap box, or (a row, a field) 44 px by its own size.
export function expectTapArea(el: Element | null | undefined, msg?: string) {
  expect(el, msg).toBeTruthy()
  expect(hasHit(el) || isBig(el), `${msg ?? ''} has no tap area: ${cls(el)}`).toBe(true)
}
