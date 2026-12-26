// The locks and channels of several windows of one browser, for tests only: each window has its own `locks` and
// `Channel`, over what they share, and one that is killed lets go of everything as a browser sees to it. Install a
// window's before its code asks for them.

interface Request {
  name: string
  mode: LockMode
  window: string
  run: () => Promise<void>
}
export interface FakeWindow {
  use: () => void
  // It is there and says nothing any more.
  freeze: () => void
  kill: () => void
}

export function fakeWindows() {
  const held: Request[] = []
  let queue: Request[] = []
  const channels = new Set<{ name: string; window: string; onmessage: ((e: { data: unknown }) => void) | null }>()
  const frozen = new Set<string>()
  const dead = new Set<string>()
  // How long a message is on its way.
  let late = 0

  const free = ({ name, mode }: Request, among: Request[]) =>
    !among.some((x) => x.name === name && (x.mode === 'exclusive' || mode === 'exclusive'))
  function grant() {
    for (const r of [...queue]) {
      const before = queue.slice(0, queue.indexOf(r))
      if (!free(r, held) || !free(r, before)) continue
      queue = queue.filter((x) => x !== r)
      held.push(r)
      void r.run().finally(() => {
        const at = held.indexOf(r)
        if (at >= 0) held.splice(at, 1)
        grant()
      })
    }
  }
  const locksOf = (window: string) => ({
    request: (name: string, ...rest: unknown[]) => {
      const fn = rest.at(-1) as (lock: object | null) => unknown
      const o = (rest.length > 1 ? rest[0] : {}) as LockOptions
      return new Promise((resolve, reject) => {
        const r: Request = {
          name,
          mode: o.mode ?? 'exclusive',
          window,
          run: async () => {
            await Promise.resolve()
              .then(() => fn({ name }))
              .then(resolve, reject)
          },
        }
        if (o.ifAvailable && !(free(r, held) && free(r, queue))) return resolve(fn(null))
        o.signal?.addEventListener('abort', () => {
          if (!queue.includes(r)) return
          queue = queue.filter((x) => x !== r)
          reject(new DOMException('aborted', 'AbortError'))
        })
        queue.push(r)
        setTimeout(grant)
      })
    },
    query: async () => ({
      held: held.map(({ name, mode }) => ({ name, mode })),
      pending: queue.map(({ name, mode }) => ({ name, mode })),
    }),
  })

  return {
    slow: (ms: number) => void (late = ms),
    open(window: string): FakeWindow {
      class Channel {
        onmessage: ((e: { data: unknown }) => void) | null = null
        readonly window = window
        readonly name: string
        constructor(name: string) {
          this.name = name
          channels.add(this)
        }
        postMessage(data: unknown) {
          if (dead.has(window)) return
          const said = structuredClone(data)
          for (const c of channels)
            if (c !== this && c.name === this.name)
              setTimeout(() => {
                if (channels.has(c) && !frozen.has(c.window)) c.onmessage?.({ data: said })
              }, late)
        }
        close() {
          channels.delete(this)
        }
      }
      return {
        use: () => {
          Object.defineProperty(navigator, 'locks', { configurable: true, value: locksOf(window) })
          ;(globalThis as { BroadcastChannel?: unknown }).BroadcastChannel = Channel
        },
        freeze: () => void frozen.add(window),
        kill: () => {
          dead.add(window)
          for (const c of channels) if (c.window === window) channels.delete(c)
          queue = queue.filter((r) => r.window !== window)
          for (const r of [...held]) if (r.window === window) held.splice(held.indexOf(r), 1)
          grant()
        },
      }
    },
  }
}
