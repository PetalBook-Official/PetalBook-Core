// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError, spaceApi } from '@/api/client'
import type { Page } from '@/api/types'
import { tcn } from '@/i18n/connection'
import { installFakeShell, type FakeShell } from '@/testing/fakeShell'
import { adoptCurrentPersonId } from './currentPerson'
import { copiesOf, holdPage, moveSpace, noteSidesKnown, sideOf } from './deviceSides'
import { settleCopy } from './filesShown'

// A page that was read from the server is open when the connection goes (docs/api.md, "A picture or a file").

const AT = 'assets/P/cat 1.png'
const page = { id: 'P', rev: 'r', meta: {}, body: '' } as unknown as Page
const text = { baseRev: 'r', meta: {}, body: '![](/assets/P/cat%201.png)\n' } as never
const real = globalThis.fetch
let shell: FakeShell
let online: boolean
// What the device has that the server does not, and whether it can send it.
let unsent: { path: string; held?: string }[]
let sends: boolean
let log: { at: string; body?: string }[]
let leave: () => void

const says = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'PetalBook-API': '1' } })
const asked = (what: string) => log.filter((l) => l.at.includes(what))

beforeEach(() => {
  localStorage.clear()
  ;[online, unsent, sends, log] = [false, [], true, []]
  shell = installFakeShell({ platform: 'ios', calls: ['copies.set'], events: ['copies.changed'] })
  globalThis.fetch = vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
    const at = `${init?.method ?? 'GET'} ${String(url)}`
    log.push({ at, body: init?.body as string })
    if (!String(url).startsWith('/device/api')) {
      if (!online) throw new TypeError('gone')
      return says(page)
    }
    if (at.includes('/uploads/')) return says({ have: 3 })
    if (at.includes('/assets?')) {
      unsent = [{ path: AT }]
      return says({ path: `/${AT}`, name: 'cat 1.png', size: 3 })
    }
    if (at.endsWith('/unsent')) return says({ items: unsent })
    if (at.endsWith('/settle')) {
      if (sends) unsent = unsent.filter((u) => u.held)
      return says({ settled: unsent.length === 0 })
    }
    return says({ copies: [] })
  }) as typeof fetch
  adoptCurrentPersonId('me')
  copiesOf('me')
  noteSidesKnown()
  leave = holdPage('S', 'P', page)
  moveSpace('S', 'device')
})
afterEach(() => {
  leave()
  copiesOf(null)
  adoptCurrentPersonId(null)
  shell.remove()
  globalThis.fetch = real
})

const add = () => spaceApi('S').uploadAsset('P', new Blob(['cat']), 'cat 1.png')
const failed = (p: Promise<unknown>) =>
  p.then(
    () => null,
    (e: unknown) => e as ApiError,
  )

describe('a file for an open page of the server’s', () => {
  it('goes to the device, and the page stays with the server', async () => {
    expect((await add()).path).toBe(`/${AT}`)
    expect(asked('/device/api/spaces/S/pages/P/assets')).toHaveLength(1)
    expect(sideOf('S', 'P')).toBe('server')
  })

  it('goes there too when the space is given to the device while the server is asked', async () => {
    moveSpace('S', 'server')
    const answer = add()
    moveSpace('S', 'device')
    expect((await answer).path).toBe(`/${AT}`)
  })

  it.each(['savePage', 'putDraft'] as const)('is with the server before the text that shows it (%s)', async (how) => {
    await add()
    online = true
    await spaceApi('S')[how]('P', text)
    const [settle, put] = ['/settle', 'PUT /api/spaces/S/pages/P'].map((x) => log.findIndex((l) => l.at.includes(x)))
    expect(settle).toBeGreaterThan(-1)
    expect(put).toBeGreaterThan(settle)
  })

  it('has the text wait while it cannot be sent, as without a connection', async () => {
    await add()
    ;[online, sends] = [true, false]
    expect(await failed(spaceApi('S').savePage('P', text))).toMatchObject({ code: 'network', lost: 'notSent' })
    expect(asked('PUT /api/')).toHaveLength(0)
    sends = true
    await spaceApi('S').savePage('P', text)
    expect(asked('PUT /api/')).toHaveLength(1)
  })

  it('that is not accepted is said, and the page is saved without it', async () => {
    await add()
    online = true
    unsent = [{ path: AT, held: 'too_large' }]
    expect(await failed(spaceApi('S').savePage('P', text))).toMatchObject({ status: 422, message: tcn.fileHeld })
    // The device keeps it as long as the page shows it.
    await settleCopy('S')
    expect(JSON.parse(asked('/settle').at(-1)!.body!)).toEqual({ shown: [AT] })
    await spaceApi('S').savePage('P', { baseRev: 'r', meta: {}, body: 'none\n' } as never)
    expect(asked('PUT /api/')).toHaveLength(1)
    await settleCopy('S')
    expect(JSON.parse(asked('/settle').at(-1)!.body!)).toEqual({ shown: [] })
  })

  it('has no other text wait', async () => {
    online = true
    await spaceApi('S').savePage('P', { baseRev: 'r', meta: {}, body: 'none\n' } as never)
    expect(asked('/device/api')).toHaveLength(0)
  })
})
