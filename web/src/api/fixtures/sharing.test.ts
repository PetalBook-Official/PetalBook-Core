import { describe, expect, it } from 'vitest'
import { openedSpace } from './data/scenes'
import { createFixtureServer, type FixtureServer } from './server'

// The fixtures' sharing routes answer as docs/api.md, "Sharing: a space open to its organization", says.

const ORG = '01TNSHARE1'
function start(): FixtureServer {
  const fx = createFixtureServer({ mode: 'accounts', signedIn: true })
  const d = fx.data
  d.admin.tenants.push({ ...d.admin.tenants[0], id: ORG, slug: 'acme', name: 'Acme', default: false, origin: 'admin' })
  d.admin.members[ORG] = [
    {
      userId: d.auth.signedIn!,
      role: 'member',
      via: 'created',
      state: 'active',
      emergency: false,
      joined: '2026-11-01T00:00:00Z',
    },
  ]
  d.auth.currentTenant = ORG
  return fx
}
const MEMBERS = { who: 'members', access: '' }
const READ = { who: 'organization', access: 'read' }
const EDIT = { who: 'organization', access: 'edit' }
const ONLY = { who: 'members', access: [''] }
const OF_NEW = [ONLY, { who: 'organization', access: ['read', 'edit'] }]
const ALL = [...OF_NEW, { who: 'signedIn', access: ['read', 'edit'] }]
const site = (fx: FixtureServer, key: string) => fx.data.admin.settings.find((s) => s.key === key)!.site
const names = (fx: FixtureServer) =>
  (fx.call('GET', '/api/spaces').body.spaces as { name: string }[]).map((s) => s.name)

describe('a space open to its organization', () => {
  it('is found and opened, and is in the list only once it is added', () => {
    const fx = start()
    const id = openedSpace(fx, ORG).info.id
    expect(names(fx)).not.toContain('手册')
    expect(fx.call('GET', '/api/spaces/open').body).toEqual({
      spaces: [{ id, name: '手册', icon: null, access: 'read', listed: false }],
      next: '',
    })
    expect(fx.call('GET', `/api/spaces/${id}`).body.space).toMatchObject({
      role: 'viewer',
      directRole: '',
      permissions: ['read'],
      viaOrganization: true,
      added: false,
      openTo: READ,
    })
    expect(fx.call('PUT', `/api/spaces/${id}/added`).status).toBe(204)
    expect(names(fx)).toContain('手册')
    expect(fx.call('GET', '/api/spaces/open').body.spaces[0].listed).toBe(true)
    expect(fx.call('DELETE', `/api/spaces/${id}/added`).status).toBe(204)
    expect(names(fx)).not.toContain('手册')
    // Pinning adds it; unpinning keeps it.
    fx.call('PUT', `/api/spaces/${id}/pin`)
    fx.call('DELETE', `/api/spaces/${id}/pin`)
    expect(names(fx)).toContain('手册')
  })

  it('says where it is to who may read it, and an administrator who may not is told so', () => {
    const fx = start()
    const space = openedSpace(fx, ORG)
    const where = () => fx.call('GET', `/api/spaces/${space.info.id}/tenant`)
    const me = fx.data.admin.members[ORG][0]
    for (const role of ['admin', 'member'] as const) {
      me.role = role
      expect(where().body).toEqual({ tenant: ORG })
    }
    delete space.access
    expect(where()).toMatchObject({ status: 404, body: { error: 'not_found' } })
    me.role = 'admin'
    expect(where()).toMatchObject({ status: 403, body: { error: 'no_permission' } })
  })

  it('is gone while the settings close it, and back when they do not', () => {
    const fx = start()
    const id = openedSpace(fx, ORG, 'edit').info.id
    fx.call('PUT', `/api/spaces/${id}/added`)
    site(fx, 'sharing.maxOpen').value = 'members'
    expect(names(fx)).not.toContain('手册')
    expect(fx.call('GET', `/api/spaces/${id}`).status).toBe(404)
    expect(fx.call('GET', '/api/spaces/open').body.spaces).toEqual([])
    site(fx, 'sharing.maxOpen').value = 'organization'
    site(fx, 'sharing.maxEdit').value = 'members'
    expect(names(fx)).toContain('手册')
    expect(fx.call('GET', `/api/spaces/${id}/sharing`).body).toEqual({
      organization: { id: ORG, name: 'Acme' },
      general: EDIT,
      inEffect: READ,
      choices: [ONLY, { who: 'organization', access: ['read'] }],
      reason: { key: 'sharing.maxOpen', by: 'site', mode: 'tighten', note: '' },
      link: null,
      takenDown: false,
      canChange: false,
      canLink: false,
      narrowOnly: false,
    })
  })

  it('is changed by who manages its members, as far as the settings allow', () => {
    const fx = start()
    const id = fx.call('POST', '/api/spaces', { name: '团队' }).body.id as string
    const url = `/api/spaces/${id}/sharing`
    expect(fx.call('GET', url).body).toMatchObject({ general: MEMBERS, choices: ALL, reason: null })
    expect(fx.call('PUT', url, READ).body).toMatchObject({ general: READ, inEffect: READ })
    for (const bad of [{ access: 'read' }, { who: 'organization' }, { who: 'anyone', access: 'read' }])
      expect(fx.call('PUT', url, bad).status).toBe(400)
    expect(fx.call('GET', `/api/spaces/${id}/members`).body.general).toEqual(READ)
    site(fx, 'sharing.maxEdit').value = 'members'
    expect(fx.call('PUT', url, EDIT).body).toMatchObject({ error: 'setting_restricted' })
    Object.assign(site(fx, 'sharing.spaceDefault'), { value: 'organizationEdit', lower: { mode: 'lock' } })
    expect(fx.call('PUT', url, MEMBERS).body).toMatchObject({
      error: 'setting_locked',
      current: {
        general: READ,
        inEffect: READ,
        choices: [{ who: 'organization', access: ['read'] }],
        canChange: false,
      },
    })
    // Personal spaces and the personal home are outside of it, locked or not.
    expect(fx.call('PUT', '/api/spaces/default/sharing', READ).status).toBe(409)
    expect(fx.call('GET', '/api/spaces/default/sharing').body).toMatchObject({ organization: null, choices: [ONLY] })
  })

  it('a new space takes the default of the organization, or what was asked for', () => {
    const fx = start()
    site(fx, 'sharing.spaceDefault').value = 'organizationRead'
    const setting = (fx.call('GET', '/api/settings').body.settings as { key: string }[]).find(
      (s) => s.key === 'sharing.spaceDefault',
    )
    expect(setting).toEqual({
      key: 'sharing.spaceDefault',
      effective: READ,
      choices: OF_NEW,
      locked: false,
    })
    expect(fx.call('POST', '/api/spaces', { name: 'A' }).body.openTo).toEqual(READ)
    for (const bad of [null, { who: 'members' }])
      expect(fx.call('POST', '/api/spaces', { name: 'X', general: bad }).status).toBe(400)
    expect(fx.call('POST', '/api/spaces', { name: 'B', general: MEMBERS }).body.openTo).toBeNull()
    site(fx, 'sharing.maxOpen').value = 'members'
    expect(fx.call('POST', '/api/spaces', { name: 'C', general: READ }).body.error).toBe('setting_restricted')
  })
})

describe('a whole space by its link', () => {
  const BY_LINK = { who: 'signedIn', access: 'edit' }
  const make = () => {
    const fx = createFixtureServer({ mode: 'accounts', signedIn: true })
    const d = fx.data
    const s = openedSpace(fx, ORG, 'none')
    d.admin.tenants.push({
      ...d.admin.tenants[0],
      id: ORG,
      slug: 'acme',
      name: 'Acme',
      default: false,
      origin: 'admin',
    })
    const at = `/api/spaces/${s.info.id}`
    // The owner chooses, then somebody of no organization asks.
    s.info.role = 'owner'
    s.info.permissions = ['read', 'write', 'members', 'manage']
    d.admin.members[ORG] = [
      { userId: d.auth.signedIn!, role: 'member', via: 'created', state: 'active', emergency: false, joined: '' },
    ]
    const set = fx.call('PUT', `${at}/sharing`, BY_LINK)
    const asOutsider = () => {
      Object.assign(s.info, { role: '', directRole: '', permissions: [] })
      d.admin.members[ORG] = []
      d.auth.currentTenant = 'default'
    }
    return { fx, s, at, set, asOutsider }
  }
  const openUrl = (fx: FixtureServer, url: string) => {
    const [, id, key] = /\/l\/([^#]+)#(.+)$/.exec(url)!
    return fx.call('POST', `/api/links/${id}/open`, { key })
  }

  it('opens for somebody outside, is listed only once added, and ends when the choice does', () => {
    const { fx, s, at, set, asOutsider } = make()
    expect(set.body).toMatchObject({ general: BY_LINK, inEffect: BY_LINK, canLink: true, takenDown: false })
    asOutsider()
    expect(fx.call('GET', at).status).toBe(404)
    const id = s.info.id
    expect(openUrl(fx, set.body.link.url).body).toEqual({
      kind: 'space',
      space: id,
      page: '',
      access: 'edit',
      guest: false,
    })
    expect(fx.call('GET', at).body.space).toMatchObject({
      role: 'editor',
      permissions: ['read', 'write'],
      viaLink: true,
      viaOrganization: false,
      storeAfter: 6,
    })
    expect(names(fx)).not.toContain('手册')
    expect(fx.call('GET', '/api/shared').body.items).toMatchObject([
      { kind: 'space', space: id, page: '', title: '手册' },
    ])
    s.access = 'read'
    expect(fx.call('GET', at).status).toBe(404)
    s.access = 'linkRead'
    expect(fx.call('GET', at).body.space).toMatchObject({ role: 'viewer', permissions: ['read'] })
    expect(fx.call('DELETE', `/api/shared/${id}/me`).status).toBe(204)
    expect(fx.call('GET', at).status).toBe(404)
  })

  it('is left out by a limit, which says so', () => {
    const { fx, at } = make()
    site(fx, 'sharing.maxOpen').value = 'organization'
    expect(fx.call('GET', `${at}/sharing`).body).toMatchObject({
      general: BY_LINK,
      inEffect: EDIT,
      choices: OF_NEW,
      reason: { key: 'sharing.maxOpen' },
    })
  })
})
