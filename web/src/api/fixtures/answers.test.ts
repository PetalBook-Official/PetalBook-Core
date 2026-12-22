import { describe, expect, it } from 'vitest'
import { createFixtureServer } from './server'

// The fixtures answer as docs/api.md, "Answers that never came", says.

const PAGES = '/api/spaces/default/pages'
const server = (now?: () => number) => createFixtureServer({ mode: 'accounts', signedIn: true, now })
type Server = ReturnType<typeof server>

const create = (fx: Server, id: string | null, title: string, body = 'Text.\n') =>
  fx.handle(
    'POST',
    PAGES,
    JSON.stringify({ meta: { title }, body }),
    new Headers({ 'Content-Type': 'application/json', ...(id ? { 'PetalBook-Request': id } : {}) }),
  )
const titled = (fx: Server, title: string) =>
  (fx.call('GET', PAGES).body.items as { title: string }[]).filter((p) => p.title === title).length

describe('the headers of every answer', () => {
  it('are on what is found, refused and made to fail, and name one server', () => {
    const fx = server()
    fx.fail('GET', '/api/todos', 503, { code: 'unavailable' })
    const all = ['/api/session', '/api/nothing', '/api/todos'].map((p) => fx.handle('GET', p).headers ?? {})
    for (const h of all) {
      expect(h['PetalBook-API']).toBe('1')
      expect(h['PetalBook-Instance']).toBe(all[0]['PetalBook-Instance'])
    }
    expect(server().handle('GET', '/api/session').headers?.['PetalBook-Instance']).not.toBe(
      all[0]['PetalBook-Instance'],
    )
  })

  it('ping gives back the value it was sent, signed in or not', () => {
    const fx = createFixtureServer({ mode: 'accounts' })
    expect(fx.handle('GET', '/api/ping?n=abc-1')).toMatchObject({
      status: 204,
      headers: { 'PetalBook-Ping': 'abc-1', 'Cache-Control': 'no-store', 'PetalBook-API': '1' },
    })
    expect(fx.handle('GET', '/api/ping').status).toBe(400)
  })
})

describe('a write with an id', () => {
  it('is made once, however often it is sent', () => {
    const fx = server()
    const first = create(fx, 'a', 'Once')
    expect(first.status).toBe(201)
    expect(create(fx, 'a', 'Once')).toEqual(first)
    expect(titled(fx, 'Once')).toBe(1)
    create(fx, 'b', 'Once')
    create(fx, null, 'Once')
    expect(titled(fx, 'Once')).toBe(3)
  })

  it('refuses the id of another write, and one that is no id', () => {
    const fx = server()
    create(fx, 'a', 'Once')
    expect(create(fx, 'a', 'Another').status).toBe(400)
    expect(create(fx, 'a b', 'Another').status).toBe(400)
    expect(titled(fx, 'Another')).toBe(0)
  })

  it('answers already_done for one whose answer was too long to keep', () => {
    const fx = server()
    const long = 'All work and no play.\n'.repeat(60_000)
    expect(create(fx, 'a', 'Long', long).status).toBe(201)
    expect(create(fx, 'a', 'Long', long)).toMatchObject({ status: 409, body: { error: 'already_done' } })
    expect(titled(fx, 'Long')).toBe(1)
  })

  it('is tried again after a failure, and forgotten after ten minutes', () => {
    let at = Date.UTC(2026, 0, 1)
    const fx = server(() => at)
    fx.fail('POST', PAGES, 500, { code: 'internal' }, { times: 1 })
    expect(create(fx, 'a', 'Once').status).toBe(500)
    expect(create(fx, 'a', 'Once').status).toBe(201)
    at += 10 * 60_000
    create(fx, 'a', 'Once')
    expect(titled(fx, 'Once')).toBe(2)
  })
})
