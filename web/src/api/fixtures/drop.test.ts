import { describe, expect, it } from 'vitest'
import type { FixtureData } from './data/model'
import { createFixtureServer, type FixtureServer } from './server'

// The fixture's drop area (docs/api.md, "Drop area"): the limits, the rules of serving a file, and that an item is its
// person's alone.

type R = { status: number; body: any; headers?: Record<string, string>; bytes?: Uint8Array }
const handle = (fx: FixtureServer, ...a: Parameters<FixtureServer['handle']>) => fx.handle(...a) as R
const json = new Headers({ 'content-type': 'application/json' })
const octet = new Headers({ 'content-type': 'application/octet-stream' })
const PNG = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13])

function server(scene?: (d: FixtureData) => void, now = () => Date.now()): FixtureServer {
  return createFixtureServer({ mode: 'accounts', signedIn: true, empty: true, now, data: scene })
}
const post = (fx: FixtureServer, body: unknown) => handle(fx, 'POST', '/api/drop', JSON.stringify(body), json)
const upload = (fx: FixtureServer, name: string, bytes: Uint8Array) =>
  handle(fx, 'POST', `/api/drop/files?name=${encodeURIComponent(name)}`, undefined, octet, bytes)
const list = (fx: FixtureServer, q = '') => handle(fx, 'GET', `/api/drop${q}`)

describe('making items', () => {
  it('keeps a text as it is, a link and a file, and counts what they take', () => {
    const fx = server()
    const t = post(fx, { kind: 'text', text: '  é\n' })
    expect(t.status).toBe(201)
    expect(t.body).toMatchObject({ kind: 'text', text: '  é\n', bytes: 5, pinned: false })
    expect(typeof t.body.expires).toBe('string')
    expect(post(fx, { kind: 'link', url: 'https://example.org/a', title: ' T ' }).body).toMatchObject({
      kind: 'link',
      title: 'T',
      bytes: 22,
    })
    const f = upload(fx, '../x/photo.png', PNG)
    expect(f.body).toMatchObject({ kind: 'file', name: 'photo.png', type: 'image/png', bytes: 12 })
    expect(list(fx).body.usage).toMatchObject({ bytes: 5 + 22 + 12, items: 3, maxItems: 1000 })
  })

  it.each([
    ['an empty text', { kind: 'text', text: ' \n' }],
    ['a text with a NUL', { kind: 'text', text: 'a\u0000b' }],
    ['a text of 20,001 characters', { kind: 'text', text: 'é'.repeat(20001) }],
    ['a javascript link', { kind: 'link', url: 'javascript:alert(1)' }],
    ['a data link', { kind: 'link', url: 'data:text/html,hi' }],
    ['a link without a host', { kind: 'link', url: 'https:///x' }],
    ['a link with a space', { kind: 'link', url: 'https://example.org/a b' }],
    ['another kind', { kind: 'file' }],
  ])('refuses %s', (_, body) => {
    const r = post(server(), body)
    expect([r.status, r.body.error]).toEqual([400, 'invalid'])
  })

  it('refuses a file over its cap (413) and an empty one, and a full drop area (409)', () => {
    const fx = server()
    expect(upload(fx, 'a', new Uint8Array(0)).status).toBe(400)
    expect(handle(fx, 'POST', '/api/drop/files', undefined, octet, PNG).status).toBe(400)
    const big = upload(fx, 'big', { length: 100 * 1024 * 1024 + 1 } as unknown as Uint8Array)
    expect([big.status, big.body.error, big.body.limit]).toEqual([413, 'drop_file_too_large', 100 * 1024 * 1024])
    const full = server((d) => {
      d.drop.byUser[d.auth.users[0]!.id] = {
        expiryDays: 7,
        items: Array.from({ length: 1000 }, (_, i) => ({
          id: `01FDX${i}`,
          kind: 'text' as const,
          text: 'x',
          bytes: 1,
          pinned: false,
          created: 1,
          expiresAt: null,
        })),
      }
    })
    expect([
      post(full, { kind: 'text', text: 'y' }).status,
      post(full, { kind: 'text', text: 'y' }).body.error,
    ]).toEqual([409, 'drop_full'])
  })
})

describe('what is kept and shown', () => {
  it('lists pinned first, then newest first, and pages by a cursor', () => {
    let t = 1_000_000
    const fx = server(undefined, () => (t += 1000))
    const ids = Array.from({ length: 55 }, () => post(fx, { kind: 'text', text: 'x' }).body.id as string)
    handle(fx, 'PATCH', `/api/drop/${ids[3]}`, JSON.stringify({ pinned: true }), json)
    const a = list(fx).body
    expect(a.items).toHaveLength(50)
    expect(a.items[0].id).toBe(ids[3])
    expect(a.items[1].id).toBe(ids[54])
    expect(a.items[0].expires).toBeNull()
    const b = list(fx, `?cursor=${encodeURIComponent(a.next)}`).body
    expect(b.items).toHaveLength(5)
    expect(b.next).toBeNull()
    expect(list(fx, '?cursor=nope').status).toBe(400)
  })

  it('serves a file as a download unless a safe picture is asked to be shown', () => {
    const fx = server()
    const img = upload(fx, 'a "q" é.png', PNG).body.id
    const text = upload(fx, 'x.html', new TextEncoder().encode('<html><script>1</script>')).body.id
    const d = handle(fx, 'GET', `/api/drop/${img}/file`)
    expect(d.headers).toMatchObject({
      'Content-Type': 'application/octet-stream',
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'private, no-store',
    })
    expect(d.headers!['Content-Disposition']).toMatch(/^attachment; filename="a _q_ _\.png"; filename\*=UTF-8''/)
    expect(d.headers!['Content-Security-Policy']).toContain('sandbox')
    const shown = handle(fx, 'GET', `/api/drop/${img}/file?inline=1`)
    expect([shown.headers!['Content-Type'], shown.headers!['Content-Disposition']]).toEqual(['image/png', 'inline'])
    expect(handle(fx, 'GET', `/api/drop/${text}/file?inline=1`).headers!['Content-Disposition']).toMatch(/^attachment/)
    expect(handle(fx, 'GET', `/api/drop/${post(fx, { kind: 'text', text: 'x' }).body.id}/file`).status).toBe(404)
  })

  it('writes the name of a download as the server does: every byte but the attribute characters is %XX', () => {
    const fx = server()
    const id = upload(fx, "a'b(c)d*e!f#g$h&i+j^k`l|m~n é.png", PNG).body.id
    const d = handle(fx, 'GET', `/api/drop/${id}/file`)
    expect(d.headers!['Content-Disposition']).toContain(
      "filename*=UTF-8''a%27b%28c%29d%2Ae!f#g$h&i+j^k`l|m~n%20%C3%A9.png",
    )
  })

  it('puts the picture mark in front of the link of a moved file only for png, jpeg, gif and webp', () => {
    const fx = server()
    const move = (name: string, bytes: Uint8Array) => {
      const id = upload(fx, name, bytes).body.id
      const r = handle(fx, 'POST', `/api/drop/${id}/inbox`, '{}', json)
      return handle(fx, 'GET', `/api/spaces/${r.body.space}/pages/${r.body.page}`).body.body as string
    }
    const GIF = Uint8Array.from([0x47, 0x49, 0x46, 0x38, 0x39, 0x61, 0, 0])
    const BMP = Uint8Array.from([0x42, 0x4d, 0, 0, 0, 0, 0, 0])
    const WEBP = Uint8Array.from([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50])
    expect(move('a.png', PNG)).toMatch(/^!\[a\.png\]/)
    expect(move('a.gif', GIF)).toMatch(/^!\[a\.gif\]/)
    expect(move('a.webp', WEBP)).toMatch(/^!\[a\.webp\]/)
    expect(move('a.pdf', Uint8Array.from([0x25, 0x50, 0x44, 0x46, 0x2d]))).toMatch(/^\[a\.pdf\]/)
    // The sniffer of the fixture does not know a bitmap: it is octet-stream, and not a picture either way.
    expect(move('a.bmp', BMP)).toMatch(/^\[a\.bmp\]/)
    // A type that starts with image/ but is not one of the four is no picture: the record is set up by hand.
    const id = upload(fx, 'a.svg', PNG).body.id
    const rec = fx.data.drop.byUser[fx.data.auth.users[0]!.id]!.items.find((x) => x.id === id)!
    rec.type = 'image/svg+xml'
    const r = handle(fx, 'POST', `/api/drop/${id}/inbox`, '{}', json)
    expect(handle(fx, 'GET', `/api/spaces/${r.body.space}/pages/${r.body.page}`).body.body).toMatch(/^\[a\.svg\]/)
  })

  it('keeps the fresh start of an unpinned item when the expiry changes, as the server does', () => {
    let t = 1_000_000
    const fx = server(undefined, () => t)
    const id = post(fx, { kind: 'text', text: 'x' }).body.id
    handle(fx, 'PATCH', `/api/drop/${id}`, JSON.stringify({ pinned: true }), json)
    t += 3 * 24 * 3_600_000
    const un = handle(fx, 'PATCH', `/api/drop/${id}`, JSON.stringify({ pinned: false }), json)
    expect(Date.parse(un.body.expires)).toBe(t + 7 * 24 * 3_600_000)
    // One day from the unpinning, not from the day it was made (which is already past).
    handle(fx, 'PUT', '/api/drop/expiry', JSON.stringify({ days: 1 }), json)
    expect(list(fx).body.items).toHaveLength(1)
    expect(Date.parse(list(fx).body.items[0].expires)).toBe(t + 24 * 3_600_000)
  })

  it('does not show an expired item, and a change of expiry applies to the ones there', () => {
    let t = 1_000_000
    const fx = server(undefined, () => t)
    const id = post(fx, { kind: 'text', text: 'x' }).body.id
    t += 8 * 24 * 3_600_000
    expect(list(fx).body.items).toHaveLength(0)
    expect(handle(fx, 'PATCH', `/api/drop/${id}`, JSON.stringify({ pinned: true }), json).status).toBe(404)
    t = 1_000_000
    expect(list(fx).body.items).toHaveLength(1)
    expect(handle(fx, 'PUT', '/api/drop/expiry', JSON.stringify({ days: 3 }), json).status).toBe(400)
    expect(handle(fx, 'PUT', '/api/drop/expiry', JSON.stringify({ days: 0 }), json).body).toEqual({ expiryDays: 0 })
    expect(list(fx).body.items[0].expires).toBeNull()
  })

  it('deletes for good and moves a text to the inbox as a page', () => {
    const fx = server()
    const id = post(fx, { kind: 'text', text: 'Buy tea\nand milk' }).body.id
    const moved = handle(fx, 'POST', `/api/drop/${id}/inbox`, '{}', json)
    expect(moved.status).toBe(200)
    expect(moved.body).toMatchObject({ removed: true })
    const page = handle(fx, 'GET', `/api/spaces/${moved.body.space}/pages/${moved.body.page}`)
    expect(page.body).toMatchObject({ body: 'Buy tea\nand milk' })
    expect(list(fx).body.items).toHaveLength(0)
    const other = post(fx, { kind: 'text', text: 'z' }).body.id
    expect(handle(fx, 'DELETE', `/api/drop/${other}`).status).toBe(204)
    expect(handle(fx, 'DELETE', `/api/drop/${other}`).status).toBe(404)
  })

  it('is nobody else’s: another person finds no item of the first', () => {
    const fx = server()
    const id = post(fx, { kind: 'text', text: 'private' }).body.id
    fx.data.drop.byUser['someone-else'] = { items: [], expiryDays: 7 }
    fx.data.auth.signedIn = 'someone-else'
    fx.data.auth.users.push({ ...fx.data.auth.users[0]!, id: 'someone-else', username: 'else' })
    expect(list(fx).body.items).toHaveLength(0)
    expect(handle(fx, 'GET', `/api/drop/${id}/file`).status).toBe(404)
    expect(handle(fx, 'DELETE', `/api/drop/${id}`).status).toBe(404)
  })

  it('answers 404 in single-user mode', () => {
    const fx = createFixtureServer({ mode: 'single', empty: true })
    expect(handle(fx, 'GET', '/api/drop').status).toBe(404)
  })
})
