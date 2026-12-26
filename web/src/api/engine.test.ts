// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { adoptCurrentPersonId } from '@/lib/currentPerson'
import { askedOfDevice, copiesOf, moveSpace, noteServerDraft, noteSidesKnown } from '@/lib/deviceSides'
import { addressNow } from '@/lib/fileAddress'
import { installFakeShell, type FakeShell } from '@/testing/fakeShell'
import { ApiError, fileUrl, spaceApi } from './client'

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
})
