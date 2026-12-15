// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { act } from 'react'
import { Route, Routes } from 'react-router'
import { createRoot } from 'react-dom/client'
import { giveLogo } from '@/api/fixtures/data/avatars'
import { applyLogo, keys } from '@/api/hooks'
import type { SessionInfo } from '@/api/types'
import { PlaceList } from '@/components/layout/TenantSwitcher'
import { SidebarProvider } from '@/components/ui/sidebar'
import { apiErrorText } from '@/i18n/apiErrors'
import { tp } from '@/i18n/people'
import { click, installDomShims, mount, settle, type FxMounted } from '@/testing/harness'
import { addTenant, asTenantAdmin, tenancyOn } from '@/testing/adminScene'
import { AdminGate } from './AdminGate'

// An organisation's logo: upload and remove on its page (site) and in the console of its administrators, with the
// same checks as a person's picture, and shown in the switcher and on the tenants' pages.

beforeAll(() => {
  installDomShims()
  URL.createObjectURL = () => 'blob:preview'
  URL.revokeObjectURL = () => undefined
})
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
const w = tp.logo
let tenant = ''
async function open(path: (id: string) => string, scene?: (d: Parameters<typeof giveLogo>[0], id: string) => void) {
  m = await mount(routes, {
    signIn: true,
    fixtures: {
      mode: 'accounts',
      empty: true,
      data: (d) => {
        tenancyOn(d)
        tenant = addTenant(d, 'acme', 'Acme').id
        scene?.(d, tenant)
      },
    },
    entries: () => [path(tenant)],
  })
  await settle(() => section() !== null, 'the logo section')
}
const section = () => document.querySelector<HTMLElement>('section[aria-labelledby^="logo-heading"]')
const button = (label: string) =>
  [...(section()?.querySelectorAll<HTMLElement>('button') ?? [])].find((b) => b.textContent?.includes(label))
const writes = () => m!.requests.filter((r) => r.url.endsWith('/logo') && r.method !== 'GET')
const file = (size = 100, type = 'image/png', name = 'logo.png') => new File([new Uint8Array(size)], name, { type })
async function choose(f: File) {
  const input = section()!.querySelector<HTMLInputElement>('input[type="file"]')!
  Object.defineProperty(input, 'files', { value: [f], configurable: true })
  await act(async () => void input.dispatchEvent(new Event('change', { bubbles: true })))
}
const error = () => section()?.querySelector('[role="alert"]')?.textContent ?? ''

describe("an organisation's logo", () => {
  it("is set from the tenant's page for the site: preview as a rounded square, upload, then it shows in the header", async () => {
    await open((id) => `/admin/tenants/${id}/settings?group=people`)
    expect(section()!.textContent).toContain(w.none)
    expect(button(w.remove)).toBeUndefined()
    await choose(file())
    const preview = section()!.querySelector('[data-slot="image-preview"] img')!
    expect(preview.className).toContain('rounded-xl')
    await click(button(w.useThis))
    await settle(() => writes().length === 1, 'the upload')
    expect([writes()[0].method, writes()[0].url]).toEqual(['PUT', `/api/admin/tenants/${tenant}/logo`])
    await settle(() => section()!.textContent!.includes(w.has), 'the section')
    await settle(
      () =>
        document.querySelector('[data-slot="page-header"] img[data-slot="org-logo"], img[data-slot="org-logo"]') !==
        null,
      'the logo shown',
    )
    expect(document.querySelector('img[data-slot="org-logo"]')!.getAttribute('src')).toMatch(
      /^\/api\/avatars\/tenants\/.+\?v=1$/,
    )
  })

  it('refuses a file over 1 MB and an SVG before sending, and shows the server refusal in plain words', async () => {
    await open((id) => `/admin/tenants/${id}/settings?group=people`)
    await choose(file((1 << 20) + 1))
    expect(error()).toBe(apiErrorText('image_too_large', { limit: '1 MB' }))
    await choose(file(10, 'image/svg+xml', 'x.svg'))
    expect(error()).toBe(apiErrorText('image_type', {}))
    expect(writes()).toHaveLength(0)
    m!.fx.fail('PUT', `/api/admin/tenants/${tenant}/logo`, 422, { code: 'image_invalid' })
    await choose(file())
    await click(button(w.useThis))
    await settle(() => error() !== '', 'the refusal')
    expect(error()).toBe(apiErrorText('image_invalid', {}))
  })

  it('is removed with Remove, which is there only while there is a logo', async () => {
    await open(
      (id) => `/admin/tenants/${id}/settings?group=people`,
      (d, id) => giveLogo(d, id),
    )
    await settle(() => button(w.remove) !== undefined, 'the remove button')
    await click(button(w.remove))
    await settle(() => writes().length === 1, 'the request')
    expect([writes()[0].method, writes()[0].url]).toEqual(['DELETE', `/api/admin/tenants/${tenant}/logo`])
    await settle(() => section()!.textContent!.includes(w.none), 'no logo')
    expect(button(w.remove)).toBeUndefined()
  })

  it("is in the console of a tenant's own administrator, and in the scope a site administrator manages it in", async () => {
    // A tenant administrator: the organisation is theirs, the request is not in another's scope.
    await open(
      () => '/admin/settings/people',
      (d) => asTenantAdmin(d),
    )
    await choose(file())
    await click(button(w.useThis))
    await settle(() => writes().length === 1, 'the upload')
    expect(writes()[0].url).toMatch(/^\/api\/admin\/tenants\/[^/]+\/logo$/)
    await m!.unmount()
    // A site administrator inside the tenant's scope: the scope header goes with the write.
    await open((id) => `/admin/t/${id}/settings/people`)
    await choose(file())
    await click(button(w.useThis))
    await settle(() => writes().length === 1, 'the scoped upload')
    expect(writes()[0].scope).toBe(`tenant:${tenant}`)
  })

  it("is taken at once by the session's organisations, and shown by the switcher's list", async () => {
    await open((id) => `/admin/tenants/${id}/settings?group=people`)
    // The person's list of organisations in the session takes a new logo at once, and none when it is removed.
    const tenants = () => m!.qc.getQueryData<SessionInfo>(keys.session)?.user?.tenants
    m!.qc.setQueryData<SessionInfo>(keys.session, (prev) => ({
      ...prev!,
      user: { ...prev!.user!, tenants: [{ id: 'a', slug: 'acme', name: 'Acme', role: 'admin', state: 'active' }] },
    }))
    act(() => applyLogo(m!.qc, 'a', { url: '/api/avatars/tenants/a?v=1' }))
    expect(tenants()![0].logo).toEqual({ url: '/api/avatars/tenants/a?v=1' })
    act(() => applyLogo(m!.qc, 'a', null))
    expect(tenants()![0].logo).toBeNull()
    const host = document.createElement('div')
    document.body.appendChild(host)
    const root = createRoot(host)
    const places = [
      { id: 'h', slug: '', name: 'Home', home: true },
      { id: 'a', slug: 'acme', name: 'Acme', home: false, logo: { url: '/api/avatars/tenants/a?v=1' } },
      { id: 'b', slug: 'beta', name: 'Beta', home: false },
    ]
    await act(async () => root.render(<PlaceList places={places} current="h" onPick={() => undefined} />))
    const imgs = [...host.querySelectorAll('img')]
    expect(imgs.map((i) => i.getAttribute('src'))).toEqual(['/api/avatars/tenants/a?v=1'])
    expect(imgs[0].getAttribute('alt')).toBe('')
    await act(async () => root.unmount())
    host.remove()
  })
})
