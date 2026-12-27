// The windows of one app or browser that must agree on something: one of them leads, any may tell the others, and the one
// that leads asks them. (A phone has one window, which leads at once.)
//
//   - Each holds a lock of its own while it is there, so that one that was closed, or crashed, is known to be gone.
//   - The lock of the one that leads goes to the next, in the order they came.
//   - Where the browser has no locks or no channel (an old web view), each window is alone.

export interface OtherWindows {
  // Whether this window leads, and when it begins to: never, for one that is closed before.
  leads(): boolean
  readonly leading: Promise<void>
  // The others hear what this one says in the order it was said.
  tell(message: object): void
  // What each other window that is there answers. `silent`: it did not within `ms`, and is there still.
  ask(question: object, ms: number): Promise<unknown[]>
  leave(): void
}
export const SILENT = 'silent'

interface Told {
  from: string
  message?: object
  // A question of `from`, by its number, or the answer to one of `to`.
  asks?: { n: number; question: object }
  answers?: { to: string; n: number; answer: unknown }
}

/**
 * Joins the windows that go by `name`, until it leaves. `told` runs at once for each message. `asked` answers another
 * window's question; one that fails is as if this window had said nothing.
 */
export function joinWindows(
  name: string,
  on: { told: (message: object) => void; asked: (question: object) => unknown },
): OtherWindows {
  const locks = (globalThis.navigator as { locks?: LockManager } | undefined)?.locks
  if (!locks || typeof BroadcastChannel === 'undefined')
    return { leads: () => true, leading: Promise.resolve(), tell: () => {}, ask: async () => [], leave: () => {} }

  const mine = Math.random().toString(36).slice(2, 12)
  const own = `${name}/window/`
  const channel = new BroadcastChannel(name)
  let left = false
  let leads = false
  let begin = () => {}
  const leading = new Promise<void>((r) => (begin = r))
  let release = () => {}
  const until = new Promise<void>((r) => (release = r))
  const over = new AbortController()
  // The answers that are waited for, by the number of the question and the window.
  const waits = new Map<string, (answer: unknown) => void>()
  let asked = 0

  const post = (what: Omit<Told, 'from'>) => {
    if (!left) channel.postMessage({ from: mine, ...what } satisfies Told)
  }
  channel.onmessage = ({ data }: MessageEvent<Told>) => {
    const { from, message, asks, answers } = data
    if (message) on.told(message)
    if (answers?.to === mine) waits.get(`${answers.n}/${from}`)?.(answers.answer)
    if (asks)
      void Promise.resolve(asks.question)
        .then(on.asked)
        .then((answer) => post({ answers: { to: from, n: asks.n, answer } }))
        .catch(() => undefined)
  }
  // In this order: who leads is among those who are there.
  const there = new Promise<void>((r) => {
    void locks
      .request(own + mine, () => {
        r()
        return until
      })
      .catch(() => undefined)
  })
  void there
    .then(() =>
      locks.request(`${name}/leads`, { signal: over.signal }, () => {
        if (left) return
        leads = true
        begin()
        return until
      }),
    )
    .catch(() => undefined)

  async function answerOf(window: string, n: number, ms: number): Promise<unknown> {
    const key = `${n}/${window}`
    const done = new AbortController()
    let timer: ReturnType<typeof setTimeout> | undefined
    try {
      return await new Promise((r) => {
        waits.set(key, r)
        timer = setTimeout(() => r(SILENT), ms)
        // Its lock is free: it is gone, and has nothing to say.
        locks!.request(own + window, { mode: 'shared', signal: done.signal }, () => r(null)).catch(() => undefined)
      })
    } finally {
      clearTimeout(timer)
      done.abort()
      waits.delete(key)
    }
  }

  return {
    leads: () => leads,
    leading,
    tell: (message) => post({ message }),
    ask: async (question, ms) => {
      await there
      const { held = [] } = await locks.query()
      const others = held.flatMap(({ name: lock = '' }) =>
        lock.startsWith(own) && lock !== own + mine ? [lock.slice(own.length)] : [],
      )
      if (others.length === 0) return []
      const n = ++asked
      const all = Promise.all(others.map((window) => answerOf(window, n, ms)))
      post({ asks: { n, question } })
      return all
    },
    leave: () => {
      left = true
      leads = false
      over.abort()
      release()
      channel.close()
    },
  }
}
