// @vitest-environment jsdom
// An old address leads, in one step, to a page the person's role lists: never back and forth.
import { act } from 'react'
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { Route, Routes, useLocation } from 'react-router'
import type { PermissionKey } from '@/api/types'
import { SidebarProvider } from '@/components/ui/sidebar'
import { t } from '@/i18n'
import { addTenant, asOrgAdmin, tenancyOn } from '@/testing/adminScene'
import { click, installDomShims, mount, settle, type FxMounted } from '@/testing/harness'
import { AdminGate } from '../AdminGate'

beforeAll(installDomShims)
beforeEach(() => localStorage.clear())

let m: FxMounted | undefined
afterEach(async () => {
  await m?.unmount()
  m = undefined
})

const visited: string[] = []
function Visited() {
  const { pathname, search } = useLocation()
  if (visited.at(-1) !== pathname + search) visited.push(pathname + search)
  // (A redirect that goes round would draw for ever and the test would never end.)
  if (visited.length > 6) throw new Error(`redirected over and over: ${visited.join(' > ')}`)
  return null
}
const routes = (
  <SidebarProvider>
    <Visited />
    <Routes>
      <Route path="/admin/*" element={<AdminGate />} />
    </Routes>
  </SidebarProvider>
)

const OLD = [
  '/admin/settings',
  '/admin/settings/settings',
  ...['features', 'limits', 'login', 'storage', 'people', 'records', 'signin', 'scim', 'captcha', 'welcome'].map(
    (p) => `/admin/settings/${p}`,
  ),
  ...['general', 'hosts', 'mail', 'daily', 'secrets'].map((p) => `/admin/settings/${p}`),
  ...['registration', 'sharing', 'attachments', 'tokens', 'todos', 'daily', 'legal', 'moderation', 'audit'].map(
    (c) => `/admin/settings/people?category=${c}`,
  ),
  '/admin/security/signin',
]

const ROLES: [string, PermissionKey[]][] = [
  ['people only', ['tenant.users.read', 'tenant.users.manage']],
  ['settings, read', ['tenant.settings.read']],
  ['settings, written', ['tenant.settings.read', 'tenant.settings.write']],
  ['tokens only', ['tenant.tokens.read']],
  ['reports only', ['tenant.reports.manage']],
  ['storage only', ['tenant.storage.read']],
]

async function open(address: string, keys: PermissionKey[]) {
  visited.length = 0
  m = await mount(routes, {
    signIn: true,
    entries: [address],
    fixtures: {
      mode: 'accounts',
      data: (d) => {
        tenancyOn(d)
        asOrgAdmin(d, addTenant(d, 'acme', 'Acme'))
        d.auth.users[0]!.permissions = [...keys, 'tenant.spaces.create']
      },
    },
  })
  const drawn = () => document.querySelector('h1') !== null && !document.body.textContent!.includes(t.common.loading)
  await settle(drawn, 'a page')
  // The answers that decide what is listed, and whatever they move.
  await act(async () => void (await new Promise((r) => setTimeout(r, 60))))
  await settle(drawn, 'a page still')
}

describe.each(ROLES)('an old address, for a role of %s', (_, keys) => {
  it.each(OLD)('%s', async (address) => {
    await open(address, keys)
    expect(visited.length, visited.join(' > ')).toBeLessThanOrEqual(2)
    expect(document.body.textContent).not.toContain(t.notFound)
    expect(document.querySelector('h1')).not.toBeNull()
  })
})

// The sidebar's and the tabs' links lead straight to a page the role has; a role that may not read settings has no
// settings tab and no link to one.
const shortcuts = () =>
  [...document.querySelectorAll<HTMLAnchorElement>('[data-listed] a, [role="tablist"] a, a[role="tab"]')].map((a) =>
    a.getAttribute('href')!,
  )
const settle2 = async () => {
  const drawn = () => document.querySelector('h1') !== null && !document.body.textContent!.includes(t.common.loading)
  await act(async () => void (await new Promise((r) => setTimeout(r, 40))))
  await settle(drawn, 'the page')
}

describe.each(ROLES)('the links of the console, for a role of %s', (_, keys) => {
  it('lead straight to where they say, and to no settings for who may not read them', async () => {
    await open('/admin', keys)
    const seen = new Set<string>()
    const todo = shortcuts()
    expect(todo.length).toBeGreaterThan(0)
    while (todo.length > 0) {
      const href = todo.shift()!
      if (seen.has(href)) continue
      seen.add(href)
      const link = [...document.querySelectorAll<HTMLAnchorElement>('a')].find((a) => a.getAttribute('href') === href)
      if (!link) continue
      visited.length = 0
      await click(link)
      await settle2()
      // Where it was and where the link says: no third address.
      expect(visited.at(-1), `${href}: ${visited.join(' > ')}`).toBe(href)
      expect(visited.length, `${href}: ${visited.join(' > ')}`).toBeLessThanOrEqual(2)
      todo.push(...shortcuts())
      if (!keys.includes('tenant.settings.read')) {
        const links = [...document.querySelectorAll('a')].map((a) => a.getAttribute('href') ?? '')
        expect(links.filter((h) => /\/[a-z]+\/settings(\?|$)|\?setting=/.test(h))).toEqual([])
      }
    }
  })
})
