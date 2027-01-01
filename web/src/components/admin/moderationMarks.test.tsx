// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { Route, Routes } from 'react-router'
import type { FixtureData } from '@/api/fixtures/data/model'
import { SidebarProvider } from '@/components/ui/sidebar'
import { click, installDomShims, mount, settle, type FxMounted } from '@/testing/harness'
import { addSpace, addTenant, asOrgAdmin, setSite } from '@/testing/adminScene'
import { ta } from '@/i18n/admin'
import { tp } from '@/i18n/publish'
import { AdminGate } from './AdminGate'

// What reports and takedowns leave on the other pages of the console: the status page's warnings about the terms and
// the contact address, and "by the site" on a space an organization's administrators cannot restore.

beforeAll(installDomShims)
beforeEach(() => localStorage.clear())

let m: FxMounted | undefined
afterEach(async () => {
  await m?.unmount()
  m = undefined
})

const routes = (
  <SidebarProvider>
    <Routes>
      <Route path="/admin/*" element={<AdminGate />} />
      <Route path="*" element={<div>elsewhere</div>} />
    </Routes>
  </SidebarProvider>
)

const open = async (scene: (d: FixtureData) => string) => {
  let path = ''
  m = await mount(routes, {
    signIn: true,
    fixtures: { mode: 'accounts', data: (d) => void (path = scene(d)) },
    entries: () => [path],
  })
}
const q = (s: string) => document.querySelector<HTMLElement>(s)

describe('the status page on terms and the contact address', () => {
  it('warns of each thing that is missing, with the way to its setting', async () => {
    await open((d) => {
      setSite(d, 'registration.mode', 'open')
      return '/admin/status'
    })
    await settle(() => q('[data-slot="legal-warnings"]') !== null, 'the warnings')
    const contact = q('[data-notice="contact_missing"]')!
    expect(contact.textContent).toContain(ta.status.legal.contact_missing(ta.status.legal.registrationOpen))
    expect(contact.querySelector('a')!.getAttribute('href')).toBe('/admin/links/settings?setting=legal.contact')
    expect(q('[data-notice="terms_missing"]')).not.toBeNull()
  })
})

describe('a space the site acted on, in an organization’s console', () => {
  it('is marked as the site’s, and cannot be enabled there', async () => {
    let tenant = ''
    await open((d) => {
      d.features['features.tenancy'] = true
      const t = addTenant(d, 'acme', 'Acme')
      tenant = t.id
      asOrgAdmin(d, t)
      const s = addSpace(d, '停用我')
      s.tenant = tenant
      s.info.disabled = true
      s.disabledBySite = true
      return `/admin/t/${tenant}/spaces`
    })
    await settle(() => document.body.textContent!.includes(ta.spaces.disabledBySite), 'the mark')
    await click(q(`[aria-label="${ta.spaces.moreFor('停用我')}"]`))
    await settle(() => document.querySelector('[role="menuitem"]') !== null, 'the menu')
    const enable = [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find((i) =>
      i.textContent!.includes(ta.spaces.enableBySite),
    )!
    expect(enable.getAttribute('aria-disabled')).toBe('true')
    expect(tp.admin.badgeBySite).not.toBe(tp.admin.badge)
  })
})
