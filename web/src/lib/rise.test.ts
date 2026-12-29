// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { holdsDown } from './rise'

// The frames of a phone, by hand: each is told when it comes.
let frames: FrameRequestCallback[] = []
let now = 0
const frame = (after: number) => {
  now += after
  const due = frames
  frames = []
  for (const f of due) f(now)
}
beforeEach(() => {
  frames = []
  now = 0
  vi.spyOn(performance, 'now').mockImplementation(() => now)
  vi.stubGlobal('requestAnimationFrame', (f: FrameRequestCallback) => frames.push(f))
  vi.stubGlobal('cancelAnimationFrame', () => (frames = []))
})
afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

it('keeps a sheet under the edge while it is laid out and drawn, and lets it go when frames follow each other', () => {
  const sheet = document.createElement('div')
  holdsDown(sheet)
  const down = () => sheet.style.getPropertyValue('translate')
  expect(down()).toBe('0 var(--sunk)')
  frame(16)
  frame(130) // The first picture of it.
  expect(down()).toBe('0 var(--sunk)')
  frame(17)
  expect(down()).toBe('')
})

it('does not wait for a phone that stays busy, nor for a sheet that is gone', () => {
  const sheet = document.createElement('div')
  holdsDown(sheet)
  frame(90)
  frame(120)
  expect(sheet.style.translate).toBe('')
  holdsDown(sheet)()
  expect(sheet.style.translate).toBe('')
  expect(frames).toEqual([])
})
