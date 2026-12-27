// A phone's local place has no server (docs/api.md, "A phone without an account"): every address the client makes there
// begins with `/device/api`. This calls every function of every module of the client, with a stand-in shell that says
// the page is that place, and looks at where each went.

import { afterAll, describe, expect, it, vi } from 'vitest'

const asked = vi.hoisted(() => {
  const asked: string[] = []
  ;(window as { petalbookShell?: unknown }).petalbookShell = {
    bridge: 1,
    platform: 'ios',
    os: 'ios',
    place: 'local',
    calls: ['places.list', 'places.open'],
    events: [],
    call: () => Promise.resolve([]),
    on: () => () => {},
  }
  const note = (url: unknown) => void asked.push(String(url))
  vi.stubGlobal('fetch', (url: unknown) => {
    note(url)
    return Promise.resolve(
      new Response('{}', { headers: { 'PetalBook-API': '1', 'Content-Type': 'application/json' } }),
    )
  })
  vi.stubGlobal(
    'XMLHttpRequest',
    class {
      open(_: string, url: string) {
        note(url)
        throw new Error('no XMLHttpRequest here')
      }
    },
  )
  vi.stubGlobal(
    'EventSource',
    class {
      constructor(url: string) {
        note(url)
      }
      addEventListener() {}
      close() {}
    },
  )
  return asked
})

const modules = import.meta.glob<Record<string, unknown>>(
  ['./*.ts', '!./*.test.ts', '!./hooks.ts', '!./exchange.ts', '!./engine.ts', '!./deviceLocal.ts'],
  { eager: true },
)

// (Not the two transports, exchange and engine: they go where they are told. Nor deviceLocal: it is the account place's way
// to this engine, and useCopier gives nobody in the local place.)

// What a parameter may be: a name, or an object with the fields the functions read.
const bag = { id: 'i', folder: 'f', from: 'a', to: 'b', name: 'n', scope: 'site', ids: ['i'], op: 'move', kind: 'k' }
const file = new Blob(['x'], { type: 'image/png' })
const ARGS: unknown[][] = [
  ['s', 'a', 'b', 'c'],
  [bag, bag, bag],
  ['s', file, 'n'],
  [file, bag],
]

const addresses: string[] = []
async function walk(value: unknown, depth: number, seen: Set<unknown>): Promise<void> {
  if (typeof value === 'string') return void (/^(\/device(\/local)?)?\/api\/./.test(value) && addresses.push(value))
  if (value === null || typeof value !== 'object' || depth > 2 || seen.has(value)) return
  seen.add(value)
  for (const [name, v] of Object.entries(value)) {
    if (typeof v !== 'function') await walk(v, depth + 1, seen)
    else if (!/^(use|[A-Z])/.test(name)) await call(v as (...a: unknown[]) => unknown, depth, seen)
  }
}
async function call(fn: (...a: unknown[]) => unknown, depth: number, seen: Set<unknown>) {
  for (const args of ARGS) {
    try {
      const out = fn(...args)
      if (out instanceof Promise) await Promise.race([out.catch(() => {}), new Promise((r) => setTimeout(r, 20))])
      else await walk(out, depth + 1, seen)
    } catch {
      // Not the arguments it takes.
    }
  }
}

afterAll(() => {
  delete (window as { petalbookShell?: unknown }).petalbookShell
  vi.unstubAllGlobals()
})

describe("the client in a phone's local place", () => {
  it('sends a file in parts, and then names the upload, by the route it is for', async () => {
    const { api, spaceApi } = await import('./client')
    asked.length = 0
    await spaceApi('s').importMarkdown(file, { folder: 'f', name: 'n.md' })
    await api.setSpaceIconImage('s', file)
    await spaceApi('s').uploadAsset('p', file, 'a.png')
    expect(asked.map((u) => u.replace(/uploads\/.*/, 'uploads/…'))).toEqual([
      '/device/api/spaces/s/uploads/…',
      '/device/api/spaces/s/import?folder=f&name=n.md',
      '/device/api/spaces/s/uploads/…',
      '/device/api/spaces/s/icon',
      '/device/api/spaces/s/uploads/…',
      '/device/api/spaces/s/pages/p/assets?name=a.png',
    ])
  })

  it('names files, exports and pictures there, and asks no server whether it is there', async () => {
    const { exportUrl, fileUrl, ownAddress } = await import('./client')
    const { ping, connection } = await import('./exchange')
    expect(fileUrl('s', '/assets/a b.png')).toBe('/device/api/spaces/s/files/assets/a%20b.png')
    expect(exportUrl('s', { folder: '' }, 'md')).toBe('/device/api/spaces/s/export?folder=&format=md')
    expect(ownAddress('/api/avatars/spaces/s?v=1')).toBe('/device/api/avatars/spaces/s?v=1')
    asked.length = 0
    expect(await ping(1000)).toMatchObject({ ok: true })
    window.dispatchEvent(new Event('offline'))
    expect(connection.state()).toBe('good')
    expect(asked).toEqual([])
  })

  // Last: it calls the client's setters too, with what is not theirs.
  it('asks nothing but its engine, whatever is called', async () => {
    const seen = new Set<unknown>()
    for (const module of Object.values(modules)) await walk({ ...module }, 0, seen)
    // Enough was called for this to say something.
    expect(asked.length).toBeGreaterThan(300)
    expect(addresses.length).toBeGreaterThan(5)
    expect([...asked, ...addresses].filter((url) => !url.startsWith('/device/api/'))).toEqual([])
  }, 60_000)

  it('has no address written out beside that one', () => {
    const sources = import.meta.glob<string>(
      ['../**/*.{ts,tsx}', '!../**/*.test.*', '!../testing/**', '!./fixtures/**', '!../editor/modelHarness.ts'],
      { eager: true, query: '?raw', import: 'default' },
    )
    const written = Object.entries(sources)
      .flatMap(([path, text]) =>
        text
          .split('\n')
          .filter((line) => /['"`]\/api\//.test(line) && !/^\s*\/\//.test(line))
          .map((line) => `${path}: ${line.trim()}`),
      )
      // The base itself, the engine's own answers, and the ping, which the local place does not send.
      .filter((l) => !/client\.ts: .*(startsWith\('\/api\/|'\/api\/spaces\/)|exchange\.ts: .*\/api\/ping/.test(l))
    expect(written).toEqual([])
  })
})
