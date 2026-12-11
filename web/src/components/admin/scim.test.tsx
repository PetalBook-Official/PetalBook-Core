// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { Route, Routes } from 'react-router'
import type { FixtureData } from '@/api/fixtures/data/model'
import { SidebarProvider } from '@/components/ui/sidebar'
import { lang } from '@/i18n'
import { apiErrorsEn } from '@/i18n/apiErrors/en'
import { apiErrorsZhCN } from '@/i18n/apiErrors/zh-CN'
import { tscim } from '@/i18n/scim'
import { click, installDomShims, mount, settle, type, type FxMounted } from '@/testing/harness'
import { addTenant, tenancyOn } from '@/testing/adminScene'
import { AdminGate } from './AdminGate'

// An organisation's SCIM provisioning (5.10), in its console (Settings, Provisioning): the switch, the address to give
// the identity provider, when it last called, and the tokens: made (the secret shown once, with a copy button) and
// revoked after a question.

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

const at = '2026-11-20T08:00:00Z'
let tenant = ''
async function open(scene?: (d: FixtureData, tenantId: string) => void) {
  await m?.unmount()
  m = await mount(routes, {
    signIn: true,
    fixtures: {
      mode: 'accounts',
      empty: true,
      data: (d) => {
        tenancyOn(d)
        d.admin.serverHost = 'notes.example.test'
        tenant = addTenant(d, 'acme', 'Acme').id
        scene?.(d, tenant)
      },
    },
    entries: () => [`/admin/t/${tenant}/settings/scim`],
  })
  await settle(() => document.querySelector('[data-slot="scim"]') !== null, 'the panel')
}
const panel = () => document.querySelector<HTMLElement>('[data-slot="scim"]')!
const card = (id: string) => document.querySelector<HTMLElement>(`[data-slot="scim-token"][data-token="${id}"]`)
const buttonIn = (root: ParentNode | null, label: string) =>
  ([...(root?.querySelectorAll('button') ?? [])].find(
    (b) => b.textContent?.trim() === label || b.getAttribute('aria-label') === label,
  ) ?? null) as HTMLButtonElement | null
const form = () => document.querySelector<HTMLElement>('[data-slot="scim-make"]')!
const make = async (name: string) => {
  await type(form().querySelector('input')!, name)
  await click(buttonIn(form(), tscim.make.submit))
}
const refusal = (code: string) =>
  ((lang === 'en' ? apiErrorsEn : apiErrorsZhCN) as Record<string, unknown>)[code] as string
const alertText = (root: ParentNode | null) => root?.querySelector('[role="alert"]')?.textContent ?? ''
const token = (id: string, name: string, extra: Record<string, unknown> = {}) => ({
  id,
  name,
  prefix: 'pbs_AbCdEfGh',
  createdBy: 'kazuha',
  created: at,
  lastUsed: null,
  ...extra,
})

describe("an organisation's SCIM provisioning", () => {
  it('shows the switch, the address to copy, when the provider last called and the tokens it has', async () => {
    await open((d, id) => {
      d.admin.scimTokens[id] = [token('T1', 'Entra ID', { lastUsed: '2026-11-21T08:00:00Z' }), token('T2', 'Okta')]
    })
    expect(document.body.textContent).toContain(tscim.tab)
    const sw = panel().querySelector<HTMLElement>('[role="switch"]')!
    expect(sw.getAttribute('aria-checked')).toBe('false')
    const endpoint = panel().querySelector('[data-slot="scim-endpoint"] [data-slot="record-text"]')!
    expect(endpoint.textContent).toBe('https://notes.example.test/scim/v2/')
    expect(panel().querySelector('[data-slot="scim-endpoint"] button[aria-label]')).not.toBeNull()
    expect(panel().querySelector('[data-slot="scim-sync"]')!.getAttribute('data-synced')).toBe('yes')
    expect(card('T1')!.querySelector('[data-slot="scim-used"]')!.getAttribute('data-used')).toBe('yes')
    expect(card('T2')!.querySelector('[data-slot="scim-used"]')!.textContent).toBe(tscim.tokens.unused)
    expect(card('T1')!.querySelector('[data-slot="scim-prefix"]')!.textContent).toContain('pbs_AbCdEfGh')
    // The console reads in the organisation's scope, and no secret is anywhere on the page.
    expect(m!.requests.find((r) => r.url === '/api/admin/tenant/scim')!.scope).toBe(`tenant:${tenant}`)
    expect(document.body.textContent).not.toMatch(/pbs_[A-Za-z0-9]{43}/)
  })

  it('says that the provider has not called yet, and that there is no token', async () => {
    await open()
    expect(panel().querySelector('[data-slot="scim-sync"]')!.getAttribute('data-synced')).toBe('no')
    expect(panel().querySelector('[data-slot="scim-sync"]')!.textContent).toBe(tscim.sync.never)
    expect(panel().querySelector('[data-slot="scim-empty"]')!.textContent).toBe(tscim.tokens.empty)
  })

  it('turns the feature on for the organisation, with its own setting', async () => {
    await open()
    await click(panel().querySelector('[role="switch"]'))
    await settle(() => panel().querySelector('[role="switch"]')!.getAttribute('aria-checked') === 'true', 'on')
    const put = m!.requests.find((r) => r.method === 'PUT' && r.url.endsWith('/settings/features.scim'))!
    expect(put.url).toBe(`/api/admin/tenants/${tenant}/settings/features.scim`)
    expect(JSON.parse(String(put.body))).toEqual({ value: true })
  })

  it('makes a token, shows its secret once with a copy button, and never again', async () => {
    await open()
    await make('Entra ID')
    await settle(() => document.querySelector('[data-slot="scim-fresh"]') !== null, 'the secret')
    const fresh = document.querySelector<HTMLElement>('[data-slot="scim-fresh"]')!
    const secret = fresh.querySelector('[data-slot="record-text"]')!.textContent!
    expect(secret).toMatch(/^pbs_[A-Za-z0-9]{43}$/)
    expect(fresh.querySelector('button[aria-label]')).not.toBeNull()
    expect(fresh.textContent).toContain(tscim.fresh.help)
    // The list has the token, by its prefix.
    const t = document.querySelector<HTMLElement>('[data-slot="scim-token"]')!
    expect(t.textContent).toContain('Entra ID')
    expect(t.querySelector('[data-slot="scim-prefix"]')!.textContent).toBe(`${secret.slice(0, 12)}…`)
    expect(t.textContent).not.toContain(secret)
    expect((form().querySelector('input') as HTMLInputElement).value).toBe('')
    // Done hides it; reading the page again does not bring it back.
    await click(buttonIn(fresh, tscim.fresh.done))
    expect(document.querySelector('[data-slot="scim-fresh"]')).toBeNull()
    await m!.unmount()
    await open()
    expect(document.body.textContent).not.toContain(secret)
  })

  it('revokes a token after a question, and not when the question is declined', async () => {
    await open((d, id) => {
      d.admin.scimTokens[id] = [token('T1', 'Entra ID'), token('T2', 'Okta')]
    })
    const dlg = () => document.querySelector<HTMLElement>('[role="alertdialog"]')
    await click(buttonIn(card('T1'), tscim.tokens.revokeLabel('Entra ID')))
    await settle(() => dlg() !== null, 'the question')
    expect(dlg()!.textContent).toContain(tscim.tokens.revokeBody)
    await click(buttonIn(dlg(), tscim.tokens.cancel))
    await settle(() => dlg() === null, 'the question closes')
    expect(m!.requests.filter((r) => r.method === 'DELETE')).toEqual([])
    await click(buttonIn(card('T1'), tscim.tokens.revokeLabel('Entra ID')))
    await settle(() => dlg() !== null, 'the question again')
    await click(buttonIn(dlg(), tscim.tokens.revoke))
    await settle(() => card('T1') === null, 'revoked')
    expect(m!.requests.filter((r) => r.method === 'DELETE').map((r) => r.url)).toEqual([
      '/api/admin/tenant/scim/tokens/T1',
    ])
    expect(card('T2')).not.toBeNull()
  })

  it('stops at five tokens, and says what the server says when it refuses the sixth', async () => {
    await open((d, id) => {
      d.admin.scimTokens[id] = ['a', 'b', 'c', 'd'].map((n) => token(`T${n}`, `Token ${n}`))
    })
    await make('Fifth')
    await settle(() => document.querySelectorAll('[data-slot="scim-token"]').length === 5, 'five')
    // Full: no more asked for.
    expect(form().querySelector('input')!.disabled).toBe(true)
    expect(document.querySelector('[data-slot="scim-full"]')!.textContent).toBe(tscim.tokens.full(5))
    // A server that counts another (a token made elsewhere meanwhile) answers scim_token_limit.
    await m!.unmount()
    await open((d, id) => {
      d.admin.scimTokens[id] = ['a', 'b', 'c', 'd'].map((n) => token(`T${n}`, `Token ${n}`))
    })
    m!.fx.data.admin.scimTokens[tenant]!.push(token('Te', 'Elsewhere'))
    await make('Sixth')
    await settle(() => alertText(form()) !== '', 'the refusal')
    expect(alertText(form())).toBe(refusal('scim_token_limit'))
  })

  it('does not offer to make a token for a name that is empty', async () => {
    await open()
    expect(buttonIn(form(), tscim.make.submit)!.disabled).toBe(true)
  })
})
