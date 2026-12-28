// @vitest-environment jsdom
import { QueryClient } from '@tanstack/react-query'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { connection } from '@/api/exchange'
import { installFakeShell, type FakeShell } from '@/testing/fakeShell'
import { memoryFiles } from '@/testing/memoryFiles'
import { memoryShelf } from '@/testing/memoryShelf'
import * as sides from './deviceSides'
import * as engine from './engineStorage'
import { patience, useFiles } from './fileShelf'
import { followAnswers, pacing as answers, startFromDevice, useShelf } from './lastAnswers'
import { keepAttachments, removeAttachments } from './deviceStorage'
import {
  clearFiles,
  fileHere,
  forgetEngine,
  keepFilesBy,
  MOST_FILE,
  noteGone,
  noteOpened,
  pacing,
  sizeOfFiles,
} from './openedFiles'
import { noteSince, takenNow, type Change } from './sinceDevice'

// The files that were opened in a space that is not kept on the device (docs/design/apps.md §9.5).

const URL_OF = (path: string, space = 's') => `/api/spaces/${space}/files${path}`
const PHOTO = '/assets/P/photo.png'

let files: ReturnType<typeof memoryFiles>
let shell: FakeShell | undefined
let main: QueryClient
let org: QueryClient
// What the server has, and whether the HTTP cache has it (what was shown before).
let server: Record<string, { body?: string; etag?: string; type?: string; status?: number; length?: number }>
let cached: Set<string>
let asked: { url: string; cache?: string; match: string | null }[]
let allowed: boolean

const space = (id: string, more: object = {}) => ({ id, name: id, role: 'owner', permissions: ['read'], ...more })
const session = (id: string) => ({ mode: 'accounts', user: { id } })
const spaces = (...list: object[]) => org.setQueryData(['spaces'], { spaces: list })
const settled = () => new Promise((r) => setTimeout(r, 30))
// Opened by a link; `show`: shown as a picture.
async function open(url: string) {
  noteOpened(url)
  await settled()
}
async function show(url: string) {
  noteOpened(url, { since: Date.now() })
  await settled()
}
const keys = () => [...files.rows.keys()].map((k) => k.split('|').slice(3).join('|')).sort()
const textOf = async (url: string) => (await fileHere(url))?.text() ?? null

beforeEach(async () => {
  localStorage.clear()
  localStorage.setItem('pb.signedIn', 'A')
  shell = installFakeShell({ platform: 'ios' })
  files = memoryFiles()
  useFiles(files)
  useShelf(memoryShelf())
  pacing.network = 0
  answers.settle = 0
  server = { [URL_OF(PHOTO)]: { body: 'one', etag: '"1"', type: 'image/png' } }
  cached = new Set()
  asked = []
  allowed = true
  vi.spyOn(connection, 'state').mockReturnValue('good')
  vi.stubGlobal('fetch', async (url: string, init: RequestInit = {}) => {
    if (url.endsWith('/api/settings'))
      return new Response(JSON.stringify({ features: { 'features.offline': allowed } }), {
        headers: { 'Content-Type': 'application/json', 'PetalBook-API': '1' },
      })
    const match = new Headers(init.headers).get('If-None-Match')
    asked.push({ url, cache: init.cache, match })
    if (init.cache === 'only-if-cached' && !cached.has(url)) throw new TypeError('Failed to fetch')
    const has = server[url]
    if (!has || has.status) return new Response(null, { status: has?.status ?? 404 })
    if (match !== null && match === has.etag) return new Response(null, { status: 304 })
    return new Response(has.body, {
      headers: {
        'Content-Type': has.type ?? 'application/octet-stream',
        'Content-Disposition': `inline; filename*=UTF-8''${encodeURIComponent(url.split('/').at(-1)!)}`,
        'Content-Length': String(has.length ?? has.body!.length),
        ...(has.etag ? { ETag: has.etag } : {}),
      },
    })
  })
  main = new QueryClient()
  org = new QueryClient()
  await startFromDevice(main)
  main.setQueryData(['session'], session('A'))
  followAnswers(org, 'A', 'org')
  org.setQueryData(['settings', 'features', 'A'], { features: {} })
  spaces(space('s'), space('t'))
})
afterEach(() => {
  main.setQueryData(['session'], { mode: 'accounts', user: null })
  main.clear()
  org.clear()
  useFiles(null)
  useShelf(null)
  shell?.remove()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('what is kept', () => {
  it('a file that was opened, with its name and type, and not one that was not', async () => {
    await open(URL_OF(PHOTO))
    const file = await fileHere(URL_OF(PHOTO))
    expect([file!.name, file!.type, await file!.text()]).toEqual(['photo.png', 'image/png', 'one'])
    expect(await fileHere(URL_OF('/assets/P/other.png'))).toBeNull()
    expect(await fileHere(URL_OF(PHOTO, 't'))).toBeNull()
  })

  it('nothing is asked of the server for a picture its answer is still there of', async () => {
    cached.add(URL_OF(PHOTO))
    await show(URL_OF(PHOTO))
    expect(asked.map((a) => a.cache)).toEqual(['only-if-cached'])
    expect(await textOf(URL_OF(PHOTO))).toBe('one')
    await show(URL_OF(PHOTO))
    expect(asked.map((a) => a.cache)).toEqual(['only-if-cached', 'only-if-cached'])
  })

  it('a file opened by a link is asked of the server, as the answer that is still there may be an older one', async () => {
    const Z = URL_OF('/assets/P/a.zip')
    server[Z] = { body: 'one', etag: '"1"' }
    await open(Z)
    const real = fetch
    vi.stubGlobal('fetch', async (url: string, init: RequestInit = {}) =>
      init.cache === 'only-if-cached'
        ? new Response('one', { headers: { ETag: '"1"', 'Content-Disposition': 'attachment' } })
        : real(url, init),
    )
    server[Z] = { body: 'two', etag: '"2"' }
    await open(Z)
    expect(await textOf(Z)).toBe('two')
    // Nor does an older picture that is still there take the place of a newer one.
    await show(Z)
    expect(await textOf(Z)).toBe('two')
    expect([...files.rows.values()][0]!.etag).toBe('"2"')
  })

  it('what the server did not confirm is no newer for having been shown', async () => {
    cached.add(URL_OF(PHOTO))
    await show(URL_OF(PHOTO))
    const row = () => [...files.rows.values()][0]!
    row().at = 1000
    row().used = 1000
    await show(URL_OF(PHOTO))
    expect(row().at).toBe(1000)
    expect(row().used).toBeGreaterThan(1000)
    // Something was changed here since: the server is asked.
    noteSince('A', 's', takenNow({ gone: ['Q'] }, false))
    await show(URL_OF(PHOTO))
    expect(asked.at(-1)!.match).toBe('"1"')
    expect(row().at).toBeGreaterThan(1000)
  })

  it('no more than two are read at once, and all of them in the end', async () => {
    let now = 0
    let most = 0
    const real = fetch
    vi.stubGlobal('fetch', async (url: string, init: RequestInit = {}) => {
      if (!url.includes('/files/')) return real(url, init)
      most = Math.max(most, ++now)
      const body = new ReadableStream({
        async start(c) {
          await new Promise((r) => setTimeout(r, 1))
          c.enqueue(new Uint8Array([1, 2, 3]))
          c.enqueue(new Uint8Array([4, 5]))
          c.close()
          now--
        },
      })
      const length = url.includes('/1') ? { 'Content-Length': '5' } : undefined
      return new Response(body, { headers: { ETag: '"1"', 'Content-Disposition': 'inline', ...length } })
    })
    for (let i = 0; i < 20; i++) noteOpened(URL_OF(`/assets/P/${i}.png`), { since: Date.now() })
    await vi.waitFor(() => expect(files.rows.size).toBe(20))
    expect(most).toBe(2)
    for (const r of files.rows.values()) expect([...new Uint8Array(r.data)]).toEqual([1, 2, 3, 4, 5])
  })

  it('a file that is here already is asked for by its version, and replaced by a new one', async () => {
    await open(URL_OF(PHOTO))
    asked = []
    await open(URL_OF(PHOTO))
    expect(asked.at(-1)!.match).toBe('"1"')
    expect(await textOf(URL_OF(PHOTO))).toBe('one')
    server[URL_OF(PHOTO)] = { body: 'two', etag: '"2"' }
    await open(URL_OF(PHOTO))
    expect(await textOf(URL_OF(PHOTO))).toBe('two')
  })

  it('no film and no sound, by its name or by its type, and nothing over 25 MB', async () => {
    for (const name of ['a.mp4', 'b.MOV', 'c.mp3']) await open(URL_OF(`/assets/P/${name}`))
    expect(asked).toEqual([])
    server[URL_OF('/assets/P/d.bin')] = { body: 'x', type: 'video/mp4' }
    server[URL_OF('/assets/P/e.zip')] = { body: 'x', length: MOST_FILE + 1 }
    await open(URL_OF('/assets/P/d.bin'))
    await open(URL_OF('/assets/P/e.zip'))
    expect(asked.length).toBe(2)
    expect(files.rows.size).toBe(0)
  })

  it('on a metered connection only what is still there without downloading it again', async () => {
    vi.stubGlobal('navigator', { ...navigator, onLine: true, connection: { type: 'cellular' } })
    await show(URL_OF(PHOTO))
    await open(URL_OF(PHOTO))
    expect(asked.map((a) => a.cache)).toEqual(['only-if-cached'])
    expect(files.rows.size).toBe(0)
    cached.add(URL_OF(PHOTO))
    await show(URL_OF(PHOTO))
    expect(files.rows.size).toBe(1)
    // One that was replaced since goes, and the new one is not downloaded for this.
    server[URL_OF(PHOTO)] = { body: 'two', etag: '"2"' }
    await open(URL_OF(PHOTO))
    expect(files.rows.size).toBe(0)
  })

  it('nothing in a browser, of a space on the device, of one without access, or of an organization that forbids it', async () => {
    const isKept = vi.spyOn(sides, 'isKept').mockReturnValue(true)
    await open(URL_OF(PHOTO))
    isKept.mockReturnValue(false)
    spaces(space('t'))
    await open(URL_OF(PHOTO))
    spaces(space('s', { view: true }))
    await open(URL_OF(PHOTO))
    spaces(space('s'))
    org.setQueryData(['settings', 'features', 'A'], { features: { 'features.offline': false } })
    await open(URL_OF(PHOTO))
    org.setQueryData(['settings', 'features', 'A'], { features: {} })
    shell!.remove()
    await open(URL_OF(PHOTO))
    expect(files.rows.size).toBe(0)
    expect(asked).toEqual([])
  })

  it('a device without room is no fault, and half of what is kept goes', async () => {
    await open(URL_OF(PHOTO))
    files.full = true
    const trim = vi.spyOn(files, 'trim')
    server[URL_OF('/assets/P/b.png')] = { body: 'b' }
    await open(URL_OF('/assets/P/b.png'))
    expect(trim.mock.calls[0]![0]).toBe(100 * 1024 * 1024)
    expect(keys()).toEqual([`s|${PHOTO}`])
  })
})

describe('a picture of which the web view has the new version', () => {
  const NEW = URL_OF(PHOTO)
  beforeEach(async () => {
    await show(NEW)
    server[NEW] = { body: 'two', etag: '"2"' }
    cached.add(NEW)
    asked = []
  })
  it.each([true, false])(
    'is kept from there once the server has said that it is the new one (metered: %s)',
    async (is) => {
      if (is) vi.stubGlobal('navigator', { ...navigator, onLine: true, connection: { type: 'cellular' } })
      await show(NEW)
      expect(await textOf(NEW)).toBe('two')
      expect(asked.map((a) => a.cache)).toEqual(['only-if-cached', 'no-store', 'only-if-cached'])
    },
  )
})

describe('what goes', () => {
  const both = async () => {
    server[URL_OF(PHOTO, 't')] = { body: 'other', etag: '"9"' }
    await open(URL_OF(PHOTO))
    await open(URL_OF(PHOTO, 't'))
    expect(keys()).toEqual([`s|${PHOTO}`, `t|${PHOTO}`])
  }

  it('all of it with a sign-out, or a session that ended', async () => {
    await both()
    main.setQueryData(['session'], { mode: 'accounts', user: null })
    await settled()
    expect(files.rows.size).toBe(0)
    expect(await fileHere(URL_OF(PHOTO))).toBeNull()
  })

  it('all of it when another person signs in, who is shown none', async () => {
    await both()
    main.setQueryData(['session'], session('B'))
    expect(await fileHere(URL_OF(PHOTO))).toBeNull()
    await settled()
    expect(files.rows.size).toBe(0)
  })

  it('all of it at a start where nobody is signed in', async () => {
    await both()
    localStorage.removeItem('pb.signedIn')
    await startFromDevice(new QueryClient())
    await settled()
    expect(files.rows.size).toBe(0)
  })

  it('those of a space the server does not give any more, and not the others', async () => {
    await both()
    await settled()
    spaces(space('t'))
    await settled()
    expect(keys()).toEqual([`t|${PHOTO}`])
  })

  it('a file that is on its way as the person signs out is not kept', async () => {
    noteOpened(URL_OF(PHOTO))
    main.setQueryData(['session'], { mode: 'accounts', user: null })
    await settled()
    expect(files.rows.size).toBe(0)
  })

  it.each([403, 404, 410])('one the server refuses with %i', async (status) => {
    await open(URL_OF(PHOTO))
    server[URL_OF(PHOTO)] = { status }
    await open(URL_OF(PHOTO))
    expect(files.rows.size).toBe(0)
  })

  it('that file alone, and not one whose name begins as its does', async () => {
    for (const name of ['a', 'a.png']) {
      server[URL_OF(`/x/${name}`)] = { body: name }
      await open(URL_OF(`/x/${name}`))
    }
    server[URL_OF('/x/a')] = { status: 404 }
    await open(URL_OF('/x/a'))
    expect(keys()).toEqual(['s|/x/a.png'])
    await open(URL_OF('/x/a.png'))
    noteGone(URL_OF('/x/a.p'))
    await settled()
    expect(keys()).toEqual(['s|/x/a.png'])
  })

  const changed = async (change: Change) => {
    const since = takenNow(change, false)
    noteSince('A', 's', since)
    await sides.pagesChanged('A', 's', since)
    await settled()
  }
  it('those of a page that was deleted here', async () => {
    await both()
    await changed({ gone: ['P'] })
    expect(await fileHere(URL_OF(PHOTO))).toBeNull()
    expect(keys()).toEqual([`t|${PHOTO}`])
  })

  it.each([
    ['a file', undefined],
    ['a picture', { since: 0 }],
  ])('%s that is still on its way as its page is deleted here', async (_, picture) => {
    if (picture) {
      cached.add(URL_OF(PHOTO))
      picture.since = Date.now()
    }
    let go = () => {}
    const answered = new Promise<void>((r) => (go = r))
    const real = fetch
    vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
      const res = await real(url, init)
      if (url.includes('/files/')) await answered
      return res
    })
    noteOpened(URL_OF(PHOTO), picture)
    await settled()
    await changed({ gone: ['P'] })
    go()
    await settled()
    expect(await fileHere(URL_OF(PHOTO))).toBeNull()
  })

  it('a file beside a page is where its folder is now, and not there once the folder was deleted', async () => {
    const at = (folder: string) => URL_OF(`/${folder}/plan.pdf`)
    server[at('a/b')] = { body: 'plan' }
    await open(at('a/b'))
    await changed({ from: 'a', to: 'c' })
    expect(await textOf(at('c/b'))).toBe('plan')
    expect(await textOf(at('a/b'))).toBeNull()
    await changed({ goneUnder: 'c' })
    expect(await textOf(at('c/b'))).toBeNull()
  })

  it('the least recently opened over 200 MB, or over a smaller limit the person chose', async () => {
    const one = (n: number, used: number) => {
      const key = `A|t|org|s|/assets/P/${n}`
      files.rows.set(key, {
        key,
        etag: null,
        type: '',
        name: '',
        at: 1,
        used,
        bytes: 60 << 20,
        data: new ArrayBuffer(0),
      })
    }
    for (let n = 1; n <= 4; n++) one(n, n)
    await open(URL_OF(PHOTO))
    expect(keys()).toEqual([`s|/assets/P/2`, `s|/assets/P/3`, `s|/assets/P/4`, `s|${PHOTO}`])
    expect(await sizeOfFiles()).toBe((180 << 20) + 3)
    const freed = await keepFilesBy({ limit: 100 << 20, keepDays: 0, bytes: 0 })
    expect(freed).toBe(120 << 20)
    // No limit for the engine is still this one here.
    await keepFilesBy({ limit: 0, keepDays: 0, bytes: 0 })
    files.rows.clear()
    for (let n = 1; n <= 4; n++) one(n, n)
    await open(URL_OF(PHOTO))
    expect(await sizeOfFiles()).toBe((180 << 20) + 3)
  })

  describe('beside the engine’s downloaded attachments', () => {
    const MB = 1024 * 1024
    const kept = (n: number, used: number) => {
      const key = `A|t|org|s|/assets/P/${n}`
      const row = { key, etag: null, type: '', name: '', at: 1, used, bytes: 60 * MB }
      files.rows.set(key, { ...row, data: new ArrayBuffer(0) })
    }
    const engineSays = (bytes: number, limit: number) => {
      const attachments = { bytes, removable: bytes, limit, keepDays: 0 }
      return vi
        .spyOn(engine, 'storageHere')
        .mockResolvedValue({ measured: 1, measuring: false, base: 0, spaces: [], attachments })
    }
    beforeEach(() => {
      pacing.engine = 0
      vi.spyOn(engine, 'asksHere').mockReturnValue(true)
      for (let n = 1; n <= 4; n++) kept(n, n)
    })

    it('both together stay within the chosen limit as a file is kept', async () => {
      engineSays(430 * MB, 500 * MB)
      await open(URL_OF(PHOTO))
      expect(keys()).toEqual([`s|/assets/P/4`, `s|${PHOTO}`])
    })
    it('nothing is kept, nor downloaded again, where the engine’s take all of it', async () => {
      engineSays(510 * MB, 500 * MB)
      await open(URL_OF(PHOTO))
      expect(files.rows.size).toBe(0)
      expect(asked).toEqual([])
    })
    it('without a limit they have their 200 MB, whatever the engine has', async () => {
      engineSays(5000 * MB, 0)
      await open(URL_OF(PHOTO))
      expect(await sizeOfFiles()).toBe(180 * MB + 3)
    })
    it('goes by what the engine said last while it does not answer, and else by the 200 MB', async () => {
      const says = vi.spyOn(engine, 'storageHere').mockRejectedValue(new Error('away'))
      await open(URL_OF(PHOTO))
      expect(await sizeOfFiles()).toBe(180 * MB + 3)
      engineSays(430 * MB, 500 * MB)
      server[URL_OF('/assets/P/b.png')] = { body: 'b' }
      await open(URL_OF('/assets/P/b.png'))
      expect(await sizeOfFiles()).toBe(60 * MB + 4)
      says.mockRejectedValue(new Error('away'))
      kept(5, Date.now())
      server[URL_OF('/assets/P/c.png')] = { body: 'c' }
      await open(URL_OF('/assets/P/c.png'))
      expect(await sizeOfFiles()).toBeLessThanOrEqual(70 * MB)
    })
    it('the engine is not asked for each file', async () => {
      pacing.engine = 60_000
      const says = engineSays(430 * MB, 500 * MB)
      forgetEngine()
      await open(URL_OF(PHOTO))
      await open(URL_OF(PHOTO))
      expect(says).toHaveBeenCalledTimes(1)
    })
    it('the engine is asked anew for another person', async () => {
      pacing.engine = 60_000
      const says = engineSays(430 * MB, 500 * MB)
      forgetEngine()
      await open(URL_OF(PHOTO))
      main.setQueryData(['session'], session('B'))
      followAnswers(org, 'B', 'org')
      org.setQueryData(['settings', 'features', 'B'], { features: {} })
      await open(URL_OF(PHOTO))
      expect(says).toHaveBeenCalledTimes(2)
    })
    it('a changed limit holds for both at once', async () => {
      vi.spyOn(engine, 'putAttachments').mockResolvedValue({ limit: 500 * MB, keepDays: 0, freed: 7, kept: 370 * MB })
      expect((await keepAttachments({ limit: 500 * MB })).freed).toBe(7 + 120 * MB)
      expect(await sizeOfFiles()).toBe(120 * MB)
    })
  })

  it('what was not opened for the days the person chose, counted to when the server was last seen', async () => {
    await both()
    const old = [...files.rows.values()][0]!
    old.used -= 8 * 86_400_000
    expect(await keepFilesBy({ limit: 0, keepDays: 7, bytes: 0 })).toBe(3)
    expect(keys()).toEqual([`t|${PHOTO}`])
  })

  it('all of it when it is cleared, which says how much that was', async () => {
    await both()
    expect(await clearFiles()).toBe(8)
    expect(files.rows.size).toBe(0)
  })
})

describe('a database', () => {
  const never = () => new Promise<never>(() => {})
  const was = { ...patience }
  beforeEach(() => void Object.assign(patience, { ask: 5, read: 5, write: 5 }))
  afterEach(() => void Object.assign(patience, was))
  const engineClears = () => {
    vi.spyOn(engine, 'asksHere').mockReturnValue(true)
    return vi.spyOn(engine, 'deleteAttachments').mockResolvedValue({ freed: 1, kept: 0 } as never)
  }

  it('that hangs holds up neither the opening of a file, nor the sizes, nor the files after it', async () => {
    await open(URL_OF(PHOTO))
    const row = vi.spyOn(files, 'row').mockImplementation(never)
    const size = vi.spyOn(files, 'size').mockImplementation(never)
    expect(await fileHere(URL_OF(PHOTO))).toBeNull()
    expect(await sizeOfFiles()).toBe(0)
    await expect(keepFilesBy({ limit: 0, bytes: 0 })).rejects.toThrow()
    for (const n of [1, 2, 3]) noteOpened(URL_OF(`/assets/P/${n}.png`))
    await settled()
    row.mockRestore()
    size.mockRestore()
    const get = vi.spyOn(files, 'get').mockImplementation(never)
    expect(await fileHere(URL_OF(PHOTO))).toBeNull()
    get.mockRestore()
    server[URL_OF('/assets/P/b.png')] = { body: 'b' }
    await open(URL_OF('/assets/P/b.png'))
    expect(await textOf(URL_OF('/assets/P/b.png'))).toBe('b')
  })
  it('is asked for two files at once, and the time of a read begins with its turn', async () => {
    patience.read = 40
    const urls = Array.from({ length: 8 }, (_, i) => URL_OF(`/assets/P/${i}.png`))
    for (const url of urls) {
      server[url] = { body: 'x' }
      await open(url)
    }
    const get = files.get
    let now = 0
    let most = 0
    vi.spyOn(files, 'get').mockImplementation(async (key) => {
      most = Math.max(most, ++now)
      await new Promise((r) => setTimeout(r, 20))
      now--
      return get(key)
    })
    const read = await Promise.all(urls.map(fileHere))
    expect(most).toBe(2)
    expect(read.every((file) => file !== null)).toBe(true)
  })
  it('that is slow to write is not taken for a full device', async () => {
    vi.spyOn(files, 'put').mockImplementation(never)
    const trim = vi.spyOn(files, 'trim')
    await open(URL_OF(PHOTO))
    expect(trim).not.toHaveBeenCalled()
  })
  it.each([
    ['fails', () => Promise.reject(new Error('no'))],
    ['hangs', never],
  ])('that %s does not keep the engine’s from being cleared, and is told', async (_, drop) => {
    const cleared = engineClears()
    vi.spyOn(files, 'drop').mockImplementation(drop)
    await expect(removeAttachments()).rejects.toThrow()
    expect(cleared).toHaveBeenCalledTimes(1)
  })
  it('is cleared as well where the engine fails, which is told', async () => {
    await open(URL_OF(PHOTO))
    engineClears().mockRejectedValue(new Error('engine'))
    await expect(removeAttachments()).rejects.toThrow('engine')
    expect(files.rows.size).toBe(0)
  })
})
