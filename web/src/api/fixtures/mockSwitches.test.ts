import { afterEach, describe, expect, it } from 'vitest'
import { createFixtureServer, type FixtureServer } from './server'
import type { FixtureOptions } from './data/model'
import { isHighRisk, reverifyData } from './routes/reverify'

// The dev mock's switches (dev/mock.ts) and the routes the fixtures ask to verify again on (routes/reverify.ts).

// The mock is a Node file of the dev server (it has Node's types, which the app's program has not): it is loaded by a path
// the type checker does not follow.
const DEV_MOCK = '../../../dev/mock.ts'
const { optionsFromEnv } = (await import(/* @vite-ignore */ DEV_MOCK)) as { optionsFromEnv: () => FixtureOptions }

// The app's program has no Node types: the environment of the test process, as the mock reads it.
declare const process: { env: Record<string, string | undefined> }
const env = process.env

const KEYS = [
  'MOCK_NO_SPACES',
  'MOCK_MODE',
  'MOCK_ORGS',
  'MOCK_EMERGENCY',
  'MOCK_SCOPED',
  'MOCK_HOME',
  'MOCK_MOVES',
  'MOCK_TO_DELETE',
  'MOCK_VIEWAS',
]
afterEach(() => {
  for (const k of KEYS) delete env[k]
})
const mock = (set: Record<string, string>) => {
  Object.assign(env, { MOCK_MODE: 'accounts', ...set })
  return createFixtureServer(optionsFromEnv())
}
const get = (fx: FixtureServer, path: string, headers?: Record<string, string>) =>
  fx.handle('GET', path, undefined, new Headers(headers))

describe('MOCK_SCOPED', () => {
  it('opens a session that is for Acme alone, with the account answering as such', () => {
    const fx = mock({ MOCK_ORGS: '1', MOCK_SCOPED: '1' })
    const user = (
      get(fx, '/api/session').body as { user: { scoped?: string; current?: string; tenants: { slug: string }[] } }
    ).user
    expect(user.scoped).toBeTruthy()
    expect(user.current).toBe(user.scoped)
    expect(user.tenants.map((t) => t.slug)).toEqual(['acme'])
    // What it may do is Acme's: not the whole site's.
    expect((user as { siteAdmin?: boolean }).siteAdmin).toBe(false)
  })

  it('is not scoped without the switch, and needs the organizations', () => {
    const fx = mock({ MOCK_ORGS: '1' })
    expect((get(fx, '/api/session').body as { user?: { scoped?: string } }).user?.scoped).toBeUndefined()
    delete env.MOCK_ORGS
    expect(() => mock({ MOCK_SCOPED: '1' })).toThrow(/MOCK_ORGS/)
  })
})

describe('MOCK_EMERGENCY', () => {
  it('has the emergency administrator ready, and the second administrator of Acme not ready', () => {
    const fx = mock({ MOCK_ORGS: '1', MOCK_EMERGENCY: '1' })
    fx.handle('POST', '/api/login', JSON.stringify({ username: 'admin', password: 'petalbook-admin' }))
    const acme = (fx.handle('GET', '/api/admin/tenants').body as { items: { id: string; slug: string }[] }).items.find(
      (t) => t.slug === 'acme',
    )!
    const members = (
      get(fx, `/api/admin/tenants/${acme.id}/members`).body as {
        members: { emergency: boolean; ready: boolean; role: string }[]
      }
    ).members
    const emergency = members.filter((m) => m.emergency)
    expect(emergency).toHaveLength(1)
    expect(emergency[0].ready).toBe(true)
    const other = members.filter((m) => !m.emergency && m.role === 'admin')
    expect(other).toHaveLength(1)
    expect(other[0].ready).toBe(false)
  })
})

describe('MOCK_MOVES', () => {
  const moves = (value: string) => {
    const fx = mock({ MOCK_ORGS: '1', MOCK_MOVES: value })
    fx.handle('POST', '/api/login', JSON.stringify({ username: 'admin', password: 'petalbook-admin' }))
    const acme = (fx.handle('GET', '/api/admin/tenants').body as { items: { id: string; slug: string }[] }).items.find(
      (t) => t.slug === 'acme',
    )!
    return get(fx, `/api/admin/tenants/${acme.id}/storage/moves`).body as {
      effective: { usable: boolean }
      items: unknown[]
    }
  }
  it("lists three of Acme's spaces to move, or none while its target is missing", () => {
    expect(moves('1').items).toHaveLength(3)
    const none = moves('unusable')
    expect([none.effective.usable, none.items.length]).toEqual([false, 0])
  })
})

describe('MOCK_TO_DELETE', () => {
  it('has as many repositories that wait to be deleted, each in one state the server knows', () => {
    const fx = mock({ MOCK_TO_DELETE: '100' })
    fx.handle('POST', '/api/login', JSON.stringify({ username: 'admin', password: 'petalbook-admin' }))
    const { toDelete } = get(fx, '/api/admin/storage/site-target').body as {
      toDelete: { repositoryId: number; reason: string; emptiedAt: string | null }[]
    }
    expect(new Set(toDelete.map((r) => r.repositoryId)).size).toBe(100)
    expect(new Set(toDelete.map((r) => r.reason)).size).toBe(11)
    expect(toDelete.some((r) => r.emptiedAt)).toBe(true)
  })

  it('has the storage organization and none that waits for 0', () => {
    const fx = mock({ MOCK_TO_DELETE: '0' })
    fx.handle('POST', '/api/login', JSON.stringify({ username: 'admin', password: 'petalbook-admin' }))
    const body = get(fx, '/api/admin/storage/site-target').body as { target: unknown; toDelete: unknown[] }
    expect(body.target).not.toBeNull()
    expect(body.toDelete).toEqual([])
  })
})

describe('the routes that ask to verify again', () => {
  const asks = (method: string, path: string, body: unknown = {}, d = undefined) => isHighRisk(method, path, body, d)

  it('are the routes the server pins as always asking', () => {
    for (const [m, p] of [
      ['POST', '/api/account/tokens'],
      ['PUT', '/api/admin/mail'],
      ['PUT', '/api/admin/security'],
      ['POST', '/api/admin/providers'],
      ['PUT', '/api/admin/providers/x'],
      ['PATCH', '/api/admin/providers/x'],
      ['DELETE', '/api/admin/providers/x'],
      ['POST', '/api/admin/providers/github/manifest'],
      ['POST', '/api/admin/providers/github/manifest/retry'],
      ['POST', '/api/admin/tenants/T1/providers'],
      ['PATCH', '/api/admin/tenants/T1/providers/x'],
      ['DELETE', '/api/admin/tenants/T1/domains/example.com'],
      ['PUT', '/api/admin/tenants/T1/members/U1/emergency'],
    ])
      expect(asks(m, p), `${m} ${p}`).toBe(true)
    expect(asks('GET', '/api/admin/mail')).toBe(false)
  })

  it('ask only for the requests the handler says: a rule of signing in, an administrator made, a way in changed', () => {
    expect(asks('PUT', '/api/admin/settings/signin.mode')).toBe(true)
    expect(asks('PUT', '/api/admin/settings/registration.mode')).toBe(true)
    expect(asks('PUT', '/api/admin/settings/features.tenancy')).toBe(false)
    expect(asks('PUT', '/api/admin/tenants/T1/settings/signin.captcha')).toBe(true)
    expect(asks('PUT', '/api/admin/tenants/T1/settings/mail.from')).toBe(false)

    expect(asks('POST', '/api/invites', { role: 'admin' })).toBe(true)
    expect(asks('POST', '/api/invites', { role: 'member', siteAdmin: true })).toBe(true)
    expect(asks('POST', '/api/invites', { role: 'member' })).toBe(false)
    expect(asks('POST', '/api/admin/users', { username: 'x' })).toBe(true)
    expect(asks('POST', '/api/admin/members/batch', { rows: [{ user: 'a', role: 'admin' }] })).toBe(true)
    expect(asks('POST', '/api/admin/members/batch', { dryRun: true, rows: [{ user: 'a', role: 'admin' }] })).toBe(false)
    expect(asks('POST', '/api/admin/members/batch', { rows: [{ user: 'a', role: 'member' }] })).toBe(false)
    expect(asks('PATCH', '/api/admin/tenants/T1/members/U1', { role: 'admin' })).toBe(true)
    expect(asks('PATCH', '/api/admin/tenants/T1/members/U1', { role: 'member' })).toBe(false)

    expect(asks('PATCH', '/api/users/U1', { role: 'admin' })).toBe(true)
    expect(asks('PATCH', '/api/users/U1', { disabled: true })).toBe(true)
    expect(asks('PATCH', '/api/users/U1', { name: 'New name' })).toBe(false)
    expect(asks('PATCH', '/api/users/U1', { quota: {} })).toBe(false)
    for (const [m, p] of [
      ['POST', '/api/users/U1/password'],
      ['POST', '/api/users/U1/password-reset'],
      ['DELETE', '/api/users/U1/passkeys/K1'],
      ['DELETE', '/api/users/U1'],
      ['DELETE', '/api/users/U1/sessions'],
      ['DELETE', '/api/users/U1/sessions/S1'],
      ['DELETE', '/api/users/U1/links/L1'],
    ])
      expect(asks(m, p), `${m} ${p}`).toBe(true)
  })

  it('ask for a confirmed bulk action exactly when its single twin asks', () => {
    const fx = createFixtureServer({ mode: 'accounts' })
    const d = (fx as unknown as { data: { admin: { confirms: Record<string, { action: string }> } } }).data
    const plans = { a: 'delete_users', b: 'set_emergency', c: 'delete_spaces', d: 'purge' }
    for (const [token, action] of Object.entries(plans)) d.admin.confirms[token] = { action }
    const bulk = (confirm: string) => isHighRisk('POST', '/api/admin/bulk', { confirm }, d as never)
    expect([bulk('a'), bulk('b'), bulk('c'), bulk('d')]).toEqual([true, true, false, false])
    expect(reverifyData().stale).toBe(true)
  })
})

describe('MOCK_HOME', () => {
  const dashboard = (fx: FixtureServer) => {
    fx.handle('POST', '/api/login', JSON.stringify({ username: 'admin', password: 'petalbook-admin' }))
    return get(fx, '/api/admin/dashboard').body as {
      attention: { items: { kind: string }[] }
      capacity: { people: { count: number } }
      sensitive: { items: unknown[] }
    }
  }

  it('has something wrong in every place of the home, and a clean scene without it', () => {
    const wrong = dashboard(mock({ MOCK_ORGS: '1' }))
    expect(wrong.attention.items.length).toBeGreaterThan(5)
    expect(wrong.capacity.people.count).toBeGreaterThan(0)
    expect(wrong.sensitive.items.length).toBeGreaterThan(0)
    const clean = dashboard(mock({ MOCK_ORGS: '1', MOCK_HOME: 'clean' }))
    expect(clean.attention.items).toEqual([])
    expect(clean.capacity.people.count).toBe(0)
    expect(clean.sensitive.items).toEqual([])
  })
})

describe('MOCK_MODE=local', () => {
  it('plays the engine of several spaces: the flag in the session, a folder for each space, and none with MOCK_NO_SPACES', () => {
    const fx = mock({ MOCK_MODE: 'local' })
    const session = get(fx, '/api/session').body as { mode: string; local?: { multiSpace: boolean } }
    expect(session).toMatchObject({ mode: 'single', local: { multiSpace: true } })
    const spaces = (get(fx, '/api/spaces').body as { spaces: { name: string; path?: string }[] }).spaces
    expect(spaces.map((s) => s.name)).toEqual(['My notes', 'Research'])
    expect(spaces.every((s) => s.path)).toBe(true)
    expect(
      (get(mock({ MOCK_MODE: 'local', MOCK_NO_SPACES: '1' }), '/api/spaces').body as { spaces: [] }).spaces,
    ).toEqual([])
    delete env.MOCK_NO_SPACES
  })

  it('answers the refusals of the engine: a folder that is a space, files of a folder that is not the engine’s', () => {
    const fx = mock({ MOCK_MODE: 'local' })
    expect(
      fx.handle('POST', '/api/spaces', JSON.stringify({ path: '/home/demo/Documents/research notes/' })).status,
    ).toBe(409)
    expect(fx.handle('POST', '/api/spaces', JSON.stringify({ path: 'relative' })).status).toBe(400)
    expect(fx.handle('POST', '/api/spaces', JSON.stringify({ path: '/home/demo' })).status).toBe(400)
    const made = fx.handle('POST', '/api/spaces', JSON.stringify({ name: 'Tang' }))
    expect(made.status).toBe(201)
    const id = (made.body as { id: string }).id
    expect(fx.handle('DELETE', '/api/spaces/01FSRESEAR?files=delete').body).toMatchObject({ error: 'external_path' })
    expect(fx.handle('DELETE', `/api/spaces/${id}?files=delete`).status).toBe(204)
    expect(fx.handle('DELETE', `/api/spaces/${id}`).status).toBe(404)
  })
})

describe('MOCK_VIEWAS', () => {
  const login = (fx: FixtureServer) =>
    fx.handle('POST', '/api/login', JSON.stringify({ username: 'admin', password: 'petalbook-admin' }))

  it('puts what each token says in the settings, the approvals list and the person’s requests', () => {
    const fx = mock({ MOCK_VIEWAS: 'approval,consent,approvals,asked' })
    login(fx)
    const settings = (get(fx, '/api/admin/settings').body as { settings: { key: string; site: { value: unknown } }[] })
      .settings
    const value = (k: string) => settings.find((s) => s.key === k)?.site.value
    expect(value('admin.viewAs.approval')).toBe(true)
    expect(value('admin.viewAs.notify')).toBe('before')
    expect((get(fx, '/api/admin/approvals').body as { approvals: unknown[] }).approvals).toHaveLength(2)
    expect((get(fx, '/api/me/view-requests').body as { requests: unknown[] }).requests).toHaveLength(1)
    const notice = (
      get(fx, '/api/notifications').body as { items: { kind: string; payload: { pending?: boolean } }[] }
    ).items.find((n) => n.kind === 'viewed_as')
    expect(notice?.payload.pending).toBe(true)
  })

  it('holds a view for approval, and a stand-in decides after the time it names', () => {
    const fx = mock({ MOCK_VIEWAS: 'approval' })
    login(fx)
    const olive = fx.data.auth.users.find((u) => u.username === 'olive')!
    const first = fx.handle('POST', `/api/admin/users/${olive.id}/view-as`, JSON.stringify({ reason: 'r' }))
    expect(first.status).toBe(409)
    expect(fx.data.admin.safeguards.approvals[0].auto).toMatchObject({ approve: true })
  })

  it('refuses a token it does not know', () => {
    expect(() => mock({ MOCK_VIEWAS: 'approval,nonsense' })).toThrow(/nonsense/)
  })
})
