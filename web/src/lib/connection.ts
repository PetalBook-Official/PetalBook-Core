// Whether PetalBook can be reached, decided in one place (docs/design/connection.md). Only an answer proved to be the
// server's counts (api/exchange); what the browser says about being online is a hint, never the decision.
//
//   good   nothing speaks against it
//   doubt  something failed or hangs: a ping is asking
//   away   two pings failed (one, when the system says it is offline as well)
//
// Any answer of the server's, also a late one, makes it good again.

export type ConnectionState = 'good' | 'doubt' | 'away'
// Why it cannot be reached, as the last ping says it, and nothing else: no answer (a browser does not say more), an
// answer that is not the server's, a gateway's error.
export type AwayCause = 'none' | 'network' | 'server'
export type Pinged = { ok: true; instance: string | null; ms: number } | { ok: false; cause: AwayCause }

// In milliseconds.
export const pace = {
  // A suspicion nobody is waiting for: up to this at random, so that not every window asks at once.
  background: 3_000,
  first: 5_000,
  between: 2_000,
  second: 8_000,
  // While away: each wait is up to half longer or shorter at random; the last one repeats.
  away: [5_000, 10_000, 20_000, 40_000, 60_000],
  // In a window somebody looks at the wait is no longer than this, unless it is a server's fault: a ping that reaches
  // nothing costs nobody anything, and a network that returns is not always told of (a tunnel, a router).
  near: 15_000,
  awayPing: 10_000,
  // Bytes that arrived prove the connection for this long; a request that is silent for as long is ended when the
  // state becomes away.
  proof: 10_000,
  // After the computer slept nothing is judged for a while. A timer this late says that it did.
  wake: 5_000,
  asleep: 10_000,
  // An answer that took longer makes the connection a slow one, until this many in a row did not.
  slow: 2_000,
  quick: 3,
}

export interface ConnectionDeps {
  ping(limitMs: number): Promise<Pinged>
  // A clock that goes on while the computer sleeps, and that is never put back (lib/clock); and how much of its time
  // the timers of the page did not notice.
  now(): number
  slept(): number
  random(): number
  visible(): boolean
  systemOffline(): boolean
  // Whether text is waiting to be sent: a hidden window asks only then.
  waiting(): boolean
}

type Timer = ReturnType<typeof setTimeout>

export class Connection {
  private readonly deps: ConnectionDeps
  private current: ConnectionState = 'good'
  private why: AwayCause | null = null
  private running: string | null = null
  private restarted = false
  private pressed = false
  private slowly = false
  private quick = 0
  private proof = -Infinity
  private lastAnswer = -Infinity
  private quietUntil = -Infinity
  // How often the computer slept, and the time asleep that is known.
  private naps = 0
  private asleep: number
  // One ping at a time, shared by all; and the next one.
  private asking = false
  private next: Timer | undefined
  private failed = 0
  private step = 0
  private readonly waiters = new Set<(reached: boolean) => void>()
  private readonly changed = new Set<() => void>()
  private readonly back = new Set<(serverWasAway: boolean) => void>()
  private readonly troubles = new Set<() => void>()
  private readonly sleeps = new Set<() => void>()

  constructor(deps: ConnectionDeps) {
    this.deps = deps
    this.asleep = deps.slept()
  }

  state = (): ConnectionState => this.current
  cause = (): AwayCause | null => (this.current === 'away' ? this.why : null)
  slow = (): boolean => this.slowly
  // The running server, as its last answer named it (PetalBook-Instance).
  instance = (): string | null => this.running

  // The state, the cause or the slowness changed.
  subscribe = (fn: () => void): (() => void) => this.on(this.changed, fn)
  // It can be reached again after it could not. `serverWasAway` when that was the server's doing and nobody pressed
  // anything: then every window comes back at once, and each spreads what it asks for.
  onBack = (fn: (serverWasAway: boolean) => void): (() => void) => this.on(this.back, fn)
  // A request or a ping failed.
  onTrouble = (fn: () => void): (() => void) => this.on(this.troubles, fn)
  // The computer slept: what was on its way before is over.
  onSleep = (fn: () => void): (() => void) => this.on(this.sleeps, fn)

  private on<F>(set: Set<F>, fn: F) {
    set.add(fn)
    return () => void set.delete(fn)
  }

  // An answer of the server's, `ms` after it was asked for. Only a ping's says that the line is slow: another one may
  // take long because the server had much to do.
  heard(instance: string | null, ms: number, ping = false) {
    if (instance) {
      if (this.running !== null && this.running !== instance) this.restarted = true
      this.running = instance
    }
    this.proof = this.lastAnswer = this.deps.now()
    const wasSlow = this.slowly
    this.quick = ms < pace.slow ? this.quick + 1 : 0
    if (ping && ms > pace.slow) this.slowly = true
    if (this.quick >= pace.quick) this.slowly = false
    if (this.current === 'good') {
      this.restarted = false
      if (wasSlow !== this.slowly) this.tell()
      return
    }
    const away = this.current === 'away'
    const serverWasAway = !this.pressed && (this.restarted || this.why === 'server')
    this.current = 'good'
    this.why = null
    this.restarted = this.pressed = false
    this.failed = this.step = 0
    clearTimeout(this.next)
    this.next = undefined
    this.answer(true)
    this.tell()
    if (away) this.back.forEach((fn) => fn(serverWasAway))
  }

  // Bytes of an answer, or of an upload on its way out: no reason for doubt while they move.
  progress() {
    this.proof = this.deps.now()
  }
  // Something arrived after `since`, and not long ago: the connection works, whatever became of one request.
  private proved = (since: number) => this.proof > since && this.deps.now() - this.proof < pace.proof

  // A request got no answer. `person` when somebody waits for it.
  failedOne(person: boolean) {
    this.noticeSleep()
    this.troubles.forEach((fn) => fn())
    this.suspect(person)
  }
  // It is silent, and may still be answered.
  silent(person: boolean, since: number) {
    if (!this.proved(since)) this.suspect(person)
  }
  private suspect(person: boolean) {
    if (this.current === 'away') return
    if (this.current === 'good') {
      this.current = 'doubt'
      this.failed = 0
      this.tell()
      this.ask(person ? 0 : this.deps.random() * pace.background)
    } else if (person && this.failed === 0) this.ask(0)
  }

  // The network changed, the window is looked at again, or somebody pressed Try again: asks now, unless all is well.
  check(person = false) {
    if (this.deps.visible()) this.noticeSleep()
    if (this.current === 'good') return
    if (person) this.pressed = true
    if (this.current === 'away') this.step = 0
    this.ask(0)
  }

  // Whether the server can be reached, once that is decided.
  decided(): Promise<boolean> {
    if (this.current !== 'doubt') return Promise.resolve(this.current === 'good')
    return new Promise((r) => this.waiters.add(r))
  }

  // Asks now while away, for something that is not sent before the server answers. `person` when somebody pressed
  // something, and not when the app stores by itself.
  knock(person = true): Promise<boolean> {
    if (this.current !== 'away') return this.decided()
    return new Promise((r) => {
      this.waiters.add(r)
      this.check(person)
    })
  }

  // For a poll while away: asks if nothing else is going to. That is so in a hidden window, whose polls (the notices a
  // person wants while looking elsewhere) are then what finds the server again.
  wonder(): Promise<boolean> {
    if (this.current !== 'away') return this.decided()
    if (this.asking || this.next !== undefined) return Promise.resolve(false)
    return new Promise((r) => {
      this.waiters.add(r)
      this.ask(0)
    })
  }

  // A timer that notices when it comes far too late: the computer slept meanwhile. (Not one of a window that was hidden,
  // whose timers the browser holds back.) Where timers stand still during sleep it is not late, but the clock went on.
  later(fn: () => void, ms: number): Timer {
    const due = this.deps.now() + ms
    const seen = this.deps.visible()
    const { naps } = this
    return setTimeout(() => {
      this.noticeSleep()
      if (naps === this.naps && seen && this.deps.visible() && this.deps.now() - due > pace.asleep) this.woke()
      fn()
    }, ms)
  }

  private noticeSleep() {
    const all = this.deps.slept()
    const slept = all - this.asleep
    this.asleep = all
    if (slept > pace.asleep) this.woke()
  }

  woke() {
    this.naps++
    this.quietUntil = this.deps.now() + pace.wake
    this.proof = this.lastAnswer = -Infinity
    this.sleeps.forEach((fn) => fn())
    if (this.current === 'good') {
      this.current = 'doubt'
      this.failed = 0
      this.tell()
    }
    this.ask(0)
  }

  private tell() {
    this.changed.forEach((fn) => fn())
  }
  private answer(reached: boolean) {
    const all = [...this.waiters]
    this.waiters.clear()
    all.forEach((fn) => fn(reached))
  }

  // Whether the server can be reached now, for something that cannot be taken back: it is asked, also when all seems well.
  sure(): Promise<boolean> {
    if (this.current === 'away') return this.knock()
    this.suspect(true)
    return this.decided()
  }
  // It answered no longer than this ago. (Not `proof`: that holds what goes out as well.)
  heardWithin = (ms: number): boolean => this.current === 'good' && this.deps.now() - this.lastAnswer < ms

  // The next ping, `ms` from now.
  private ask(ms: number) {
    if (this.asking) return
    clearTimeout(this.next)
    if (ms <= 0) {
      this.next = undefined
      void this.ping()
    } else this.next = this.later(() => void this.ping(), ms)
  }

  private async ping() {
    if (this.asking || this.current === 'good') return
    this.next = undefined
    const away = this.current === 'away'
    const since = this.deps.now()
    const p = this.deps.ping(away ? pace.awayPing : this.failed ? pace.second : pace.first)
    this.asking = true
    const r = await p
    this.asking = false
    if (r.ok) {
      this.heard(r.instance, r.ms, true)
      return
    }
    // Something else was answered meanwhile: that is newer.
    if (this.state() === 'good') return
    this.troubles.forEach((fn) => fn())
    if (this.current === 'away') {
      this.answer(false)
      if (this.why !== r.cause) {
        this.why = r.cause
        this.tell()
      }
      return this.wait()
    }
    const quiet = this.quietUntil - this.deps.now()
    if (quiet > 0) return this.ask(quiet)
    if (this.proved(since)) {
      // Something of the server's is arriving: the ping was unlucky.
      this.current = 'good'
      this.failed = 0
      this.answer(true)
      return this.tell()
    }
    if (++this.failed < 2 && !this.deps.systemOffline()) return this.ask(pace.between)
    this.current = 'away'
    this.why = r.cause
    this.step = 0
    this.answer(false)
    this.tell()
    this.wait()
  }

  // While away: the next ping, later each time. A hidden window with nothing to send asks when it is looked at again.
  private wait() {
    if (!this.deps.visible() && !this.deps.waiting()) return
    const longest = this.deps.visible() && this.why !== 'server' ? pace.near : Infinity
    const ms = Math.min(pace.away[Math.min(this.step++, pace.away.length - 1)]!, longest)
    this.ask(ms * (0.5 + this.deps.random()))
  }
}
