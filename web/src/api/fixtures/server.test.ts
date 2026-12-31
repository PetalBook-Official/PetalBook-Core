import { describe, expect, it } from 'vitest'
import { createFixtureServer } from './server'

describe('the fixture server', () => {
  it('lists, creates, reads, changes and deletes in its collections, and has no rules about it', () => {
    const fx = createFixtureServer({ empty: true })
    const on = fx.on()
    const made = on('POST', '/pages', { folder: 'a', meta: { title: '一' }, body: 'x\n' })
    expect(made.status).toBe(201)
    const id = made.body.id as string
    expect(on('GET', '/pages').body.items.map((p: { id: string }) => p.id)).toEqual([id])
    // No validation: a folder path the real server refuses is kept as sent.
    expect(on('PUT', `/pages/${id}`, { baseRev: made.body.rev, meta: made.body.meta, body: 'y\n' }).status).toBe(200)
    expect(on('GET', `/pages/${id}`).body.body).toBe('y\n')
    expect(on('DELETE', `/pages/${id}`).status).toBe(204)
    expect(on('GET', `/pages/${id}`).status).toBe(404)
  })

  it("lists a page's cover from the root when it is an image of the space, as the server does", () => {
    const on = createFixtureServer({ empty: true }).on()
    const coverOf = (cover: unknown) =>
      on('POST', '/pages', { folder: 'a/b', meta: { title: String(cover), cover }, body: '' }).body.id as string
    const want: [unknown, string | undefined][] = [
      ['/assets/01JD3K8Q7Z/sea.jpg', '/assets/01JD3K8Q7Z/sea.jpg'],
      ['../../../x.PNG?v=1', '/x.PNG'],
      ['%2e%2e/c.webp ', '/a/c.webp'],
      ['https://example.test/a.png', undefined],
      ['//example.test/a.png', undefined],
      ['/assets/a/b.pdf', undefined],
      [3, undefined],
    ]
    const ids = want.map(([cover]) => coverOf(cover))
    const items = on('GET', '/pages?limit=50').body.items as { id: string; cover?: string }[]
    expect(ids.map((id) => items.find((i) => i.id === id)?.cover)).toEqual(want.map(([, c]) => c))
    // No cover is no key, not an empty one.
    expect(items.filter((i) => 'cover' in i && i.cover === undefined)).toEqual([])
  })

  it('says a refusal or an exact answer when a test declares one, for as many requests as it says', () => {
    const fx = createFixtureServer()
    fx.fail('GET', '/api/spaces/:space/tree', 403, { code: 'forbidden', message: 'no' }, { times: 1 })
    expect(fx.call('GET', '/api/spaces/default/tree')).toEqual({
      status: 403,
      body: { error: 'forbidden', message: 'no' },
    })
    expect(fx.call('GET', '/api/spaces/default/tree').status).toBe(200)
    fx.reply('GET', '/api/notifications/unread', { count: 7 })
    expect(fx.call('GET', '/api/notifications/unread').body).toEqual({ count: 7 })
    fx.clear()
    expect(fx.call('GET', '/api/notifications/unread').body).toEqual({ count: 0 })
  })

  it('notes what was sent, and answers a path it has no route for with a 404 that says so', () => {
    const fx = createFixtureServer()
    const r = fx.call('GET', '/api/nothing/here?x=1')
    expect(r.status).toBe(404)
    expect(r.body.message).toContain('no route')
    expect(fx.requests).toEqual([expect.objectContaining({ method: 'GET', url: '/api/nothing/here?x=1' })])
  })

  it('keeps the draft protocol: a store names the draft it replaces, and a commit names the version', () => {
    const fx = createFixtureServer({ empty: true })
    const on = fx.on()
    const page = on('POST', '/pages', { meta: { title: 'T' }, body: 'F0\n' }).body
    const put = (prev: string, body: string) =>
      on('PUT', `/pages/${page.id}/draft`, { prev, baseRev: page.rev, meta: page.meta, body })
    const first = put('', 'one\n')
    expect(first.status).toBe(200)
    // Replacing a draft that is not the one there is a conflict that carries the draft as it is.
    const stale = put('', 'two\n')
    expect([stale.status, stale.body.draft.version]).toEqual([409, first.body.version])
    expect(on('POST', `/pages/${page.id}/commit`, { version: first.body.version }).body.body).toBe('one\n')
    expect(on('POST', `/pages/${page.id}/commit`, { version: first.body.version }).status).toBe(409)
  })

  it('ends a session for a reason the page can read', () => {
    const fx = createFixtureServer({ mode: 'accounts', signedIn: true })
    expect(fx.call('GET', '/api/session').body.user.username).toBe('admin')
    fx.endSession('expired')
    expect(fx.call('GET', '/api/session').body).toMatchObject({ user: null, endedReason: 'expired' })
  })
})

describe('the fixture server and binary bodies', () => {
  it('passes an upload through as bytes, not as JSON', () => {
    const fx = createFixtureServer()
    const page = fx.data.spaces[0].pages[0]
    const bytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0xff, 0xfe, 0x00, 0x80])
    const r = fx.handle(
      'POST',
      `/api/spaces/default/pages/${page.id}/assets?name=a.png`,
      new TextDecoder().decode(bytes),
      new Headers({ 'content-type': 'image/png' }),
      bytes,
    )
    expect(r.status).toBe(201)
    const body = r.body as { path: string; name: string; size: number }
    expect(body.name).toMatch(/^a-[0-9a-f]{8}\.png$/)
    expect(body).toMatchObject({ path: `/assets/${page.id}/${body.name}`, size: bytes.length })
  })

  it('answers an upload as the server does: the path from the root, under the page, the name with its digits', () => {
    const fx = createFixtureServer()
    const page = fx.data.spaces[0].pages[0]
    const upload = (name: string, bytes: Uint8Array) => {
      const r = fx.handle(
        'POST',
        `/api/spaces/default/pages/${page.id}/assets?name=${encodeURIComponent(name)}`,
        '',
        new Headers({ 'content-type': 'application/octet-stream' }),
        bytes,
      )
      return { status: r.status, body: r.body as { path: string; name: string; size: number } }
    }
    const a = upload('相册/海边 1.JPG', new Uint8Array([1, 2, 3]))
    expect(a.status).toBe(201)
    expect(a.body.name).toMatch(/^海边 1-[0-9a-f]{8}\.jpg$/)
    expect(a.body).toEqual({ path: `/assets/${page.id}/${a.body.name}`, name: a.body.name, size: 3 })
    // The same bytes under the same name: the same answer, 200.
    const again = upload('海边 1.JPG', new Uint8Array([1, 2, 3]))
    expect(again.status).toBe(200)
    expect(again.body).toEqual(a.body)
    // Other bytes: other digits.
    expect(upload('海边 1.JPG', new Uint8Array([3, 2, 1])).body.name).not.toBe(a.body.name)
    // Characters a file system refuses are replaced; a name with nothing left is "file".
    expect(upload('a:b?.png', new Uint8Array([1])).body.name).toMatch(/^a-b--[0-9a-f]{8}\.png$/)
    expect(upload('...', new Uint8Array([1])).body.name).toMatch(/^file-[0-9a-f]{8}$/)
  })

  it("keeps a space's icon as the server does: one kind at a time, text checked, an image with a new address each time, managers only", () => {
    const fx = createFixtureServer({ mode: 'single' })
    const on = fx.on()
    const icon = () => fx.data.spaces[0].info.icon
    expect(icon()).toBeNull()
    expect(on('PUT', '/icon', { emoji: '🌸' }).body).toEqual({ icon: { emoji: '🌸' } })
    expect(on('PUT', '/icon', { icon: 'book-open' }).body).toEqual({ icon: { icon: 'book-open' } })
    for (const body of [{ emoji: '🌸', icon: 'book' }, { emoji: 'book-open' }, { emoji: 'ab' }])
      expect(on('PUT', '/icon', body).status, JSON.stringify(body)).toBe(400)
    expect(icon()).toEqual({ icon: 'book-open' })
    const first = (on('PUT', '/icon').body as { icon: { url: string } }).icon.url
    expect(first).toMatch(/\?v=1$/)
    expect(fx.call('GET', `/api/avatars/spaces/${fx.data.spaces[0].info.id}`).status).toBe(200)
    expect((on('PUT', '/icon').body as { icon: { url: string } }).icon.url).toMatch(/\?v=2$/)
    // A text icon takes the image away.
    on('PUT', '/icon', { emoji: '📚' })
    expect(fx.call('GET', `/api/avatars/spaces/${fx.data.spaces[0].info.id}`).status).toBe(404)
    expect(on('DELETE', '/icon').status).toBe(204)
    expect(icon()).toBeNull()
    fx.data.spaces[0].info.permissions = ['read', 'write']
    expect(on('PUT', '/icon', { emoji: '🌸' }).status).toBe(403)
    expect(on('DELETE', '/icon').status).toBe(403)
  })
})

describe('jobs of spaces, as the server makes them', () => {
  const at = Date.parse('2026-12-23T08:00:00Z')
  const scene = () => {
    let now = at
    const fx = createFixtureServer({ mode: 'accounts', now: () => now })
    const space = fx.data.spaces[0].info.id
    return { fx, space, go: (ms: number) => (now += ms) }
  }

  it('makes a new job for a connection that is tried again, and keeps the old one', () => {
    const { fx, space, go } = scene()
    const body = { url: 'https://git.example.com/a/unreached.git', credential: { type: 'token', token: 'x' } }
    const first = fx.call('PUT', `/api/spaces/${space}/remote`, body).body.job
    go(10_000)
    expect(fx.call('GET', `/api/spaces/${space}/remote/job`).body.job.state).toBe('failed')
    const second = fx.call('POST', `/api/spaces/${space}/remote/job/retry`).body.job
    expect(second.id).not.toBe(first.id)
    expect(Date.parse(second.created)).toBe(at + 10_000)
    expect(fx.data.admin.jobs.find((j) => j.id === first.id)?.state).toBe('failed')
  })

  it('has a job that is done for a connection answered at once', () => {
    const { fx, space } = scene()
    const body = { url: 'https://git.example.com/a/b.git', credential: { type: 'token', token: 'x' } }
    expect(fx.call('PUT', `/api/spaces/${space}/remote`, body).status).toBe(200)
    expect(fx.call('GET', `/api/spaces/${space}/remote/job`).body.job.state).toBe('done')
  })

  it('makes no repository and uploads nothing for a move to the server', () => {
    const { fx, space, go } = scene()
    fx.data.admin.spaceModes[space] = { mode: 'tenant', target: 'tgt-acme' }
    fx.call('POST', `/api/spaces/${space}/storage/move`, { mode: 'server' })
    const steps = new Set<string>()
    for (let i = 0; i < 6; i++, go(1000)) steps.add(fx.call('GET', `/api/spaces/${space}/storage/move`).body.job.step)
    expect([...steps]).toEqual(['history', 'attachments', 'switch', 'verify'])
  })

  it('counts no cooldown for a move by an administrator who does not own the space', () => {
    for (const role of ['owner', null] as const) {
      const { fx, space, go } = scene()
      const info = fx.data.spaces[0].info
      if (role) info.role = role
      else delete (info as Partial<typeof info>).role
      fx.data.admin.spaceModes[space] = { mode: 'tenant', target: 'tgt-acme' }
      fx.call('POST', `/api/spaces/${space}/storage/move`, { mode: 'server' })
      go(6000)
      const { job, retryAt } = fx.call('GET', `/api/spaces/${space}/storage/move`).body
      expect(job.state).toBe('done')
      expect(retryAt !== undefined).toBe(role === 'owner')
    }
  })
})
