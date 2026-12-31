// One request to the engine in an app (docs/api.md, "Kept spaces on a device: `/device/api`"). Nothing of it says
// anything of the connection to the server, so it goes beside api/exchange.
//
// What the engine says of the copies themselves is lib/deviceCopies.
//
// An app's web view hands the engine what the page asks below `/device/api`. Where it hands over no body (Android's), the
// app lists the call `engine.request`, and what is written goes over the bridge.

import { asksEngine, engineRequest } from '@/lib/shell'
import { Lost, type Answer } from './exchange'
import type { Method } from './limits'

export const DEVICE_BASE = '/device/api'
// The local engine as a phone's account place reaches it, to copy its pages to the account: reads, and the record of
// what was copied (docs/api.md, "A phone without an account").
export const DEVICE_LOCAL_BASE = '/device/local/api'
// It answers from the device's own disk. Handing a space back takes as long as the sending (`patient`).
export const deviceLimit = { ms: 30_000 }

export interface ToDevice {
  method: Method
  path: string
  headers: Record<string, string>
  body?: string
  keepalive?: boolean
  signal?: AbortSignal
  patient?: boolean
}

// It is a process of its own on a computer, which can end and is started again: whether it is away, and who is told once it
// answers. One request without an answer does not say so, as it may be about that one (too long for the bridge, or a slow
// disk): the engine is asked for its list then, which it answers from memory.
let away = false
let looking = false
const LIST = { method: 'GET', path: '/copies', headers: { Accept: 'application/json' } } as const
async function look(): Promise<void> {
  if (away || looking) return
  looking = true
  await once(LIST).catch(() => (away = true))
  looking = false
}
const back = new Set<() => void>()
export const onEngineBack = (fn: () => void): (() => void) => {
  back.add(fn)
  return () => void back.delete(fn)
}

// The app has tried to start it again, and has given up: until it answers, only a person who asks for it brings it back.
let stopped = false
const stoppedListeners = new Set<() => void>()
function noteStopped(next: boolean) {
  if (next === stopped) return
  stopped = next
  stoppedListeners.forEach((fn) => fn())
}
export const engineStopped = {
  get: () => stopped,
  subscribe: (fn: () => void) => {
    stoppedListeners.add(fn)
    return () => void stoppedListeners.delete(fn)
  },
}

async function overBridge({ method, path, headers, body }: ToDevice, base: string): Promise<Answer> {
  const a = await engineRequest({ method, path: base + path, headers, body: body ?? '' })
  if (typeof a?.status !== 'number') throw new Lost('broken')
  return { status: a.status, headers: new Headers(a.headers ?? {}), text: a.body ?? '' }
}
async function overFetch(
  { method, path, headers, body, keepalive }: ToDevice,
  signal: AbortSignal,
  base: string,
): Promise<Answer> {
  const res = await fetch(base + path, { method, headers, body, signal, keepalive: keepalive || undefined })
  // Without an engine something else may answer there, a page of the app's for one.
  if (res.headers.get('PetalBook-API') !== '1') {
    const said = res.status === 503 ? ((await res.json().catch(() => null)) as { error?: unknown } | null) : null
    if (said?.error === 'stopped' && base === DEVICE_BASE) noteStopped(true)
    throw new Lost('foreign', res.status)
  }
  return { status: res.status, headers: res.headers, text: res.status === 204 ? '' : await res.text() }
}

/** Its answer, or throws: a `Lost`, or what `signal` was called off with. */
export async function toDevice(o: ToDevice): Promise<Answer> {
  try {
    const answer = await once(o)
    noteStopped(false)
    if (away) {
      away = false
      back.forEach((fn) => fn())
    }
    return answer
  } catch (e) {
    if (!o.signal?.aborted) void look()
    throw e
  }
}

/** The same of the local engine, from the account place. It says nothing of the account's engine. */
export const toLocalPlace = (o: ToDevice): Promise<Answer> => once(o, DEVICE_LOCAL_BASE)

async function once(o: ToDevice, base = DEVICE_BASE): Promise<Answer> {
  const ctl = new AbortController()
  let timer: ReturnType<typeof setTimeout> | undefined
  let off = () => {}
  const over = new Promise<never>((_, no) => {
    const end = (why: unknown) => {
      no(why)
      ctl.abort()
    }
    if (!o.patient) timer = setTimeout(() => end(new Lost('silent')), deviceLimit.ms)
    const called = () => end(o.signal!.reason ?? new DOMException('The operation was aborted.', 'AbortError'))
    o.signal?.addEventListener('abort', called)
    off = () => o.signal?.removeEventListener('abort', called)
    if (o.signal?.aborted) called()
  })
  over.catch(() => undefined)
  try {
    const sent = o.method !== 'GET' && asksEngine() ? overBridge(o, base) : overFetch(o, ctl.signal, base)
    sent.catch(() => undefined)
    return await Promise.race([sent, over])
  } catch (e) {
    if (o.signal?.aborted) throw e
    throw e instanceof Lost ? e : new Lost('broken')
  } finally {
    clearTimeout(timer)
    off()
  }
}
