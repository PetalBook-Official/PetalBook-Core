import { describe, expect, it } from 'vitest'
import { addSpaces } from './data/scenes'
import { createFixtureServer } from './server'

// The fixtures' pin routes answer as docs/api.md, "Pinned and recent spaces", says.

const pinned = (fx: ReturnType<typeof createFixtureServer>) =>
  (fx.call('GET', '/api/spaces').body.spaces as { id: string; pinned: boolean }[])
    .filter((s) => s.pinned)
    .map((s) => s.id)

describe('the pin routes', () => {
  it('give a space pinned and visitedAt, not pinned and never visited at first', () => {
    const fx = createFixtureServer({ mode: 'accounts', signedIn: true })
    const s = fx.call('GET', '/api/spaces').body.spaces[0]
    expect(s).toMatchObject({ pinned: false, pinnedAt: null, visitedAt: null })
  })

  it('pin and unpin, and pinning twice or unpinning an unpinned space is 204 and changes nothing', () => {
    const fx = createFixtureServer({ mode: 'accounts', signedIn: true })
    expect(fx.call('PUT', '/api/spaces/default/pin').status).toBe(204)
    const at = fx.call('GET', '/api/spaces').body.spaces[0].pinnedAt
    expect(at).toMatch(/^\d{4}-\d\d-\d\dT[\d:.]+Z$/)
    expect(fx.call('PUT', '/api/spaces/default/pin').status).toBe(204)
    expect(fx.call('GET', '/api/spaces').body.spaces[0].pinnedAt).toBe(at)
    expect(fx.call('DELETE', '/api/spaces/default/pin').status).toBe(204)
    expect(fx.call('DELETE', '/api/spaces/default/pin').status).toBe(204)
    expect(fx.call('GET', '/api/spaces').body.spaces[0]).toMatchObject({ pinned: false, pinnedAt: null })
  })

  it('refuse the 21st pin with 409 pin_limit and the maximum, and an unknown space with 404', () => {
    const fx = createFixtureServer({ mode: 'accounts', signedIn: true, data: (d) => addSpaces(d, 21) })
    for (let i = 1; i <= 20; i++) {
      expect(fx.call('PUT', `/api/spaces/01FMANY${String(i).padStart(3, '0')}/pin`).status).toBe(204)
    }
    const over = fx.call('PUT', '/api/spaces/01FMANY021/pin')
    expect(over.status).toBe(409)
    expect(over.body).toMatchObject({ error: 'pin_limit', current: { max: 20 } })
    // A pinned one pins again at the limit; an unpin makes room.
    expect(fx.call('PUT', '/api/spaces/01FMANY001/pin').status).toBe(204)
    expect(fx.call('DELETE', '/api/spaces/01FMANY001/pin').status).toBe(204)
    expect(fx.call('PUT', '/api/spaces/01FMANY021/pin').status).toBe(204)
    expect(pinned(fx)).toHaveLength(20)
    expect(fx.call('PUT', '/api/spaces/NOSUCH/pin').status).toBe(404)
  })

  it('are 404 in the engine of one space, which has nothing to pin', () => {
    const fx = createFixtureServer({})
    expect(fx.call('PUT', '/api/spaces/default/pin').status).toBe(404)
    expect(fx.call('DELETE', '/api/spaces/default/pin').status).toBe(404)
  })
})
