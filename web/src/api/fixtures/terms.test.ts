import { describe, expect, it } from 'vitest'
import { MOCK_ADMIN } from './data/people.ts'
import { createFixtureServer } from './server.ts'

// The fixture's terms (routes/terms.ts) keep the protocol the pages rely on: a version in force refuses everything but
// the account, session, meta and sign-out until it is agreed to at that version; the counts follow.

function signedIn() {
  const fx = createFixtureServer({ mode: 'accounts' })
  fx.call('POST', '/api/login', { identifier: MOCK_ADMIN.username, password: MOCK_ADMIN.password })
  return fx
}

describe('the fixture server, terms that changed', () => {
  it('refuses with the layer, links and version until the version is agreed to, then counts it', () => {
    const fx = signedIn()
    expect(fx.call('GET', '/api/admin/terms').body).toEqual({ version: '', accepted: 0, pending: 0 })
    expect(fx.call('PUT', '/api/admin/settings/legal.version', { value: 'v1', notify: true }).status).toBe(200)
    const refused = fx.call('GET', '/api/spaces')
    expect(refused.status).toBe(403)
    expect(refused.body).toMatchObject({
      error: 'terms_required',
      layer: 'site',
      version: 'v1',
      termsUrl: '',
      privacyUrl: '',
    })
    // Counted as pending for everyone, and the notice went to everyone once.
    expect(fx.sent.mail.filter((x) => x.kind === 'terms_notice')).toHaveLength(1)
    expect(fx.call('POST', '/api/account/terms', { layer: 'site', version: 'v0' }).status).toBe(409)
    expect(fx.call('POST', '/api/account/terms', { layer: 'nowhere', version: 'v1' }).status).toBe(400)
    expect(fx.call('POST', '/api/account/terms', { layer: 'site', version: 'v1' }).status).toBe(200)
    expect(fx.call('GET', '/api/spaces').status).toBe(200)
    expect(fx.call('GET', '/api/admin/terms').body).toEqual({ version: 'v1', accepted: 1, pending: 0 })
    // A notice is for the version only; another version starts the count over.
    expect(fx.call('PUT', '/api/admin/settings/registration.perHour', { value: 5, notify: true }).status).toBe(400)
    fx.call('PUT', '/api/admin/settings/legal.version', { value: 'v2' })
    expect(fx.call('GET', '/api/spaces').body).toMatchObject({ error: 'terms_required', version: 'v2' })
  })
})
