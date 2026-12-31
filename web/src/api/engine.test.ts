// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { adoptCurrentPersonId } from '@/lib/currentPerson'
import { askedOfDevice, copiesOf, moveSpace, noteServerDraft, noteSidesKnown } from '@/lib/deviceSides'
import { addressNow } from '@/lib/fileAddress'
import { installFakeShell, type FakeShell } from '@/testing/fakeShell'
import { apiErrorText } from '@/i18n/apiErrors'
import { ApiError, fileUrl, spaceApi } from './client'
import { PART } from './deviceFiles'

// The requests of a space that is with the engine in the app (docs/api.md, "Kept spaces on a device: `/device/api`").

let shell: FakeShell | undefined
let asked: { url: string; init?: RequestInit }[]
let answer: () => Response
const real = globalThis.fetch
const page = { id: 'P', rev: 'r', meta: {}, body: '' }
const says = (body: unknown, status = 200, headers: Record<string, string> = { 'PetalBook-API': '1' }) =>
  new Response(JSON.stringify(body), { status, headers })

beforeEach(() => {
  localStorage.clear()
  asked = []
  answer = () => says(page)
  globalThis.fetch = vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
    asked.push({ url: String(url), init })
    return answer()
  }) as typeof fetch
  adoptCurrentPersonId('me')
  copiesOf('me')
  noteSidesKnown()
  moveSpace('S', 'device')
})
afterEach(() => {
  copiesOf(null)
  adoptCurrentPersonId(null)
  shell?.remove()
  shell = undefined
  globalThis.fetch = real
})

describe('a space with the engine', () => {
  it('is asked of the device, pictures too, and the server’s own parts and other spaces are not', async () => {
    await spaceApi('S').getPage('P')
    expect(asked[0].url).toBe('/device/api/spaces/S/pages/P')
    await spaceApi('T').getPage('P')
    expect(asked[1].url).toBe('/api/spaces/T/pages/P')
    expect(fileUrl('S', 'a/b.png')).toMatch(/^\/device\/api\/spaces\/S\/files\//)
    moveSpace('S', 'server')
    expect(addressNow('/device/api/spaces/S/files/b.png')).toBe('/api/spaces/S/files/b.png')
  })

  it('asks the server for what no copy has: the organization, a to-do, the person’s own settings', async () => {
    const parts = ['tenant', 'pages/P/todo', 'pages/P/sharing', 'pages/P/publish', 'daily/prefs', 'people']
    expect(parts.filter((x) => askedOfDevice(`/spaces/S/${x}`, 'me') !== null)).toEqual([])
    const kept = ['pages/P', 'pages/batch', 'pages/P/draft', 'daily', 'daily/settings', 'tree', 'folders/move', 'tags']
    expect(kept.filter((x) => askedOfDevice(`/spaces/S/${x}`, 'me') !== 'S')).toEqual([])
  })

  it('leaves a page with a draft on the server to the server', async () => {
    noteServerDraft('S', 'P', true)
    await spaceApi('S').getPage('P')
    expect(asked[0].url).toBe('/api/spaces/S/pages/P')
  })

  it('writes over the bridge where the web view hands over no bodies, and reads by fetch', async () => {
    const said: unknown[] = []
    shell = installFakeShell({
      platform: 'android',
      calls: ['engine.request'],
      answers: {
        'engine.request': (p: unknown) => (said.push(p), { status: 200, headers: {}, body: JSON.stringify(page) }),
      },
    })
    await spaceApi('S').patchProps('P', { baseRev: 'r', set: {} } as never)
    expect(asked).toEqual([])
    expect(said).toEqual([expect.objectContaining({ method: 'PATCH', path: '/device/api/spaces/S/pages/P/props' })])
    await spaceApi('S').getPage('P')
    expect(asked).toHaveLength(1)
  })

  it('sends a write again under the same id when no answer came, and takes nothing for one that is not the engine’s', async () => {
    answer = () => says({}, 200, {})
    const e = await spaceApi('S')
      .movePage('P', { folder: 'x' } as never)
      .catch((x: unknown) => x)
    expect(e).toBeInstanceOf(ApiError)
    expect((e as ApiError).lost).toBe('unknown')
    // (Whether it is there at all is asked beside it.)
    const ids = asked.flatMap((a) => (a.init!.headers as Record<string, string>)['PetalBook-Request'] ?? [])
    expect(ids).toHaveLength(2)
    expect(ids[0]).toBe(ids[1])
  })

  describe('a file', () => {
    const film = new Uint8Array(PART + 5).map((_, i) => i * 7)
    // An engine that puts the parts together; `lose` has the answer to the nth request get lost.
    function engine(lose = -1) {
      const uploads = new Map<string, number[]>()
      const done = new Set<string>()
      const added: { url: string; bytes: number[] }[] = []
      let n = 0
      const take = (method: string, url: string, body: string) => {
        const o = JSON.parse(body) as { at: number; size: number; data: string; upload: string }
        let said: unknown
        if (method === 'PUT') {
          const have = uploads.get(url) ?? []
          expect(o.at).toBe(have.length)
          const part = Array.from(atob(o.data), (c) => c.charCodeAt(0))
          uploads.set(url, have.concat(part))
          said = { have: have.length + part.length }
        } else {
          const bytes = uploads.get(`/device/api/spaces/S/uploads/${o.upload}`) ?? []
          expect(bytes).toHaveLength(o.size)
          // (The same request again is answered the same.)
          if (!done.has(o.upload)) added.push({ url, bytes })
          done.add(o.upload)
          said = { path: '/assets/P/film.mp4', name: 'film.mp4', size: o.size }
        }
        return n++ === lose ? null : said
      }
      return { added, take }
    }
    const isFilm = (bytes: number[]) => bytes.length === film.length && bytes.every((b, i) => b === film[i])

    it.each([-1, 0, 1, 2])('goes in parts, and is there once when an answer is lost (%i)', async (lose) => {
      const e = engine(lose)
      globalThis.fetch = vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
        const said = init?.method === 'GET' ? {} : e.take(init!.method!, String(url), init!.body as string)
        if (said === null) throw new TypeError('gone')
        return says(said)
      }) as typeof fetch
      const got = await spaceApi('S').uploadAsset('P', new Blob([film]), 'film 1.mp4')
      expect(got.path).toBe('/assets/P/film.mp4')
      expect(e.added.every((a) => a.url === '/device/api/spaces/S/pages/P/assets?name=film%201.mp4')).toBe(true)
      expect(e.added).toHaveLength(1)
      expect(e.added.every((a) => isFilm(a.bytes))).toBe(true)
    })

    it('begins once more when the engine has the file no more, as after a web view asked again by itself', async () => {
      const e = engine()
      let refuse = 1
      globalThis.fetch = vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
        const said = e.take(init!.method!, String(url), init!.body as string)
        return init!.method === 'POST' && refuse-- > 0 ? says({ error: 'conflict', message: 'x' }, 409) : says(said)
      }) as typeof fetch
      const got = await spaceApi('S').uploadAsset('P', new Blob([film]), 'film.mp4')
      expect(got.path).toBe('/assets/P/film.mp4')
      expect(e.added).toHaveLength(2)
    })

    it('goes over the bridge as text, no body near what the bridge takes', async () => {
      const e = engine()
      let most = 0
      shell = installFakeShell({
        platform: 'android',
        calls: ['engine.request'],
        answers: {
          'engine.request': (p: unknown) => {
            const o = p as { method: string; path: string; body: string }
            most = Math.max(most, o.body.length)
            return { status: 200, headers: {}, body: JSON.stringify(e.take(o.method, o.path, o.body)) }
          },
        },
      })
      await spaceApi('S').uploadAsset('P', new Blob([film]), 'film.mp4')
      expect(asked).toEqual([])
      expect(isFilm(e.added[0].bytes)).toBe(true)
      expect(most).toBeLessThan(3 << 20)
    })

    it('that is refused says why, and nothing more of it is sent', async () => {
      answer = () => says({ error: 'device_files_full', message: 'x' }, 507)
      const e = await spaceApi('S')
        .uploadAsset('P', new Blob([film]), 'film.mp4')
        .catch((x: unknown) => x as ApiError)
      expect(e).toMatchObject({ status: 507, code: 'device_files_full' })
      expect((e as ApiError).message).toBe(apiErrorText('device_files_full', {}))
      expect(asked).toHaveLength(1)
    })

    it('for an import is the server’s', async () => {
      const e = await spaceApi('S')
        .importMarkdown(new Blob(['x']), { name: 'x.md' })
        .catch((x: unknown) => x)
      expect(e).toMatchObject({ code: 'online_only' })
      expect(asked).toEqual([])
    })

    it('of a space that is not kept goes to the server whole', async () => {
      answer = () => says({ path: '/assets/P/a.png', name: 'a.png', size: 1 })
      await spaceApi('T').uploadAsset('P', new Blob(['x']), 'a.png')
      expect(asked.map((a) => a.url)).toEqual(['/api/spaces/T/pages/P/assets?name=a.png'])
    })
  })
})
