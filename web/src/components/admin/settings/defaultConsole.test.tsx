// @vitest-environment jsdom
// The default organization follows the site: its console has no page whose saves the server would refuse, only the one
// that says so.
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { Route, Routes, useLocation } from 'react-router'
import type { FixtureData } from '@/api/fixtures/data/model'
import { SidebarProvider } from '@/components/ui/sidebar'
import { HOME_TENANT } from '@/lib/currentTenant'
import { asTenantAdmin, tenancyOn } from '@/testing/adminScene'
import { installDomShims, mount, settle, type FxMounted } from '@/testing/harness'
import { AdminGate } from '../AdminGate'

beforeAll(installDomShims)
beforeEach(() => localStorage.clear())

let m: FxMounted | undefined
afterEach(async () => {
  await m?.unmount()
  m = undefined
})

const visited: string[] = []
function Where() {
  visited.push(useLocation().pathname)
  return null
}
const routes = (
  <SidebarProvider>
    <Where />
    <Routes>
      <Route path="/admin/*" element={<AdminGate />} />
    </Routes>
  </SidebarProvider>
)

const scoped = `/admin/t/${HOME_TENANT}`
describe.each([
  ['a site administrator in its scope', scoped, (d: FixtureData) => tenancyOn(d)],
  ['its own administrator', '/admin', (d: FixtureData) => void (tenancyOn(d), asTenantAdmin(d))],
])('the default organization’s console, for %s', (_, base, data) => {
  it.each(['users/welcome', 'reports/words', 'settings/welcome'])('has no %s', async (page) => {
    m = await mount(routes, { signIn: true, fixtures: { mode: 'accounts', data }, entries: [`${base}/${page}`] })
    await settle(() => visited.at(-1) !== `${base}/${page}` && document.querySelector('h1') !== null, `leaving ${page}`)
    const links = [...document.querySelectorAll('a')].map((a) => a.getAttribute('href'))
    expect(links.filter((h) => /\/(welcome|words)$/.test(h ?? ''))).toEqual([])
  })

  it('has the one page that says whose settings it follows', async () => {
    m = await mount(routes, { signIn: true, fixtures: { mode: 'accounts', data }, entries: [`${base}/settings`] })
    await settle(() => document.querySelector('[data-slot="default-settings"]') !== null, 'the page')
  })
})
