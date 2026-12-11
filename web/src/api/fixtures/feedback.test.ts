import { describe, expect, it } from 'vitest'
import { addTenant } from '@/testing/adminScene'
import { seedOrgFeedback, seedSiteFeedback } from './data/feedback'
import type { FixtureData } from './data/model'
import { createFixtureServer, type FixtureServer } from './server'

// The fixture's in-app feedback (docs/api.md, "Feedback"): the limits and the reading rules of the contract.

const handle = (fx: FixtureServer, ...a: Parameters<FixtureServer['handle']>) => fx.handle(...a) as R
type R = { status: number; body: any; headers?: Record<string, string>; bytes?: Uint8Array }
const json = new Headers({ 'content-type': 'application/json' })
const png = (extra = 0) => {
  const b = new Uint8Array(40 + extra)
  b.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52])
  return b
}
const jpeg = () => Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 0, 16, 0x4a, 0x46, 0x49, 0x46, 0, 1, 1])

let acme = ''
function server(scene?: (d: FixtureData) => void): FixtureServer {
  const fx = createFixtureServer({
    mode: 'accounts',
    signedIn: true,
    empty: true,
    data: (d) => {
      acme = addTenant(d, 'acme', 'Acme').id
      d.admin.members[acme] = [
        {
          userId: d.auth.users[0]!.id,
          role: 'admin',
          via: 'created',
          state: 'active',
          emergency: false,
          joined: '2026-11-01T09:00:00Z',
        },
      ]
      scene?.(d)
    },
  })
  return fx
}
const send = (fx: FixtureServer, body: unknown, tenant = '0000000000') =>
  handle(
    fx,
    'POST',
    '/api/feedback',
    JSON.stringify(body),
    new Headers({ ...Object.fromEntries(json), 'x-petalbook-tenant': tenant }),
  )
const read = (fx: FixtureServer, path: string, scope?: string) =>
  handle(
    fx,
    'GET',
    `/api/admin/feedback${path}`,
    undefined,
    new Headers(scope ? { 'petalbook-scope': `tenant:${scope}` } : {}),
  )
const ok = { to: 'site', kind: 'idea', text: 'More colours, please.' }

describe('sending feedback', () => {
  it('keeps it and answers 201 with its id', () => {
    const fx = server()
    const r = send(fx, { ...ok, page: '/s/default/recent', diagnostics: true, screen: '1280x720', language: 'en-US' })
    expect(r.status).toBe(201)
    const kept = fx.data.admin.feedback.items.find((f) => f.id === r.body.id)!
    expect(kept).toMatchObject({ to: 'site', state: 'open', text: ok.text, page: '/s/default/recent', tenant: null })
    expect(kept.diagnostics).toMatchObject({ screen: '1280x720', language: 'en-US' })
    expect(kept.diagnostics?.version).toBeTruthy()
  })

  it.each([
    ['an unknown target', { ...ok, to: 'nobody' }],
    ['an unknown kind', { ...ok, kind: 'rant' }],
    ['an empty text', { ...ok, text: '   \n ' }],
    ['a text of 5,001 characters', { ...ok, text: 'あ'.repeat(5001) }],
    ['a text with a NUL', { ...ok, text: 'a\u0000b' }],
    ['a page with a query', { ...ok, page: '/s/x?y=1' }],
    ['a page with a fragment', { ...ok, page: '/s/x#y' }],
    ['a page that is not a path', { ...ok, page: 's/x' }],
    ['a screen without diagnostics', { ...ok, screen: '1x1' }],
    ['a badly written screen', { ...ok, diagnostics: true, screen: '12 by 4' }],
    ['a badly written language', { ...ok, diagnostics: true, language: 'en US' }],
    ['a screenshot that is not an upload', { ...ok, screenshot: 'nope' }],
  ])('refuses %s with 400 invalid', (_, body) => {
    const r = send(server(), body)
    expect(r.status).toBe(400)
    expect(r.body.error).toBe('invalid')
  })

  it('counts characters, not bytes: 5,000 of them are kept', () => {
    expect(send(server(), { ...ok, text: 'あ'.repeat(5000) }).status).toBe(201)
  })

  it('refuses the organisation in the personal home and files it under the organisation anywhere else', () => {
    const fx = server()
    expect(send(fx, { ...ok, to: 'organisation' }).status).toBe(400)
    const r = send(fx, { ...ok, to: 'organisation' }, acme)
    expect(r.status).toBe(201)
    expect(fx.data.admin.feedback.items.find((f) => f.id === r.body.id)!.tenant).toBe(acme)
  })

  it('answers 403 feature_off while the feature is off', () => {
    const fx = server((d) => void (d.features['features.feedback'] = false))
    const r = send(fx, ok)
    expect(r.status).toBe(403)
    expect(r.body.error).toBe('feature_off')
  })

  it('takes ten in a day and answers 429 with Retry-After for the eleventh, then again the next day', () => {
    let now = Date.parse('2026-12-10T10:00:00Z')
    const fx = createFixtureServer({ mode: 'accounts', signedIn: true, empty: true, now: () => now })
    for (let i = 0; i < 10; i++) expect(send(fx, ok).status).toBe(201)
    const r = send(fx, ok)
    expect(r.status).toBe(429)
    expect(r.body.error).toBe('rate_limited')
    expect(Number(r.headers?.['Retry-After'])).toBeGreaterThan(0)
    now += 25 * 3_600_000
    expect(send(fx, ok).status).toBe(201)
  })
})

describe('uploading a screenshot', () => {
  const upload = (fx: FixtureServer, bytes: Uint8Array, type = 'application/octet-stream') =>
    handle(fx, 'POST', '/api/feedback/uploads', undefined, new Headers({ 'content-type': type }), bytes)

  it('knows a PNG and a JPEG by their bytes, whatever the request says, and the feedback takes the upload once', () => {
    const fx = server()
    const a = upload(fx, png(), 'image/jpeg')
    expect(a.status).toBe(201)
    expect(a.body).toMatchObject({ bytes: 40, type: 'image/png' })
    expect(upload(fx, jpeg(), 'image/png').body.type).toBe('image/jpeg')
    const sent = send(fx, { ...ok, screenshot: a.body.id })
    expect(sent.status).toBe(201)
    expect(fx.data.admin.feedback.items.find((f) => f.id === sent.body.id)).toMatchObject({
      hasScreenshot: true,
      shot: 'png',
    })
    // Used: the same id is no upload any more.
    expect(send(fx, { ...ok, screenshot: a.body.id }).status).toBe(400)
  })

  it('refuses another type (415), a header that does not read (422) and more than 2 MiB (413)', () => {
    const fx = server()
    expect(upload(fx, new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"/>'), 'image/png').status).toBe(
      415,
    )
    expect(upload(fx, png().slice(0, 12)).status).toBe(422)
    const big = upload(fx, png(2 * 1024 * 1024))
    expect(big.status).toBe(413)
    expect(big.body).toMatchObject({ error: 'image_too_large', limit: 2097152 })
  })

  it('holds five uploads that no feedback took and answers 429 for the sixth', () => {
    const fx = server()
    for (let i = 0; i < 5; i++) expect(upload(fx, png()).status).toBe(201)
    expect(upload(fx, png()).status).toBe(429)
  })

  it('does not let another person take an upload', () => {
    const fx = server()
    const a = upload(fx, png())
    fx.data.admin.feedback.uploads[0]!.owner = 'someone-else'
    expect(send(fx, { ...ok, screenshot: a.body.id }).status).toBe(400)
  })
})

describe('reading what was sent', () => {
  const world = (d: FixtureData) => {
    seedSiteFeedback(d.admin.feedback.items)
    seedOrgFeedback(d.admin.feedback.items, acme)
    seedOrgFeedback(d.admin.feedback.items, 'OTHERORG')
  }

  it('lists the site’s in the site’s scope, newest first, with the state filter', () => {
    const fx = server(world)
    const all = read(fx, '?to=site')
    expect(all.status).toBe(200)
    const created = (all.body.items as { created: string }[]).map((i) => i.created)
    expect(created).toEqual([...created].sort().reverse())
    expect(all.body.next).toBeNull()
    expect(
      (read(fx, '?to=site&state=closed').body.items as { state: string }[]).every((i) => i.state === 'closed'),
    ).toBe(true)
    expect(
      read(fx, '?to=site&state=open').body.items.length + read(fx, '?to=site&state=closed').body.items.length,
    ).toBe(all.body.items.length)
    expect(all.body.items[0]).toEqual(
      expect.objectContaining({
        id: expect.any(String),
        to: 'site',
        excerpt: expect.any(String),
        from: expect.objectContaining({ name: expect.any(String) }),
        hasScreenshot: expect.any(Boolean),
        replied: expect.any(Boolean),
      }),
    )
    expect(all.body.items[0]).not.toHaveProperty('text')
  })

  it('pages by 50 with a cursor, and the excerpt is the first 200 characters', () => {
    const fx = server((d) => {
      for (let i = 0; i < 60; i++) {
        const text = `${i}`.padStart(3, '0') + 'x'.repeat(300)
        d.admin.feedback.items.push({
          id: `F${String(i).padStart(3, '0')}`,
          to: 'site',
          kind: 'idea',
          state: 'open',
          excerpt: [...text].slice(0, 200).join(''),
          text,
          page: '',
          from: { id: 'u', username: 'u', name: 'U' },
          created: new Date(Date.UTC(2026, 11, 1, 0, i)).toISOString(),
          hasScreenshot: false,
          replied: false,
          diagnostics: null,
          reply: '',
          closed: null,
          screenshot: null,
          tenant: null,
          senderId: 'u',
          shot: null,
        })
      }
    })
    const first = read(fx, '?to=site')
    expect(first.body.items).toHaveLength(50)
    expect(first.body.items[0].id).toBe('F059')
    expect(first.body.items[0].excerpt).toHaveLength(200)
    expect(first.body.next).toEqual(expect.any(String))
    const second = read(fx, `?to=site&cursor=${encodeURIComponent(first.body.next)}`)
    expect(second.body.items).toHaveLength(10)
    expect(second.body.next).toBeNull()
  })

  it('reads an organisation’s in its own scope only', () => {
    const fx = server(world)
    const mine = read(fx, '?to=organisation', acme)
    expect(mine.status).toBe(200)
    expect((mine.body.items as { id: string }[]).every((i) => i.id.startsWith(acme))).toBe(true)
    expect(mine.body.items.length).toBeGreaterThan(0)
    // The site’s console does not read organisations' feedback, and an organisation’s console not the site’s.
    expect(read(fx, '?to=organisation').status).toBe(400)
    expect(read(fx, '?to=site', acme).status).toBe(403)
    expect(read(fx, '').status).toBe(400)
    expect(read(fx, '?to=site&state=maybe').status).toBe(400)
  })

  it('gives the detail, 404 for what is not in the caller’s reading, and the screenshot with its headers', () => {
    const fx = server(world)
    const d = read(fx, '/01FBSITE01')
    expect(d.status).toBe(200)
    expect(d.body).toMatchObject({
      id: '01FBSITE01',
      screenshot: '/api/admin/feedback/01FBSITE01/screenshot',
      closed: null,
      reply: '',
    })
    expect(d.body.text).toContain('Steps:')
    expect(d.body.diagnostics).toMatchObject({ screen: '1512x982' })
    expect(read(fx, '/01FBSITE01', acme).status).toBe(404)
    expect(read(fx, '/nothing').status).toBe(404)
    const shot = read(fx, '/01FBSITE01/screenshot')
    expect(shot.status).toBe(200)
    expect(shot.headers).toMatchObject({
      'Content-Type': 'image/png',
      'X-Content-Type-Options': 'nosniff',
      'Content-Disposition': 'inline; filename="feedback-01FBSITE01.png"',
      'Cache-Control': 'private, no-store',
    })
    expect(shot.bytes![0]).toBe(0x89)
    // An item with no screenshot has no image.
    expect(read(fx, '/01FBSITE02/screenshot').status).toBe(404)
  })

  it('also reads the address with ?scope=, as an image does', () => {
    const fx = server(world)
    const r = handle(
      fx,
      'GET',
      `/api/admin/feedback/${acme}FB2/screenshot?scope=${encodeURIComponent(`tenant:${acme}`)}`,
      undefined,
      new Headers(),
    )
    expect(r.status).toBe(200)
  })
})

describe('closing', () => {
  const close = (fx: FixtureServer, id: string, body: unknown, scope?: string) =>
    handle(
      fx,
      'PATCH',
      `/api/admin/feedback/${id}`,
      JSON.stringify(body),
      new Headers(scope ? { 'petalbook-scope': `tenant:${scope}` } : {}),
    )
  const world = (d: FixtureData) => seedSiteFeedback(d.admin.feedback.items)

  it('closes with a reply, who and when, and answers the detail', () => {
    const fx = server(world)
    const r = close(fx, '01FBSITE02', { state: 'closed', reply: 'Thanks, noted.' })
    expect(r.status).toBe(200)
    expect(r.body).toMatchObject({
      state: 'closed',
      reply: 'Thanks, noted.',
      replied: true,
      closed: { by: { username: 'admin' } },
    })
    expect(r.body.closed.at).toMatch(/^\d{4}-\d\d-\d\dT/)
  })

  it('closes without a reply', () => {
    const r = close(server(world), '01FBSITE02', { state: 'closed' })
    expect(r.body).toMatchObject({ state: 'closed', reply: '', replied: false })
  })

  it('refuses another state and a reply over 2,000 characters (400), and a closed one (409)', () => {
    const fx = server(world)
    expect(close(fx, '01FBSITE02', { state: 'open' }).status).toBe(400)
    expect(close(fx, '01FBSITE02', { state: 'closed', reply: 'x'.repeat(2001) }).status).toBe(400)
    expect(close(fx, '01FBSITE02', { state: 'closed', reply: 'x'.repeat(2000) }).status).toBe(200)
    expect(close(fx, '01FBSITE02', { state: 'closed' }).status).toBe(409)
    expect(close(fx, '01FBSITE04', { state: 'closed' }).status).toBe(409)
  })

  it('does not close what is not in the caller’s reading', () => {
    expect(close(server(world), '01FBSITE02', { state: 'closed' }, acme).status).toBe(404)
  })
})
