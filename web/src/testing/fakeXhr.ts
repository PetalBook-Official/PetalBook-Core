// An XMLHttpRequest for tests: the request goes to `globalThis.fetch` (so whatever answers or notes fetch sees it), and the
// test decides what the upload reports on the way. jsdom's own XMLHttpRequest would go to the network.

type Handler = ((ev: { loaded: number; total: number; lengthComputable: boolean }) => void) | null

export class FakeXhr {
  // Called when a request is sent, before it goes on; the test can report progress and hold the request here.
  static onSend: ((x: FakeXhr) => void | Promise<void>) | null = null
  static sent: FakeXhr[] = []

  method = ''
  url = ''
  status = 0
  responseText = ''
  readonly requestHeaders: Record<string, string> = {}
  private responseHeaders = new Headers()
  private controller = new AbortController()
  onload: (() => void) | null = null
  onerror: (() => void) | null = null
  onabort: (() => void) | null = null
  upload: { onprogress: Handler } = { onprogress: null }
  body: unknown
  private done = false

  open(method: string, url: string) {
    this.method = method
    this.url = url
  }
  setRequestHeader(name: string, value: string) {
    this.requestHeaders[name] = value
  }
  getResponseHeader(name: string) {
    return this.responseHeaders.get(name)
  }
  progress(loaded: number, total: number) {
    this.upload.onprogress?.({ loaded, total, lengthComputable: true })
  }
  abort() {
    if (this.done) return
    this.done = true
    this.controller.abort()
    this.onabort?.()
  }
  send(body?: unknown) {
    this.body = body
    FakeXhr.sent.push(this)
    void (async () => {
      try {
        await FakeXhr.onSend?.(this)
        if (this.done) return
        const res = await globalThis.fetch(this.url, {
          method: this.method,
          headers: this.requestHeaders,
          body: body as BodyInit,
          signal: this.controller.signal,
        })
        if (this.done) return
        this.responseHeaders = res.headers
        this.status = res.status
        this.responseText = await res.text()
        this.done = true
        this.onload?.()
      } catch {
        if (this.done) return
        this.done = true
        this.onerror?.()
      }
    })()
  }
}

// Puts the fake in place; returns what puts the real one back.
export function installFakeXhr(): () => void {
  const real = globalThis.XMLHttpRequest
  FakeXhr.sent = []
  FakeXhr.onSend = null
  globalThis.XMLHttpRequest = FakeXhr as unknown as typeof XMLHttpRequest
  return () => {
    globalThis.XMLHttpRequest = real
    FakeXhr.onSend = null
  }
}
