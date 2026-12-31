// One request on the wire, and its answer (docs/design/connection.md). Three things are decided here, and only here:
// whether an answer is the server's at all, how long it is waited for, and how a body arrives. What is not an answer of
// the server's is a `Lost`, whatever its status: a network's sign-in page, a proxy's error, a connection that broke, a
// silence.

import { CLIENT_HEADER, clientHeader } from '@/lib/clientInfo'
import { clock } from '@/lib/clock'
import { Connection, pace, type Pinged } from '@/lib/connection'
import { inDevicePlace } from '@/lib/shell'
import { firstByte, LARGE, limits, type Kind, type Method } from './limits'
import { randomId } from './writeIds'

export interface Answer {
  status: number
  headers: Headers
  text: string
}

// broken: the connection failed, or never was. silent: a limit passed. foreign: something else answered. cut: the
// server's answer began, and its body did not arrive. away: ended because nothing can be reached. asleep: the computer
// slept meanwhile. yielded: a silent read that made room for another one.
export type LostHow = 'broken' | 'silent' | 'foreign' | 'cut' | 'away' | 'asleep' | 'yielded'
export class Lost extends Error {
  readonly how: LostHow
  // What a foreign answer's status was.
  readonly status: number | undefined
  // The seconds of its Retry-After.
  readonly waits: number | undefined
  constructor(how: LostHow, status?: number, waits?: number) {
    super(`no answer of the server's (${how})`)
    this.name = 'Lost'
    this.how = how
    this.status = status
    this.waits = waits
  }
}

// A date in Retry-After, or a proxy, is not believed for longer than a day.
const DAY = 24 * 60 * 60
// How many seconds Retry-After says to wait: it is a number of them, or a date by the clock of who says it.
export function waitOf(header: (name: string) => string | null): number | undefined {
  const said = header('Retry-After')
  if (!said) return undefined
  const date = () => Math.min(DAY, (Date.parse(said) - (Date.parse(header('Date') ?? '') || Date.now())) / 1000)
  const wait = Number.isNaN(Number(said)) ? date() : Number(said)
  return Number.isFinite(wait) && wait > 0 ? wait : undefined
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
  // Nobody waits for it (a poll).
  background?: boolean
  onProgress?: (loaded: number, total: number) => void
}

const API_HEADER = 'PetalBook-API'
const INSTANCE_HEADER = 'PetalBook-Instance'
export const REQUEST_NUMBER_HEADER = 'PetalBook-Request-Number'
const PASSED_ON = [API_HEADER, INSTANCE_HEADER, REQUEST_NUMBER_HEADER, 'Retry-After', 'Date', 'Location']

const { now } = clock

// Every request on its way.
const running = new Set<Run>()

// What a change on its way is, for whoever has to name what is waited for (a restart of the app, lib/appUpdate).
export type Work = 'save' | 'upload' | 'import' | 'export'
function workOf(url: string, o: Pick<Outgoing, 'method' | 'kind' | 'background'>): Work | null {
  if (o.background || o.kind === 'read' || o.kind === 'signIn' || o.kind === 'signOut') return null
  if (o.kind === 'upload') return 'upload'
  const path = url.split('?')[0]
  if (/\/import$/.test(path)) return 'import'
  return /\/(export|exports)$/.test(path) ? 'export' : 'save'
}
// Work that is under way from its start to its end, over the attempts it takes and the waits between them.
const held = new Set<{ work: Work }>()
export function holdWork(url: string, o: Parameters<typeof workOf>[1]): () => void {
  const work = workOf(url, o)
  if (!work) return () => {}
  const hold = { work }
  held.add(hold)
  return () => void held.delete(hold)
}
export function workUnderWay(): Work[] {
  const work = new Set<Work>([...held].map((h) => h.work))
  for (const run of running) if (run.work) work.add(run.work)
  return [...work]
}

// A request on its way: its timers, and the one place where it is ended.
class Run {
  readonly kind: Kind
  readonly again: boolean
  readonly work: Work | null
  started = now()
  // When a byte last moved, in either direction.
  moved = this.started
  // Ends the request itself; `over` is what whoever waits for it is told.
  readonly ctl = new AbortController()
  readonly over: Promise<never>
  answered = false
  private fail!: (e: unknown) => void
  private timer: ReturnType<typeof setTimeout> | undefined
  private hush: ReturnType<typeof setTimeout> | undefined
  private filled = 0
  private reserve = limits.reserve
  private readonly signal: AbortSignal | undefined
  private readonly person: boolean

  constructor(url: string, o: Outgoing) {
    this.work = workOf(url, o)
    this.kind = o.kind
    this.again = o.again === true
    this.signal = o.signal
    this.person = !o.background
    this.over = new Promise((_, no) => (this.fail = no))
    this.over.catch(() => undefined)
    this.signal?.addEventListener('abort', this.calledOff)
    if (this.signal?.aborted) this.calledOff()
  }

  // It goes out now.
  start() {
    this.started = this.moved = now()
    running.add(this)
    this.listen()
  }

  // Silence is a reason to ask whether the server is there, well before the request is given up.
  private listen() {
    this.hush = connection.later(() => {
      if (this.answered) return
      if (now() - this.moved >= limits.silence) connection.silent(this.person, this.started)
      this.listen()
    }, limits.silence)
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
    running.delete(this)
    clearTimeout(this.timer)
    clearTimeout(this.hush)
    this.signal?.removeEventListener('abort', this.calledOff)
  }

  within(ms: number) {
    clearTimeout(this.timer)
    this.timer = connection.later(() => this.end(new Lost('silent')), ms)
  }

  // Bytes moved.
  sent() {
    this.moved = now()
    connection.progress()
  }

  // Bytes of the body, on their way in: the reserve runs down with the time, and is filled by what arrives.
  received(bytes: number) {
    const t = now()
    if (bytes) this.sent()
    if (this.filled) this.reserve -= t - this.filled
    this.filled = t
    this.reserve = Math.min(limits.reserve, this.reserve + (bytes / 1024) * 1000)
    this.within(Math.max(0, this.reserve))
  }
}

// Whether the server gave this answer. A redirect is not followed, and never its own: the ones it sends are opened by
// the browser as pages.
function prove(run: Run, status: number, header: (name: string) => string | null, opaque = false) {
  if (opaque || header(API_HEADER) !== '1') {
    const waits = waitOf(header)
    throw new Lost('foreign', status, waits && Math.min(DAY, waits))
  }
  // How long it took is counted from the last byte that went out.
  const ms = now() - run.moved
  run.answered = true
  run.moved = now()
  connection.heard(header(INSTANCE_HEADER), ms)
}

// Over HTTP/1.1 a browser opens 6 connections to a server and no more, so six requests that hang would hold up a click.
// At most 4 reads run at once there: one connection is left for an event stream, and one for pings and changes.
// Where the protocol is not known there is no limit.
export const wire = {
  readsAtOnce(): number {
    if (globalThis.location?.protocol === 'http:') return 4
    const [page] = performance.getEntriesByType?.('navigation') ?? []
    return (page as { nextHopProtocol?: string } | undefined)?.nextHopProtocol?.startsWith('http/1') ? 4 : Infinity
  },
}
interface Waiting {
  run: Run
  since: number
  go: () => void
}
const queue: Waiting[] = []
let looking: ReturnType<typeof setTimeout> | undefined
const reads = () => [...running].filter((r) => r.kind === 'read')

// Who may go now: the newest first, which is what the person asked for last. The repeats, which wait a minute, hold at
// most half of the room.
function admit() {
  const most = wire.readsAtOnce()
  while (queue.length && reads().length < most) {
    const full = reads().filter((r) => r.again).length >= most / 2
    const at = queue.findLastIndex((w) => !w.run.again || !full)
    if (at < 0) break
    const [w] = queue.splice(at, 1)
    w.run.start()
    w.go()
  }
  clearTimeout(looking)
  looking = queue.length ? setTimeout(makeRoom, 1_000) : undefined
}
// A read that waits takes the place of one that has been silent for long, which is asked for again after it. One place in
// ten seconds is enough for a click to get through, and a server that is only slow is not asked for everything twice.
// A repeat keeps its place: it is the last time that is asked for.
let madeRoom = -Infinity
function makeRoom() {
  const t = now()
  const first = queue.some((w) => t - w.since >= 1_000)
  const [stuck] = reads()
    .filter((r) => !r.again && !r.answered && t - r.moved >= limits.reserve)
    .sort((a, b) => a.moved - b.moved)
  if (first && stuck && t - madeRoom >= limits.reserve) {
    madeRoom = t
    stuck.end(new Lost('yielded'))
  }
  admit()
}
async function turn(run: Run) {
  if (reads().length < wire.readsAtOnce() && !queue.length) return run.start()
  const w: Waiting = { run, since: now(), go: () => undefined }
  const mine = new Promise<void>((r) => (w.go = r))
  queue.push(w)
  admit()
  try {
    await Promise.race([mine, run.over])
  } catch (e) {
    const at = queue.indexOf(w)
    if (at >= 0) queue.splice(at, 1)
    throw e
  }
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
  prove(run, res.status, (h) => res.headers.get(h), res.type === 'opaqueredirect')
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
      prove(run, xhr.status, (h) => xhr.getResponseHeader(h))
      proved = true
    }
    run.ctl.signal.addEventListener('abort', () => xhr.abort())
    xhr.open(o.method, url)
    for (const [k, v] of Object.entries(o.headers)) xhr.setRequestHeader(k, v)
    // Once everything is out, the answer has a limit of its own; for a text the whole of it has one besides.
    const out = o.kind === 'text' ? limits.sending : limits[o.kind === 'long' ? 'long' : 'uploaded']
    // Until something is said of its way, silence means nothing (the apps' web view says nothing at all): it has the
    // time its size needs on the slowest line reckoned with, and then the answer's.
    run.within(out + sizeOf(o.body) * limits.textPerByte)
    xhr.upload.onprogress = (ev) => {
      if (proved) return
      run.sent()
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
  const run = new Run(url, o)
  if (o.signal?.aborted) return run.over
  const bytes = sizeOf(o.body)
  const large = !o.keepalive && (o.onProgress !== undefined || bytes > LARGE) && typeof XMLHttpRequest !== 'undefined'
  let whole: ReturnType<typeof setTimeout> | undefined
  try {
    if (o.kind === 'read' && wire.readsAtOnce() !== Infinity) await turn(run)
    else run.start()
    const limit = firstByte(o.kind, bytes, run.again, connection.state() === 'away')
    if (!large) run.within(limit)
    else if (o.kind === 'text') whole = connection.later(() => run.end(new Lost('silent')), limit)
    const sent = (large ? overXhr : overFetch)(url, o, run)
    sent.catch(() => undefined)
    return await Promise.race([sent, run.over])
  } catch (e) {
    // Called off by whoever asked. (What is ended here is told by `over` before the request itself is, and is first.)
    if (o.signal?.aborted) throw e
    const lost = e instanceof Lost ? e : new Lost('broken')
    if (lost.how !== 'away' && lost.how !== 'asleep') connection.failedOne(!o.background)
    throw lost
  } finally {
    clearTimeout(whole)
    run.done()
    admit()
  }
}

// Asks whether the server is there: no session, nothing read, a new value each time. An answer of its own with another
// status (429) proves it as well.
export async function ping(limitMs: number): Promise<Pinged> {
  // A phone's local place has no server to ask.
  if (inDevicePlace()) return { ok: true, instance: null, ms: 0 }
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
      headers: { [CLIENT_HEADER]: clientHeader() },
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

// Whether text is waiting to be sent, for a window nobody looks at (lib/connectionWatch sets it).
export const holding = { text: () => false }

export const connection = new Connection({
  ping,
  now,
  slept: clock.slept,
  random: Math.random,
  visible: () => globalThis.document?.visibilityState !== 'hidden',
  systemOffline: () => !inDevicePlace() && globalThis.navigator?.onLine === false,
  waiting: () => holding.text(),
})
// Nothing can be reached: what has been silent for long is over, what still moves is left alone.
connection.subscribe(() => {
  if (connection.state() !== 'away') return
  for (const run of [...running]) if (now() - run.moved >= pace.proof) run.end(new Lost('away'))
})
connection.onSleep(() => [...running].forEach((run) => run.end(new Lost('asleep'))))
