// One request on the wire, and its answer (docs/design/connection.md). Three things are decided here, and only here:
// whether an answer is the server's at all, how long it is waited for, and how a body arrives. What is not an answer of
// the server's is a `Lost`, whatever its status: a network's sign-in page, a proxy's error, a connection that broke, a
// silence.

import { Connection, type Pinged } from '@/lib/connection'
import { firstByte, LARGE, limits, type Kind, type Method } from './limits'
import { randomId } from './writeIds'

export interface Answer {
  status: number
  headers: Headers
  text: string
}

// broken: the connection failed, or never was. silent: a limit passed. foreign: something else answered. cut: the
// server's answer began, and its body did not arrive.
export type LostHow = 'broken' | 'silent' | 'foreign' | 'cut'
export class Lost extends Error {
  readonly how: LostHow
  constructor(how: LostHow) {
    super(`no answer of the server's (${how})`)
    this.name = 'Lost'
    this.how = how
  }
}

export interface Outgoing {
  method: Method
  headers: Record<string, string>
  body?: string | ArrayBuffer
  keepalive?: boolean
  signal?: AbortSignal
  kind: Kind
  // The one repeat of this request.
  again?: boolean
  onProgress?: (loaded: number, total: number) => void
}

const API_HEADER = 'PetalBook-API'
const INSTANCE_HEADER = 'PetalBook-Instance'
const PASSED_ON = [API_HEADER, INSTANCE_HEADER, 'Retry-After', 'Location']

const now = () => performance.now()

// A request on its way: its timers, and the one place where it is ended.
class Run {
  readonly started = now()
  // Ends the request itself; `over` is what whoever waits for it is told.
  readonly ctl = new AbortController()
  readonly over: Promise<never>
  private fail!: (e: unknown) => void
  private timer: ReturnType<typeof setTimeout> | undefined
  private filled = 0
  private reserve = limits.reserve

  private readonly signal: AbortSignal | undefined

  constructor(signal: AbortSignal | undefined) {
    this.signal = signal
    this.over = new Promise((_, no) => (this.fail = no))
    this.over.catch(() => undefined)
    signal?.addEventListener('abort', this.calledOff)
    if (signal?.aborted) this.calledOff()
  }

  // Called off by whoever asked: with the reason it gave when it ran out of time, as fetch does.
  private readonly calledOff = () => {
    const reason: unknown = this.signal?.reason
    const timeout = (reason as { name?: unknown } | undefined)?.name === 'TimeoutError'
    this.end(timeout ? reason : new DOMException('The operation was aborted.', 'AbortError'))
  }

  end(why: unknown) {
    this.fail(why)
    this.done()
    this.ctl.abort(why)
  }

  done() {
    clearTimeout(this.timer)
    this.signal?.removeEventListener('abort', this.calledOff)
  }

  within(ms: number) {
    clearTimeout(this.timer)
    this.timer = setTimeout(() => this.end(new Lost('silent')), ms)
  }

  // Bytes of the body, on their way in: the reserve runs down with the time, and is filled by what arrives.
  received(bytes: number) {
    const t = now()
    if (this.filled) this.reserve -= t - this.filled
    this.filled = t
    this.reserve = Math.min(limits.reserve, this.reserve + (bytes / 1024) * 1000)
    this.within(Math.max(0, this.reserve))
  }
}

// Whether the server gave this answer. A redirect is not followed, and never its own: the ones it sends are opened by
// the browser as pages.
function prove(header: (name: string) => string | null, opaque = false) {
  if (opaque || header(API_HEADER) !== '1') throw new Lost('foreign')
  connection.heard(header(INSTANCE_HEADER))
}

async function overFetch(url: string, o: Outgoing, run: Run): Promise<Answer> {
  const res = await fetch(url, {
    method: o.method,
    signal: run.ctl.signal,
    // The session is a same-origin cookie.
    credentials: 'same-origin',
    redirect: 'manual',
    headers: o.headers,
    body: o.body,
    keepalive: o.keepalive || undefined,
  })
  prove((h) => res.headers.get(h), res.type === 'opaqueredirect')
  const answer = { status: res.status, headers: res.headers }
  if (res.status === 204 || !res.body) return { ...answer, text: '' }
  run.received(0)
  const reader = res.body.getReader()
  const words = new TextDecoder()
  let text = ''
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) return { ...answer, text: text + words.decode() }
      text += words.decode(value, { stream: true })
      run.received(value.byteLength)
    }
  } catch {
    throw new Lost('cut')
  }
}

// fetch cannot say how much of a body is on its way, so what is large goes out over XMLHttpRequest. It follows
// redirects by itself: where they lead, the header is missing.
function overXhr(url: string, o: Outgoing, run: Run): Promise<Answer> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest()
    let proved = false
    let loaded = 0
    const attempt = (fn: () => void) => () => {
      try {
        fn()
      } catch (e) {
        reject(e as Error)
        xhr.abort()
      }
    }
    const proof = () => {
      if (proved) return
      prove((h) => xhr.getResponseHeader(h))
      proved = true
    }
    run.ctl.signal.addEventListener('abort', () => xhr.abort())
    xhr.open(o.method, url)
    for (const [k, v] of Object.entries(o.headers)) xhr.setRequestHeader(k, v)
    // Once everything is out, the answer has a limit of its own; for a text the whole of it has one besides.
    const out = o.kind === 'text' ? limits.sending : limits[o.kind === 'long' ? 'long' : 'uploaded']
    run.within(limits.sending)
    xhr.upload.onprogress = (ev) => {
      if (proved) return
      run.within(ev.lengthComputable && ev.loaded === ev.total ? out : limits.sending)
      if (ev.lengthComputable) o.onProgress?.(ev.loaded, ev.total)
    }
    xhr.onreadystatechange = attempt(() => {
      if (xhr.readyState !== 2) return
      proof()
      run.received(0)
    })
    xhr.onprogress = (ev) => {
      if (!proved) return
      run.received(ev.loaded - loaded)
      loaded = ev.loaded
    }
    xhr.onload = attempt(() => {
      proof()
      const headers = new Headers()
      for (const h of PASSED_ON) {
        const v = xhr.getResponseHeader(h)
        if (v !== null) headers.set(h, v)
      }
      resolve({ status: xhr.status, headers, text: xhr.status === 204 ? '' : xhr.responseText })
    })
    xhr.onerror = () => reject(new Lost(proved ? 'cut' : 'broken'))
    xhr.onabort = () => reject(new Lost('broken'))
    xhr.send(o.body)
  })
}

const sizeOf = (body: string | ArrayBuffer | undefined) =>
  body === undefined ? 0 : typeof body === 'string' ? new TextEncoder().encode(body).length : body.byteLength

// Sends the request and gives the server's answer, or throws: a Lost, or what `signal` was called off with.
export async function exchange(url: string, o: Outgoing): Promise<Answer> {
  const run = new Run(o.signal)
  if (o.signal?.aborted) return run.over
  const bytes = sizeOf(o.body)
  const large = !o.keepalive && (o.onProgress !== undefined || bytes > LARGE) && typeof XMLHttpRequest !== 'undefined'
  let whole: ReturnType<typeof setTimeout> | undefined
  try {
    const limit = firstByte(o.kind, bytes, o.again === true, false)
    if (!large) run.within(limit)
    else if (o.kind === 'text') whole = setTimeout(() => run.end(new Lost('silent')), limit)
    const sent = (large ? overXhr : overFetch)(url, o, run)
    sent.catch(() => undefined)
    return await Promise.race([sent, run.over])
  } catch (e) {
    // Ended here: `over` was told why before the request was called off, and is first.
    if (e instanceof Lost || o.signal?.aborted) throw e
    throw new Lost('broken')
  } finally {
    clearTimeout(whole)
    run.done()
  }
}

// Asks whether the server is there: no session, nothing read, a new value each time. An answer of its own with another
// status (429) proves it as well.
export async function ping(limitMs: number): Promise<Pinged> {
  const n = randomId()
  const started = now()
  const ctl = new AbortController()
  let timer: ReturnType<typeof setTimeout> | undefined
  const late = new Promise<never>((_, no) => {
    timer = setTimeout(() => {
      no(new Lost('silent'))
      ctl.abort()
    }, limitMs)
  })
  try {
    const asked = fetch(`/api/ping?n=${n}`, {
      signal: ctl.signal,
      cache: 'no-store',
      credentials: 'omit',
      redirect: 'manual',
    })
    asked.catch(() => undefined)
    const res = await Promise.race([asked, late])
    const ours =
      res.type !== 'opaqueredirect' &&
      res.headers.get(API_HEADER) === '1' &&
      (res.status !== 204 || res.headers.get('PetalBook-Ping') === n)
    if (ours) return { ok: true, instance: res.headers.get(INSTANCE_HEADER), ms: now() - started }
    return { ok: false, cause: res.status >= 500 ? 'server' : 'network' }
  } catch {
    return { ok: false, cause: 'none' }
  } finally {
    clearTimeout(timer)
  }
}

export const connection = new Connection({ ping })
