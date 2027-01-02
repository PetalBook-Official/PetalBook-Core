// @vitest-environment jsdom
// The default organization's logo and its list of secrets are edited on its page at the site, under the note that it
// follows the site, and nowhere else.
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { Route, Routes } from 'react-router'
import { SidebarProvider } from '@/components/ui/sidebar'
import { HOME_TENANT } from '@/lib/currentTenant'
import { tenancyOn } from '@/testing/adminScene'
import { installDomShims, mount, settle, type FxMounted } from '@/testing/harness'
import { AdminGate } from '../AdminGate'

beforeAll(installDomShims)
beforeEach(() => localStorage.clear())

let m: FxMounted | undefined
afterEach(async () => {
  await m?.unmount()
  m = undefined
})

async function open(at: string) {
  m = await mount(
    <SidebarProvider>
      <Routes>
        <Route path="/admin/*" element={<AdminGate />} />
      </Routes>
    </SidebarProvider>,
    { signIn: true, entries: [at], fixtures: { mode: 'accounts', data: (d) => void tenancyOn(d) } },
  )
}
const logo = () => document.querySelector('[data-slot="tenant-logo"]')
const secrets = () => document.querySelector('[data-slot="secrets"]')

describe('the default organization’s logo and secrets', () => {
  it('are on its page at the site', async () => {
    await open(`/admin/tenants/${HOME_TENANT}/settings`)
    await settle(() => logo() !== null && secrets() !== null, 'both', 500)
    expect(document.querySelector('[data-slot="default-settings"]')).not.toBeNull()
  })

  it.each(['/admin/users/general', '/admin/audit/secrets', `/admin/t/${HOME_TENANT}/settings`])(
    'are not at %s',
    async (at) => {
      await open(at)
      await settle(() => document.querySelector('h1') !== null && document.body.textContent!.length > 60, 'the page')
      await new Promise((r) => setTimeout(r, 200))
      expect(logo()).toBeNull()
    },
  )
})
