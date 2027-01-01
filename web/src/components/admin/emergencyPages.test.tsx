// @vitest-environment jsdom
// What a session that holds an organization by its emergency proof is offered: which tabs, which settings, and that
// nothing on them asks the server for what the proof does not reach (the fixtures answer 403 emergency_scope).
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { act } from 'react'
import { Route, Routes } from 'react-router'
import { SidebarProvider } from '@/components/ui/sidebar'
import { SETTING_DEFS } from '@/api/fixtures/data/settingDefs'
import { addTenant, asOrgAdmin, tenancyOn } from '@/testing/adminScene'
import { click, installDomShims, mount, settle, type FxMounted } from '@/testing/harness'
import { AdminGate } from './AdminGate'
import { orgPlace } from './settings/places'

// The proof is the tab's organization's: what the provider of the app says of an address under `/o/{slug}`.
const proof = vi.hoisted(() => ({ held: null as null | { tenant: string; until: string } }))
vi.mock('@/components/layout/TenantProvider', async (original) => {
  const real = await original<typeof import('@/components/layout/TenantProvider')>()
  return { ...real, useTenant: () => ({ ...real.useTenant(), emergency: proof.held }) }
})

beforeAll(installDomShims)
beforeEach(() => localStorage.clear())

let m: FxMounted | undefined
afterEach(async () => {
  await m?.unmount()
  m = undefined
})

// Not lines of the fixtures' organization: the join role has its own control beside the domains, and the others are
// left out for a reader who has nothing to choose in them.
const NOT_LINES = ['domains.joinRole', 'moderation.filter', 'todos.email']

const routes = (
  <SidebarProvider>
    <Routes>
      <Route path="/admin/*" element={<AdminGate />} />
    </Routes>
  </SidebarProvider>
)

const TABS = [
  'users/all',
  'users/invites',
  'users/settings',
  'spaces/settings',
  'storage/settings',
  'exports/settings',
  'security/sso',
  'security/settings',
  'audit/audit',
  'audit/settings',
  'reports/settings',
  'feedback/settings',
  'settings/general',
  'settings/secrets',
]

// The organization settings an emergency session reads and writes: neither one more nor one fewer.
const KEYS = `accounts.multipleEmails admin.viewAs.approval admin.viewAs.notify apps.access apps.idleDays apps.maxDays
apps.platforms attachments.autoCleanup attachments.autoCleanupDays attachments.types audit.api audit.downloads
audit.reads audit.retentionDays audit.signins captcha.contexts connections.useSiteApps daily.api daily.default daily.own
daily.useSiteApis domains.joinRole exports.members features.feedback features.offline features.scim files.maxBytes
groups.adminsAppoint language.default legal.contact legal.privacyUrl legal.termsUrl legal.version
limits.credentialPerMinute mail.useSite moderation.filter moderation.keepDays moderation.respondHours people.showEmails
publishing.githubPages publishing.site quota.bytesPerPerson quota.pagesPerPerson quota.spacesPerPerson
registration.approval registration.domains registration.mode registration.perHour sessions.idleDays sessions.maxDays
sharing.maxEdit sharing.maxOpen sharing.newPeoplePerHour sharing.peoplePerPage sharing.spaceDefault signin.emailCode
signin.emailFirst signin.mode signin.passkeyRoles signin.social signin.ssoOnly storage.advanced.archiveDays
storage.advanced.archiveDaysHigh storage.advanced.evictDays storage.advanced.evictDaysElevated
storage.advanced.prefetch.activeDays storage.advanced.prefetch.enabled storage.assets storage.assets.scope
storage.assets.separate storage.mode storage.partial.unsupported storage.remotes.scope thirdParty.access
thirdParty.maxDays todos.email tokens.access tokens.maxDays`.split(/\s+/)

// The server's routes an emergency proof reaches (its emergencyRoutes) under /api/admin.
const REACHES = [
  /^\/api\/admin\/tenants\/[^/]+(\/(overview|settings|secrets|domains|join-requests|members|providers)(\/.*)?)?$/,
  /^\/api\/admin\/(audit(\/.*)?|confirm|members\/batch)$/,
]

const FRAME = ['GET /api/admin/approvals', 'GET /api/admin/scopes', 'GET /api/admin/third-party/policy']

describe('the administration held by an emergency proof', () => {
  it('has a place for exactly the settings it could edit', () => {
    const placed = SETTING_DEFS.filter((s) => s.layers.includes('tenant'))
      .map((s) => s.key)
      .filter((key) => orgPlace(key, { emergency: true }))
    // `captcha.provider` is not a line: its editor is the organization's captcha form, which the proof does not reach.
    expect(placed.filter((k) => k !== 'captcha.provider').sort()).toEqual(KEYS)
    for (const key of KEYS) {
      const { section, tab } = orgPlace(key, { emergency: true })!
      expect(TABS, key).toContain(`${section}/${tab}`)
    }
  })

  it('offers these tabs, each with something on it, and asks for nothing the proof does not reach', async () => {
    m = await mount(routes, {
      signIn: true,
      fixtures: {
        mode: 'accounts',
        data: (d) => {
          tenancyOn(d)
          const acme = addTenant(d, 'acme', 'Acme')
          asOrgAdmin(d, acme)
          d.auth.currentTenant = acme.id
          proof.held = { tenant: acme.id, until: '' }
          d.auth.gates = { [acme.id]: { code: 'emergency_scope', methods: [] } }
        },
      },
      entries: () => ['/admin/users'],
    })
    const q = (sel: string) => document.querySelector(sel)
    const here = () => q('[data-slot="admin-page-content"]')
    await settle(() => here() !== null, 'the administration', 750)
    const lines = new Set<string>()
    for (const key of TABS) {
      const [section, tab] = key.split('/') as [string, string]
      const link = (to: string) => q(`a[href="/admin/t/${proof.held!.tenant}/${to}"]`)
      process.stdout.write(`AT ${key} ${m.requests.filter((r) => r.url.includes('/api/admin/spaces')).length}\n`)
      const top = link(section) ?? link(key)
      process.stdout.write(
        `URLS ${key} ${[...new Set(m.requests.filter((r) => r.url.startsWith('/api/admin/')).map((r) => r.url))].join(' ')}\n`,
      )
      await click(top)
      const own = link(key)
      if (own && own !== top) await click(own)
      await settle(() => m!.qc.isFetching() === 0 && (here()?.textContent ?? '') !== '', `${key} ${tab}`, 500)
      // The page that leaves is drawn for a moment beside the one that comes.
      await act(async () => void (await new Promise((r) => setTimeout(r, 500))))
      await settle(() => m!.qc.isFetching() === 0, key)
      for (const fold of document.querySelectorAll('[data-slot="fold"] > button[aria-expanded="false"]'))
        await click(fold)
      for (const row of document.querySelectorAll('[data-slot="admin-page-content"] [data-key]'))
        lines.add(row.getAttribute('data-key')!)
      process.stdout.write(
        `PAGE ${key} [${[...document.querySelectorAll('[data-slot="admin-page-content"] [data-key]')].map((r) => r.getAttribute('data-key')).join(' ')}] ${m.requests.filter((r) => r.url.includes('/api/admin/spaces')).length} ${document.querySelector('[data-slot="admin-page-content"]')!.textContent!.slice(0, 60)}\n`,
      )
    }
    expect([...lines].sort()).toEqual(KEYS.filter((k) => !NOT_LINES.includes(k)))
    // Every request of the administration is one the proof reaches.
    const beyond = m.requests
      .map((r) => `${r.method} ${new URL(r.url, 'http://x').pathname}`)
      .filter((r) => r.includes(' /api/admin/') && !REACHES.some((re) => re.test(r.split(' ')[1]!)))
    // The console's frame asks for these whatever the session holds, and the server refuses them; no page adds one.
    expect([...new Set(beyond)].sort()).toEqual(FRAME)
  }, 400_000)
})
