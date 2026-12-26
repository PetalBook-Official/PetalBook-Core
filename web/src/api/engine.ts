// One request to the engine in an app (docs/api.md, "Kept spaces on a phone: `/device/api`"). Nothing of it says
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

// It is a process of its own on a computer, which can end and is started again: whether it was silent when it was last
// asked, and who is told once it answers.
let silent = false
const back = new Set<() => void>()
export const onEngineBack = (fn: () => void): (() => void) => {
  back.add(fn)
  return () => void back.delete(fn)
}

async function overBridge({ method, path, headers, body }: ToDevice): Promise<Answer> {
  const a = await engineRequest({ method, path: DEVICE_BASE + path, headers, body: body ?? '' })
  if (typeof a?.status !== 'number') throw new Lost('broken')
  return { status: a.status, headers: new Headers(a.headers ?? {}), text: a.body ?? '' }
}
async function overFetch({ method, path, headers, body, keepalive }: ToDevice, signal: AbortSignal): Promise<Answer> {
  const res = await fetch(DEVICE_BASE + path, { method, headers, body, signal, keepalive: keepalive || undefined })
  // Without an engine something else may answer there, a page of the app's for one.
  if (res.headers.get('PetalBook-API') !== '1') throw new Lost('foreign', res.status)
  return { status: res.status, headers: res.headers, text: res.status === 204 ? '' : await res.text() }
}

/** Its answer, or throws: a `Lost`, or what `signal` was called off with. */
export async function toDevice(o: ToDevice): Promise<Answer> {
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
    const sent = o.method !== 'GET' && asksEngine() ? overBridge(o) : overFetch(o, ctl.signal)
    sent.catch(() => undefined)
    const answer = await Promise.race([sent, over])
    if (silent) {
      silent = false
      back.forEach((fn) => fn())
    }
    return answer
  } catch (e) {
    if (o.signal?.aborted) throw e
    silent = true
    throw e instanceof Lost ? e : new Lost('broken')
  } finally {
    clearTimeout(timer)
    off()
  }
}
