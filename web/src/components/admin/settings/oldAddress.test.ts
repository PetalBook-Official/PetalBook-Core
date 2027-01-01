import { describe, expect, it } from 'vitest'
import { newAddress, newTenantSearch } from './oldAddress'

const to = (address: string, site: boolean) => {
  const url = new URL(address, 'http://x')
  const [, section, tab] = url.pathname.split('/').slice(1)
  const r = newAddress(url.pathname.split('/')[2] ?? section, url.pathname.split('/')[3] ?? tab, url.search, { site })
  if (!r) return null
  return r.tenant ? `/admin/tenants/${r.tenant}/${r.tab}${r.search}` : `/admin/${r.section}/${r.tab}${r.search}`
}

// [the old address, where it leads at the site, where it leads in an organization's console]
const PATHS: [string, string | null, string | null][] = [
  ['/admin/settings', '/admin/users/settings', '/admin/settings/general'],
  ['/admin/settings/settings', '/admin/users/settings', '/admin/settings/general'],
  ['/admin/settings/features', '/admin/tenants/settings', '/admin/spaces/settings'],
  ['/admin/settings/limits', '/admin/users/settings', '/admin/users/settings'],
  ['/admin/settings/login', '/admin/security/settings', '/admin/security/settings'],
  ['/admin/settings/storage', '/admin/storage/settings', '/admin/storage/settings'],
  ['/admin/settings/people', '/admin/users/settings', '/admin/users/settings'],
  ['/admin/settings/records', '/admin/audit/settings', '/admin/audit/settings'],
  ['/admin/settings/signin', '/admin/security/providers', '/admin/security/sso'],
  ['/admin/settings/scim', '/admin/tenants/settings', '/admin/security/scim'],
  ['/admin/settings/captcha', '/admin/security/captcha', '/admin/security/captcha'],
  ['/admin/settings/welcome', '/admin/users/welcome', '/admin/users/welcome'],
  ['/admin/settings/hosts', '/admin/tenants/settings', null],
  ['/admin/settings/mail', '/admin/mail/settings', null],
  ['/admin/settings/daily', '/admin/daily/settings', null],
  ['/admin/settings/secrets', '/admin/status/secrets', null],
  ['/admin/settings/general', null, null],
  ['/admin/security/signin', '/admin/security/settings', '/admin/security/sso'],
  // Only the site had these pages.
  ['/admin/storage/rules', '/admin/storage/settings?setting=storage.remotes.scope', null],
  ['/admin/storage/budget', '/admin/storage/usage?open=budget', null],
  ['/admin/storage/site', '/admin/storage/connections?open=site', null],
  ['/admin/storage/bucket', '/admin/storage/connections?open=bucket', null],
  ['/admin/storage/connections', null, null],
  ['/admin/users/all', null, null],
]

// [the category, at the site, in an organization]
const CATEGORIES: [string, string, string][] = [
  ['registration', 'users/settings', 'users/settings'],
  ['quota', 'users/settings', 'users/settings'],
  ['orgCreation', 'tenants/settings', 'users/settings'],
  ['domains', 'tenants/settings', 'security/sso'],
  ['features', 'tenants/settings', 'spaces/settings'],
  ['sharing', 'spaces/settings', 'spaces/settings'],
  ['attachments', 'storage/settings', 'storage/settings'],
  ['exports', 'exports/settings', 'exports/settings'],
  ['tokens', 'security/settings', 'security/settings'],
  ['rate', 'status/settings', 'security/settings'],
  ['todos', 'mail/settings', 'settings/mail'],
  ['daily', 'daily/settings', 'settings/daily'],
  ['legal', 'links/settings', 'settings/general'],
  ['moderation', 'reports/settings', 'reports/settings'],
  ['usage', 'statistics/settings', 'settings/general'],
  ['audit', 'audit/settings', 'audit/settings'],
  ['welcome', 'users/welcome', 'users/welcome'],
  ['nothing', 'users/settings', 'settings/general'],
]

describe('former addresses of the console', () => {
  it.each(PATHS)('%s', (old, site, org) => {
    expect(to(old, true)).toBe(site)
    expect(to(old, false)).toBe(org)
  })

  it.each(CATEGORIES)('?category=%s', (category, site, org) => {
    for (const param of ['category', 'tenantCategory']) {
      expect(to(`/admin/settings?${param}=${category}`, true)).toBe(`/admin/${site}`)
      expect(to(`/admin/settings/features?${param}=${category}`, false)).toBe(`/admin/${org}`)
    }
  })

  it('keeps the rest of the query', () => {
    expect(to('/admin/settings/signin?provider_test=ok&provider=1', true)).toBe(
      '/admin/security/providers?provider_test=ok&provider=1',
    )
    expect(to('/admin/settings/signin?sso_error=x', false)).toBe('/admin/security/sso?sso_error=x')
  })

  it('leads a picked organization to its own page', () => {
    expect(to('/admin/settings/limits?tenant=01A', true)).toBe('/admin/tenants/01A/settings?group=users')
    expect(to('/admin/settings?tenant=01A&category=mail', true)).toBe('/admin/tenants/01A/settings?group=general')
    expect(to('/admin/settings/login?tenant=', true)).toBe('/admin/security/settings')
  })

  it("puts an old part of an organization's page in the new one", () => {
    expect(newTenantSearch('?group=login')).toBe('?group=security')
    expect(newTenantSearch('?group=storage')).toBeNull()
    expect(newTenantSearch('?tenantCategory=sharing')).toBe('?group=spaces')
  })

  it("leaves the default organization's one page", () => {
    expect(newAddress('settings', 'general', '', { site: false, asDefault: true })).toBeNull()
  })
})
