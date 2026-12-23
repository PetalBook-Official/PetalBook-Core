import { describe, expect, it } from 'vitest'
import { barPlace, TOP_MIN_HEIGHT } from './barPlace'

// Where the editing bar is, from the size of the window and the keyboard.

const at = (width: number, height: number, touch: boolean, keyboard: boolean, editing = true, settled = false) =>
  barPlace({
    narrow: width < 768,
    touch: touch && width < 768,
    tall: height >= TOP_MIN_HEIGHT,
    keyboard,
    editing,
    settled,
  })

describe('where the editing bar is', () => {
  it.each([
    // A window of 768 by 600 or more has it at the top, keyboard or not.
    [768, 600, true, true, 'top'],
    [1280, 800, true, true, 'top'],
    [834, 1112, true, false, 'top'],
    // Narrower or lower, it is above the keyboard while there is one.
    [767, 800, true, true, 'keyboard'],
    [1000, 599, true, true, 'keyboard'],
    [914, 411, true, true, 'keyboard'],
    [375, 800, true, true, 'keyboard'],
    // Without one, a low window has it at the top again.
    [914, 411, true, false, 'top'],
    // A window of a computer made narrow keeps it at the top.
    [500, 800, false, false, 'top'],
    // A narrow touch window has none at the top.
    [600, 800, true, false, 'none'],
  ])('%i by %i, touch %s, keyboard %s: %s', (width, height, touch, keyboard, place) => {
    expect(at(width, height, touch, keyboard)).toBe(place)
  })

  it('in a narrow touch window waits for the keyboard, then is at the bottom without it too', () => {
    expect(at(375, 800, true, false, true, false)).toBe('none')
    expect(at(375, 800, true, false, true, true)).toBe('keyboard')
    expect(at(375, 800, true, false, false, true)).toBe('none')
  })

  it('is not above the keyboard for a page that is not being written in', () => {
    expect(at(1000, 500, true, true, false)).toBe('top')
    expect(at(375, 800, true, true, false)).toBe('none')
  })
})
