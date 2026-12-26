// The table of docs/design/connection.md ("States"), over a false clock.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Connection, pace, type Pinged } from './connection'

let line: { ok: boolean; ms: number; cause?: 'none' | 'network' | 'server'; instance?: string }
let visible: boolean
let offline: boolean
let waiting: boolean
let random: number
let skipped: number
let slept: number
let pings: { at: number; limit: number }[]
let c: Connection
let t0: number
const at = () => Math.round(performance.now() + skipped - t0)
const pass = (ms: number) => vi.advanceTimersByTimeAsync(ms)

beforeEach(() => {
  vi.useFakeTimers()
  Object.assign(pace, { between: 2_000, background: 3_000 })
  t0 = performance.now()
  line = { ok: true, ms: 50 }
  visible = true
  offline = waiting = false
  random = 0.5
  skipped = slept = 0
  pings = []
  c = new Connection({
    ping: (limit) => {
      pings.push({ at: at(), limit })
      const { ok, ms, cause = 'none', instance = 'one' } = line
      return new Promise<Pinged>((r) =>
        setTimeout(() => r(ok && ms <= limit ? { ok: true, instance, ms } : { ok: false, cause }), Math.min(ms, limit)),
      )
    },
    now: () => performance.now() + skipped,
    slept: () => slept,
    random: () => random,
    visible: () => visible,
    systemOffline: () => offline,
    waiting: () => waiting,
  })
  c.heard('one', 50)
})
afterEach(() => vi.useRealTimers())

const away = async (cause: 'none' | 'network' | 'server' = 'none') => {
  line = { ok: false, ms: 10, cause }
  c.failedOne(true)
  await pass(2_100)
  expect(c.state()).toBe('away')
  pings.length = 0
}

describe('good, doubt, away', () => {
  it('a failure asks at once; one ping that is answered makes it good again', async () => {
    c.failedOne(true)
    expect(c.state()).toBe('doubt')
    expect(pings).toEqual([{ at: 0, limit: 5_000 }])
    await pass(60)
    expect(c.state()).toBe('good')
  })

  it('where nobody waits, it asks within three seconds, at random', async () => {
    c.failedOne(false)
    await pass(1_499)
    expect(pings).toHaveLength(0)
    await pass(2)
    expect(pings).toHaveLength(1)
  })

  it('takes two failed pings: about two seconds when they fail at once, fifteen when they hang', async () => {
    line = { ok: false, ms: 10 }
    c.failedOne(true)
    await pass(1_900)
    expect(c.state()).toBe('doubt')
    await pass(200)
    expect(c.state()).toBe('away')
    line = { ok: true, ms: 10 }
    c.check(true)
    await pass(20)
    expect(c.state()).toBe('good')
    pings.length = 0
    line = { ok: false, ms: Infinity }
    c.failedOne(true)
    await pass(14_900)
    expect(c.state()).toBe('doubt')
    expect(pings.map((p) => p.limit)).toEqual([5_000, 8_000])
    await pass(200)
    expect(c.state()).toBe('away')
  })

  it('takes one, when the system says that it is offline too; never that alone', async () => {
    offline = true
    c.failedOne(true)
    await pass(60)
    expect(c.state()).toBe('good')
    line = { ok: false, ms: 10 }
    c.failedOne(true)
    await pass(20)
    expect(c.state()).toBe('away')
  })

  it('any answer of the server is enough, also a late one', async () => {
    await away()
    c.heard('one', 18_000)
    expect(c.state()).toBe('good')
    line = { ok: false, ms: 3_000 }
    c.failedOne(true)
    await pass(100)
    c.heard('one', 18_000)
    expect(c.state()).toBe('good')
    await pass(20_000)
    expect(c.state()).toBe('good')
  })

  it('a silent request is no reason for doubt while bytes arrive after it was sent; bytes from before are none', async () => {
    await pass(10_000)
    const sent = performance.now()
    await pass(4_000)
    c.progress()
    await pass(1_000)
    c.silent(true, sent)
    expect(c.state()).toBe('good')
    c.silent(true, performance.now())
    expect(c.state()).toBe('doubt')
  })

  it('a ping that fails while a body arrives was unlucky', async () => {
    line = { ok: false, ms: 5_000 }
    c.failedOne(true)
    await pass(3_000)
    c.progress()
    await pass(2_100)
    expect(c.state()).toBe('good')
  })

  it('tells whoever waits for the decision', async () => {
    line = { ok: false, ms: 10 }
    c.failedOne(true)
    const told: boolean[] = []
    void c.decided().then((r) => told.push(r))
    await pass(100)
    expect(told).toEqual([])
    await pass(2_000)
    expect(told).toEqual([false])
    expect(await c.decided()).toBe(false)
  })
})

describe('while it is away', () => {
  const steps = async (cause: 'none' | 'network' | 'server') => {
    await away(cause)
    const start = at()
    await pass(200_000)
    return pings.slice(0, 5).map((p, i) => Math.round((p.at - (i ? pings[i - 1].at : start)) / 1000))
  }

  it('asks a server that has a fault after 5, 10, 20, 40 and then every 60 seconds', async () => {
    expect(await steps('server')).toEqual([5, 10, 20, 40, 60])
  })

  it('so does a hidden window with unsent text, whatever the cause', async () => {
    visible = false
    waiting = true
    expect(await steps('none')).toEqual([5, 10, 20, 40, 60])
  })

  it('a window that is looked at waits 15 seconds at most, each up to half longer or shorter', async () => {
    expect(await steps('none')).toEqual([5, 10, 15, 15, 15])
    expect(pings.every((p) => p.limit === 10_000)).toBe(true)
    c.heard('one', 10)
    random = 0
    await away()
    await pass(2_600)
    expect(pings).toHaveLength(1)
  })

  it('at once when the network changes or somebody presses, and before a write is sent', async () => {
    await away()
    c.check()
    expect(pings).toHaveLength(1)
    await pass(20)
    c.check(true)
    expect(pings).toHaveLength(2)
    await pass(20)
    const no = c.knock()
    expect(pings).toHaveLength(3)
    await pass(20)
    expect(await no).toBe(false)
    line = { ok: true, ms: 10 }
    const yes = c.knock()
    await pass(20)
    expect(await yes).toBe(true)
    expect(c.state()).toBe('good')
  })

  it('a hidden window does not ask, unless it holds unsent text; it asks when it is looked at', async () => {
    visible = false
    await away()
    await pass(300_000)
    expect(pings).toHaveLength(0)
    visible = true
    c.check()
    expect(pings).toHaveLength(1)
    c.heard('one', 10)
    visible = false
    waiting = true
    await away()
    await pass(20_000)
    expect(pings.length).toBeGreaterThan(0)
  })

  it('names the cause the last ping gives, and only while it is away', async () => {
    await away('server')
    expect(c.cause()).toBe('server')
    line = { ok: false, ms: 10, cause: 'network' }
    c.check()
    await pass(20)
    expect(c.cause()).toBe('network')
    c.heard('one', 10)
    expect(c.cause()).toBeNull()
  })

  it('says on the way back whether the server was away: a gateway said so, or it was started again; not after a press', async () => {
    const told: boolean[] = []
    c.onBack((server) => told.push(server))
    await away('server')
    c.heard('one', 10)
    await away('none')
    c.heard('one', 10)
    await away('none')
    c.heard('two', 10)
    await away('server')
    c.check(true)
    c.heard('two', 10)
    expect(told).toEqual([true, false, true, false])
  })
})

describe('sleep', () => {
  it('is seen by a timer that is far too late: what was on its way is over, and nothing is judged for 5 seconds', async () => {
    const slept = vi.fn()
    c.onSleep(slept)
    c.later(() => undefined, 1_000)
    line = { ok: false, ms: 10 }
    skipped = 3_600_000
    await pass(1_000)
    expect(slept).toHaveBeenCalledTimes(1)
    expect(c.state()).toBe('doubt')
    await pass(4_800)
    expect(c.state()).toBe('doubt')
    line = { ok: true, ms: 10 }
    await pass(300)
    expect(c.state()).toBe('good')
  })

  it('is seen at once by a request that fails on waking, where timers stood still: it is not judged for 5 seconds', async () => {
    const over = vi.fn()
    c.onSleep(over)
    c.later(() => undefined, 9_000)
    await pass(1_000)
    slept = skipped = 3_600_000
    line = { ok: false, ms: 10 }
    c.failedOne(true)
    expect(over).toHaveBeenCalledTimes(1)
    await pass(4_800)
    expect(c.state()).toBe('doubt')
    line = { ok: true, ms: 10 }
    await pass(300)
    expect(c.state()).toBe('good')
    // The timer from before the sleep comes late too, and says nothing new.
    await pass(5_000)
    expect(over).toHaveBeenCalledTimes(1)
  })

  it('is not read into the timers of a hidden window, which the browser holds back', async () => {
    const slept = vi.fn()
    c.onSleep(slept)
    visible = false
    c.later(() => undefined, 1_000)
    skipped = 60_000
    await pass(1_000)
    expect(slept).not.toHaveBeenCalled()
  })
})

describe('what was heard a moment ago', () => {
  it('is an answer, and not the bytes of an upload that go out to a server that is gone', async () => {
    c.heard('one', 10)
    expect(c.heardWithin(1_000)).toBe(true)
    await pass(1_500)
    c.progress()
    expect(c.heardWithin(1_000)).toBe(false)
  })
})

describe('a slow line', () => {
  it('is told also when another answer came before that of the ping', async () => {
    line = { ok: true, ms: 2_400 }
    c.silent(true, performance.now())
    await pass(2_000)
    c.heard('one', 7_000)
    const told = vi.fn()
    c.subscribe(() => told(c.slow()))
    await pass(500)
    expect(told).toHaveBeenLastCalledWith(true)
  })

  it('is one whose ping took over two seconds, until three answers in a row did not; it is never away', async () => {
    line = { ok: true, ms: 2_400 }
    c.silent(true, performance.now())
    await pass(2_500)
    expect([c.state(), c.slow()]).toEqual(['good', true])
    c.heard('one', 300)
    c.heard('one', 2_500)
    c.heard('one', 300)
    c.heard('one', 300)
    expect(c.slow()).toBe(true)
    c.heard('one', 300)
    expect(c.slow()).toBe(false)
  })
})
