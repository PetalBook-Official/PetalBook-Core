import { expect, it } from 'vitest'
import { createClock } from './clock'

const make = () => {
  const t = { up: 1_000, date: 5_000_000 }
  const c = createClock(
    () => t.up,
    () => t.date,
  )
  const pass = (up: number, date = up) => {
    t.up += up
    t.date += date
  }
  return { c, pass }
}

it('counts the time asleep, whether the clock of the page went on meanwhile or not', () => {
  for (const up of [0, 3_600_000]) {
    const { c, pass } = make()
    const t0 = c.now()
    pass(500)
    pass(up, 3_600_000)
    expect(c.now() - t0).toBe(3_600_500)
    pass(100)
    expect(c.now() - t0).toBe(3_600_600)
    expect(c.slept()).toBe(up ? 0 : 3_600_000)
  }
})

it('never goes back with the date, and a sleep after that is still seen', () => {
  const { c, pass } = make()
  const t0 = c.now()
  pass(1_000, -86_400_000)
  expect(c.now() - t0).toBe(1_000)
  pass(0, 60_000)
  expect(c.now() - t0).toBe(61_000)
})

it('small corrections of the date are not sleep', () => {
  const { c, pass } = make()
  const t0 = c.now()
  pass(1_000, 1_400)
  pass(1_000, 700)
  expect(c.now() - t0).toBe(2_000)
})
