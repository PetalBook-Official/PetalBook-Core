// A network that misbehaves, in place of `fetch`: the faults of client/unreliable, for tests with a false clock. What a
// fault does not name goes on to `through`.

import { ours } from './ours'

export type Fault =
  // No answer at all.
  | { kind: 'hang' }
  // The connection breaks: before the request arrives, or (`deliver`) after it.
  | { kind: 'reset'; deliver?: boolean }
  // Something else answers.
  | { kind: 'answer'; status: number; body?: string; headers?: Record<string, string> }
  // The server's headers, then its body: the first `bytes`, and then nothing (`stall`) or the end (`cut`).
  | { kind: 'stall' | 'cut'; bytes: number }
  // The server's headers, then a body of `size` bytes, `bytes` each `everyMs`.
  | { kind: 'trickle'; bytes: number; everyMs: number; size: number }
  // The server's answer, late.
  | { kind: 'late'; ms: number }

export interface Asked {
  method: string
  path: string
  // PetalBook-Request
  id: string | null
  body?: string
}

export function badWire(through: typeof fetch) {
  const asked: Asked[] = []
  const faults: { method?: string; path: RegExp; times: number; fault: Fault }[] = []
  const wire: typeof fetch = async (input, init) => {
    const url = String(input)
    const method = init?.method ?? 'GET'
    asked.push({
      method,
      path: url,
      id: new Headers(init?.headers).get('PetalBook-Request'),
      ...(typeof init?.body === 'string' ? { body: init.body } : {}),
    })
    const f = faults.find((x) => x.times > 0 && (!x.method || x.method === method) && x.path.test(url))
    if (!f) return through(input, init)
    f.times--
    const { fault } = f
    const { signal } = init ?? {}
    const gone = new Promise<never>((_, no) =>
      signal?.addEventListener('abort', () => no(new DOMException('aborted', 'AbortError'))),
    )
    gone.catch(() => undefined)
    switch (fault.kind) {
      case 'hang':
        return gone
      case 'reset':
        if (fault.deliver) await through(input, init)
        throw new TypeError('Failed to fetch')
      case 'answer':
        return new Response(fault.status === 204 ? null : (fault.body ?? ''), {
          status: fault.status,
          headers: fault.headers,
        })
      case 'late':
        await Promise.race([new Promise((r) => setTimeout(r, fault.ms)), gone])
        return through(input, init)
      case 'trickle': {
        let left = fault.size
        const body = new ReadableStream<Uint8Array>({
          async pull(c) {
            if (left <= 0) return c.close()
            await Promise.race([new Promise((r) => setTimeout(r, fault.everyMs)), gone]).catch((e: unknown) => {
              c.error(e)
              throw e
            })
            // Spaces, and at last a JSON value.
            const n = Math.min(left, fault.bytes)
            left -= n
            c.enqueue(new TextEncoder().encode(' '.repeat(n - 1) + (left === 0 ? '0' : ' ')))
          },
        })
        return ours(body)
      }
      default: {
        const whole = new Uint8Array(await (await through(input, init)).arrayBuffer())
        const body = new ReadableStream<Uint8Array>({
          start(c) {
            c.enqueue(whole.slice(0, fault.bytes))
            if (fault.kind === 'cut') return c.error(new TypeError('network error'))
            gone.catch((e: unknown) => c.error(e))
          },
        })
        return ours(body)
      }
    }
  }
  return {
    wire,
    asked,
    // What was asked for, but for the pings.
    writes: () => asked.filter((a) => a.method !== 'GET'),
    pings: () => asked.filter((a) => a.path.startsWith('/api/ping')),
    fault: (path: RegExp, fault: Fault, o: { method?: string; times?: number } = {}) =>
      void faults.push({ path, fault, method: o.method, times: o.times ?? Infinity }),
    clear: () => void (faults.length = 0),
  }
}
