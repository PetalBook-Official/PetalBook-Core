// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, expect, it } from 'vitest'
import { t } from '@/i18n'
import { tp } from '@/i18n/people'
import { installDomShims, mount, settle, type FxMounted } from '@/testing/harness'
import { addTenant, tenancyOn } from '@/testing/adminScene'
import { TenantLogo } from './TenantLogo'

// "No logo yet" is a statement about the organization; it is not made before the organization is read.

beforeAll(installDomShims)
beforeEach(() => localStorage.clear())

let m: FxMounted | undefined
afterEach(async () => {
  await m?.unmount()
  m = undefined
})

it('does not say there is no logo while the organization is being read', async () => {
  let release: () => void = () => undefined
  const gate = new Promise<void>((resolve) => (release = resolve))
  let id = ''
  m = await mount(<TenantLogo tenant="01TNACMEXX" name="Acme" />, {
    signIn: true,
    fixtures: {
      mode: 'accounts',
      empty: true,
      data: (d) => {
        tenancyOn(d)
        id = addTenant(d, 'acme', 'Acme').id
      },
    },
    delay: (_method, url) => (/\/tenants\/[^/]+$/.test(url) ? gate : 0),
  })
  await settle(() => document.querySelector('[data-slot="tenant-logo"]') !== null, 'the logo section')
  expect(id).not.toBe('')
  expect(document.body.textContent).not.toContain(tp.logo.none)
  expect(document.body.textContent).not.toContain(tp.logo.has)
  expect(document.querySelector('[data-slot="skeleton"]')).not.toBeNull()
  // It is announced as busy, with a label, and the picker waits with it.
  const status = document.querySelector('[role="status"][aria-busy="true"]')
  expect(status?.textContent).toBe(t.common.loading)
  const choose = [...document.querySelectorAll('button')].find((b) => b.textContent?.includes(tp.logo.choose))
  expect(choose?.disabled).toBe(true)
  release()
})
