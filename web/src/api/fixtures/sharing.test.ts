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
      openTo: 'read',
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
      access: 'edit',
      inEffect: 'read',
      allowed: ['none', 'read'],
      reason: { key: 'sharing.maxEdit', by: 'site', mode: 'tighten', note: '' },
      canChange: false,
      narrowOnly: false,
    })
  })

  it('is changed by who manages its members, as far as the settings allow', () => {
    const fx = start()
    const id = fx.call('POST', '/api/spaces', { name: '团队' }).body.id as string
    const url = `/api/spaces/${id}/sharing`
    expect(fx.call('GET', url).body).toMatchObject({ access: 'none', allowed: ['none', 'read', 'edit'], reason: null })
    expect(fx.call('PUT', url, { access: 'read' }).body).toMatchObject({ access: 'read', inEffect: 'read' })
    expect(fx.call('GET', `/api/spaces/${id}/members`).body.organization).toEqual({ access: 'read' })
    site(fx, 'sharing.maxEdit').value = 'members'
    expect(fx.call('PUT', url, { access: 'edit' }).body).toMatchObject({ error: 'setting_restricted' })
    Object.assign(site(fx, 'sharing.spaceDefault'), { value: 'organizationEdit', lower: { mode: 'lock' } })
    expect(fx.call('PUT', url, { access: 'none' }).body).toMatchObject({
      error: 'setting_locked',
      current: { access: 'read', inEffect: 'read', allowed: ['read'], canChange: false },
    })
    // Personal spaces and the personal home are outside of it, locked or not.
    expect(fx.call('PUT', '/api/spaces/default/sharing', { access: 'read' }).status).toBe(409)
    expect(fx.call('GET', '/api/spaces/default/sharing').body).toMatchObject({ organization: null, allowed: ['none'] })
  })

  it('a new space takes the default of the organization, or what was asked for', () => {
    const fx = start()
    site(fx, 'sharing.spaceDefault').value = 'organizationRead'
    const setting = (fx.call('GET', '/api/settings').body.settings as { key: string }[]).find(
      (s) => s.key === 'sharing.spaceDefault',
    )
    expect(setting).toEqual({
      key: 'sharing.spaceDefault',
      effective: 'read',
      allowed: ['none', 'read', 'edit'],
      locked: false,
    })
    expect(fx.call('POST', '/api/spaces', { name: 'A' }).body.openTo).toBe('read')
    expect(fx.call('POST', '/api/spaces', { name: 'B', access: 'none' }).body.openTo).toBeNull()
    site(fx, 'sharing.maxOpen').value = 'members'
    expect(fx.call('POST', '/api/spaces', { name: 'C', access: 'read' }).body.error).toBe('setting_restricted')
  })
})
