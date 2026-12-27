// @vitest-environment jsdom
import { act, useState } from 'react'
import { afterEach, beforeAll, describe, expect, it } from 'vitest'
import { installDomShims, mount, type FxMounted } from '@/testing/harness'
import { Slider } from './slider'

let m: FxMounted | undefined
beforeAll(installDomShims)
afterEach(async () => {
  await m?.unmount()
  m = undefined
})

const STOPS = ['500 MB', '1 GB', '2 GB', '5 GB', 'No limit']
let said: number[] = []

function Held({ start = 1 }: { start?: number }) {
  const [value, setValue] = useState(start)
  return (
    <Slider
      label="Maximum size"
      stops={STOPS}
      value={value}
      onCommit={(stop) => {
        said.push(stop)
        setValue(stop)
      }}
    />
  )
}
async function start(at = 1) {
  said = []
  m = await mount(<Held start={at} />, { fixtures: true })
}

const input = () => document.querySelector<HTMLInputElement>('input[type="range"]')!
const named = () => document.querySelector('[data-slot="slider-stop"][data-chosen]')!.textContent
const fire = (type: string, init: object = {}) =>
  act(async () => {
    input().dispatchEvent(Object.assign(new Event(type, { bubbles: true }), init))
  })
const slide = (to: number) =>
  act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input(), String(to))
    input().dispatchEvent(new Event('input', { bubbles: true }))
  })
const key = async (name: string) => {
  for (const type of ['keydown', 'keyup'])
    await act(async () => {
      input().dispatchEvent(new KeyboardEvent(type, { key: name, bubbles: true }))
    })
}

describe('the slider', () => {
  it('is a real range input with a name, the stop as its value, and 44 px to touch', async () => {
    await start()
    expect(input().getAttribute('aria-label')).toBe('Maximum size')
    expect(input().getAttribute('aria-valuetext')).toBe('1 GB')
    expect(named()).toBe('1 GB')
    expect(input().parentElement!.className).toContain('h-11')
    expect([...document.querySelectorAll('[data-slot="slider-stop"]')].map((x) => x.textContent)).toEqual(STOPS)
  })

  it('follows the finger between stops, and says the nearest one once when it is let go', async () => {
    await start()
    await fire('pointerdown')
    await slide(1.4)
    expect(input().value).toBe('1.4')
    expect(named()).toBe('1 GB')
    await slide(2.8)
    expect(named()).toBe('5 GB')
    expect(said).toEqual([])
    await fire('pointerup')
    await fire('change')
    expect(said).toEqual([3])
    expect(input().value).toBe('3')
  })

  it('says nothing when it is let go at the stop it came from', async () => {
    await start(0)
    await fire('pointerdown')
    await slide(0.3)
    await fire('pointerup')
    expect(said).toEqual([])
    expect(input().value).toBe('0')
  })

  it('chooses nothing when the page was scrolled instead', async () => {
    await start()
    await fire('pointerdown')
    await slide(3)
    await fire('pointercancel')
    expect(input().value).toBe('1')
    expect(said).toEqual([])
  })

  it('moves a stop at a time by the keyboard, and Home and End go to the ends', async () => {
    await start()
    await key('ArrowRight')
    await key('ArrowUp')
    await key('ArrowLeft')
    await key('End')
    await key('ArrowRight')
    await key('Home')
    expect(said).toEqual([2, 3, 2, 4, 0])
  })

  it('goes to the next stop for a screen reader, which moves it by less than a step', async () => {
    await start()
    await slide(1.4)
    await fire('change')
    expect(said).toEqual([2])
  })
})
