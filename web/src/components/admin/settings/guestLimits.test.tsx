// @vitest-environment jsdom
// What an organization's administrator is shown of editing by guests: nothing while the site leaves them no choice and it
// is off, the limits alone while it is held on, and all of it while they may choose.
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { Route, Routes } from 'react-router'
import type { FixtureData } from '@/api/fixtures/data/model'
import { SidebarProvider } from '@/components/ui/sidebar'
import { addTenant, asOrgAdmin, tenancyOn } from '@/testing/adminScene'
import { installDomShims, mount, settle, type FxMounted } from '@/testing/harness'
import { AdminGate } from '../AdminGate'

beforeAll(installDomShims)
beforeEach(() => localStorage.clear())

let m: FxMounted | undefined
afterEach(async () => {
  await m?.unmount()
  m = undefined
})

async function shown(value: boolean, mode: 'tighten' | 'lock', byTheSite = false) {
  let org = ''
  m = await mount(
    <SidebarProvider>
      <Routes>
        <Route path="/admin/*" element={<AdminGate />} />
      </Routes>
    </SidebarProvider>,
    {
      signIn: true,
      entries: () => [byTheSite ? `/admin/t/${org}/spaces/settings` : '/admin/spaces/settings'],
      fixtures: {
        mode: 'accounts',
        data: (d: FixtureData) => {
          tenancyOn(d)
          const site = d.admin.settings.find((s) => s.key === 'sharing.guestEdit')!.site
          site.value = value
          site.lower = { mode }
          const acme = addTenant(d, 'acme', 'Acme')
          org = acme.id
          if (!byTheSite) asOrgAdmin(d, acme)
        },
      },
    },
  )
  await settle(() => document.querySelector('[data-key="sharing.maxOpen"]') !== null, 'the lines', 750)
  return [...document.querySelectorAll('[data-key^="sharing.guest"]')].map((r) => r.getAttribute('data-key')).sort()
}

describe('editing by guests in an organization’s console', () => {
  const limits = ['sharing.guest.perPage', 'sharing.guest.writesPerHour']
  it('is not there while the site has it off', async () => expect(await shown(false, 'tighten')).toEqual([]))
  it('has its limits while the site holds it on', async () => expect(await shown(true, 'lock')).toEqual(limits))
  it('is all there for an administrator of the site', async () =>
    expect(await shown(false, 'tighten', true)).toEqual([...limits, 'sharing.guestEdit']))
  it('is all there while there is a choice', async () =>
    expect(await shown(true, 'tighten')).toEqual([...limits, 'sharing.guestEdit']))
})
