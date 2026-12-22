// Whether PetalBook can be reached. Only an answer proved to be the server's counts (api/exchange).

export type PingCause = 'none' | 'network' | 'server'
export type Pinged = { ok: true; instance: string | null; ms: number } | { ok: false; cause: PingCause }

const PING_MS = 8_000

export class Connection {
  private running: string | null = null
  private why: PingCause | null = null
  private asking: Promise<boolean> | null = null

  private readonly deps: { ping(limitMs: number): Promise<Pinged> }

  constructor(deps: { ping(limitMs: number): Promise<Pinged> }) {
    this.deps = deps
  }

  // The running server, as its last answer named it (PetalBook-Instance).
  instance = (): string | null => this.running

  // Why it cannot be reached, as the last ping says it; null while it can.
  cause = (): PingCause | null => this.why

  // An answer of the server's.
  heard(instance: string | null) {
    if (instance) this.running = instance
    this.why = null
  }

  // Whether the server answers now. One ping at a time, shared by all who ask.
  reach(): Promise<boolean> {
    this.asking ??= this.deps
      .ping(PING_MS)
      .then((p) => {
        if (p.ok) this.heard(p.instance)
        else this.why = p.cause
        return p.ok
      })
      .finally(() => (this.asking = null))
    return this.asking
  }
}
