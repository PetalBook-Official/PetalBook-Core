import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Connection, pace } from './connection'
import { createLabel } from './connectionLabel'

let up: boolean
let ms: number
let c: Connection
let label: ReturnType<typeof createLabel>
const pass = (n: number) => vi.advanceTimersByTimeAsync(n)

beforeEach(() => {
  vi.useFakeTimers()
  Object.assign(pace, { between: 2_000, background: 3_000 })
  up = true
  ms = 10
  c = new Connection({
    ping: () =>
      new Promise((r) =>
        setTimeout(() => r(up ? { ok: true, instance: 'one', ms } : { ok: false, cause: 'none' }), ms),
      ),
    now: () => performance.now(),
    slept: () => 0,
    random: () => 0.5,
    visible: () => true,
    systemOffline: () => false,
    waiting: () => false,
  })
  label = createLabel(c)
})
afterEach(() => vi.useRealTimers())

// Away at once, as the state decides it; and good again with the next answer.
const down = async () => {
  up = false
  c.failedOne(true)
  await pass(2_050)
  expect(c.state()).toBe('away')
}
const back = () => {
  up = true
  c.heard('one', 10)
}

describe('the label', () => {
  it('appears after two seconds away and goes after three good ones', async () => {
    await down()
    expect(label.get()).toBeNull()
    await pass(1_900)
    expect(label.get()).toBeNull()
    await pass(100)
    expect(label.get()).toBe('away')
    back()
    await pass(2_900)
    expect(label.get()).toBe('away')
    await pass(200)
    expect(label.get()).toBeNull()
  })

  it('does not appear for a moment without a connection, nor in doubt', async () => {
    c.failedOne(true)
    await pass(1_000)
    await down()
    await pass(1_000)
    back()
    await pass(10_000)
    expect(label.get()).toBeNull()
  })

  it('on and off every ten seconds: on, off, on, and then it stays; it goes after 30 seconds without a failure', async () => {
    const seen: (string | null)[] = []
    label.subscribe(() => seen.push(label.get()))
    for (let i = 0; i < 6; i++) {
      up = false
      c.failedOne(true)
      await pass(10_000)
      back()
      await pass(10_000)
    }
    expect(seen.map((l) => l !== null).filter((on, i, all) => i === 0 || on !== all[i - 1])).toEqual([
      true,
      false,
      true,
    ])
    expect(label.get()).toBe('unstable')
    await pass(19_000)
    expect(label.get()).toBe('unstable')
    await pass(2_000)
    expect(label.get()).toBeNull()
  })

  it('a failure while it is unstable starts the 30 seconds again', async () => {
    await down()
    await pass(3_000)
    back()
    await pass(5_000)
    await down()
    await pass(3_000)
    back()
    await pass(25_000)
    expect(label.get()).toBe('unstable')
    c.failedOne(true)
    await pass(25_000)
    expect(label.get()).toBe('unstable')
    await pass(6_000)
    expect(label.get()).toBeNull()
  })

  it('says that a line is slow, and says nothing of being away', async () => {
    ms = 2_400
    c.silent(true, performance.now())
    await pass(3_000)
    expect(label.get()).toBe('slow')
    for (let i = 0; i < 3; i++) c.heard('one', 200)
    expect(label.get()).toBeNull()
  })
})
