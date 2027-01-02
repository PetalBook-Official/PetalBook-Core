import { ownLine, savePage } from '@/testing/settingsPage'
import { tt } from '@/i18n/tenants'
// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { Route, Routes } from 'react-router'
import type { FixtureData } from '@/api/fixtures/data/model'
import { SidebarProvider } from '@/components/ui/sidebar'
import { content } from '@/i18n'
import { apiErrorsEn } from '@/i18n/apiErrors/en-US'
import { apiErrorsZhCN } from '@/i18n/apiErrors/zh-CN'
import { tgd } from '@/i18n/guide'
import { tscim } from '@/i18n/scim'
import { tsg } from '@/i18n/setup'
import { click, installDomShims, mount, settle, type, type FxMounted } from '@/testing/harness'
import { addTenant, tenancyOn } from '@/testing/adminScene'
import { AdminGate } from './AdminGate'

// An organization's SCIM provisioning (5.10), in its console (Settings, Provisioning): the switch, the address to give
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
// Without a token or the switch on, the section starts with the guide; most tests use the plain section ("Advanced").
async function open(scene?: (d: FixtureData, tenantId: string) => void, guide = false) {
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
  await settle(
    () =>
      document.querySelector('[data-slot="scim"]') !== null ||
      document.querySelector('li[aria-current="step"]') !== null,
    'the panel',
  )
  if (guide) return
  const advanced = [...document.querySelectorAll('button')].find((b) => b.textContent?.trim() === tgd.advanced)
  if (advanced) await click(advanced)
  await settle(() => document.querySelector('[data-slot="scim"]') !== null, 'the plain panel')
}
const panel = () => document.querySelector<HTMLElement>('[data-slot="scim"]')!
const card = (id: string) => document.querySelector<HTMLElement>(`[data-slot="scim-token"][data-token="${id}"]`)
const buttonIn = (root: ParentNode | null, label: string) =>
  ([...(root?.querySelectorAll('button') ?? [])].find(
    (b) => b.textContent?.trim() === label || b.getAttribute('aria-label') === label,
  ) ?? null) as HTMLButtonElement | null
const form = () => document.querySelector<HTMLElement>('[data-slot="scim-make"]')!
const opener = () => document.querySelector<HTMLButtonElement>('[data-add="scim"]')!
const dialog = () => form().closest<HTMLElement>('[role="dialog"]')!
const ask = async () => {
  if (form()) return
  await click(opener())
  await settle(() => form() !== null, 'the dialog')
}
const make = async (name: string) => {
  await ask()
  await type(form().querySelector('input')!, name)
  await click(buttonIn(dialog(), tscim.make.submit))
}
const refusal = (code: string) =>
  ((content === 'en-US' ? apiErrorsEn : apiErrorsZhCN) as Record<string, unknown>)[code] as string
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

describe("an organization's SCIM provisioning", () => {
  it('guides the provider setup: switch it on, make a token, give the provider the address and the token, then see that it called', async () => {
    await open(undefined, true)
    const step = () => document.querySelector('li[aria-current="step"]')!
    expect(step().textContent).toContain(tsg.scim.enable.title)
    // Nothing goes on while it is off.
    expect(buttonIn(document.body, tgd.next)!.disabled).toBe(true)
    await ownLine('features.scim')
    await click(step().querySelector(`[role="switch"][aria-label="${tt.settings.names['features.scim']}"]`))
    await savePage()
    await settle(() => buttonIn(document.body, tgd.next)!.disabled === false, 'the switch is on')
    await click(buttonIn(document.body, tgd.next))
    expect(step().textContent).toContain(tsg.scim.token.title)
    expect(buttonIn(document.body, tgd.next)!.disabled).toBe(true)
    await make('Entra ID')
    await settle(() => step().querySelector('[data-slot="scim-fresh"]') !== null, 'the secret')
    const secret = step().querySelector('[data-slot="scim-fresh"] [data-slot="record-text"]')!.textContent!
    await settle(() => buttonIn(document.body, tgd.next)!.disabled === false, 'the token exists')
    await click(buttonIn(document.body, tgd.next))
    // What to paste into the provider: the address, and the token just made.
    expect(step().textContent).toContain(tsg.scim.paste.title)
    expect(step().textContent).toContain('https://notes.example.test/scim/v2/')
    expect(step().querySelector(`[aria-label="${tgd.copyOf(tsg.scim.paste.token)}"]`)).not.toBeNull()
    expect(step().textContent).toContain(secret)
    await click(buttonIn(document.body, tgd.next))
    // The test: the provider has not called yet; once it has, the guide says it works.
    expect(step().textContent).toContain(tsg.scim.test.title)
    await click(buttonIn(document.body, tgd.test))
    await settle(() => step().textContent!.includes(tsg.scim.test.notYet), 'the answer')
    m!.fx.data.admin.scimTokens[tenant][0].lastUsed = '2026-11-21T08:00:00Z'
    await click(buttonIn(document.body, tgd.test))
    await settle(() => step().textContent!.includes(tgd.testOk), 'the provider has called')
  })

  it('has the way back to the guide inside the section, not above it', async () => {
    await open()
    const section = document.getElementById(`scim-${tenant}`)!.closest('section')!
    expect(buttonIn(section, tgd.useGuide)).not.toBeNull()
  })

  it('shows the switch, the address to copy, when the provider last called and the tokens it has', async () => {
    await open((d, id) => {
      d.admin.scimTokens[id] = [token('T1', 'Entra ID', { lastUsed: '2026-11-21T08:00:00Z' }), token('T2', 'Okta')]
    })
    expect(document.body.textContent).toContain(tscim.tab)
    const line = panel().querySelector('[data-slot="setting-row"][data-key="features.scim"]')!
    expect(line.textContent).toContain(tt.settings.off)
    const endpoint = panel().querySelector('[data-slot="scim-endpoint"] [data-slot="record-text"]')!
    expect(endpoint.textContent).toBe('https://notes.example.test/scim/v2/')
    expect(panel().querySelector('[data-slot="scim-endpoint"] button[aria-label]')).not.toBeNull()
    expect(panel().querySelector('[data-slot="scim-sync"]')!.getAttribute('data-synced')).toBe('yes')
    expect(card('T1')!.querySelector('[data-slot="scim-used"]')!.getAttribute('data-used')).toBe('yes')
    expect(card('T2')!.querySelector('[data-slot="scim-used"]')!.textContent).toBe(tscim.tokens.unused)
    expect(card('T1')!.querySelector('[data-slot="scim-prefix"]')!.textContent).toContain('pbs_AbCdEfGh')
    // The console reads in the organization's scope, and no secret is anywhere on the page.
    expect(m!.requests.find((r) => r.url === '/api/admin/tenant/scim')!.scope).toBe(`tenant:${tenant}`)
    expect(document.body.textContent).not.toMatch(/pbs_[A-Za-z0-9]{43}/)
  })

  it('says that the provider has not called yet, and that there is no token', async () => {
    await open()
    expect(panel().querySelector('[data-slot="scim-sync"]')!.getAttribute('data-synced')).toBe('no')
    expect(panel().querySelector('[data-slot="scim-sync"]')!.textContent).toBe(tscim.sync.never)
    expect(panel().querySelector('[data-slot="scim-empty"]')!.textContent).toBe(tscim.tokens.empty)
  })

  it('turns the feature on for the organization, with its own setting', async () => {
    await open()
    const row = await ownLine('features.scim')
    const sw = () =>
      row.querySelector<HTMLElement>(`[role="switch"][aria-label="${tt.settings.names['features.scim']}"]`)!
    await click(sw())
    await savePage()
    const put = m!.requests.find((r) => r.method === 'PUT' && r.url.endsWith('/settings/features.scim'))!
    expect(put.url).toBe(`/api/admin/tenants/${tenant}/settings/features.scim`)
    expect(JSON.parse(String(put.body))).toEqual({ value: true })
    // The provisioning's own route is read again: it says the switch too.
    await settle(() => m!.requests.filter((r) => r.url === '/api/admin/tenant/scim').length > 1, 'read again')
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
    // The dialog is gone, the secret is on the page: a click beside it takes nothing away.
    expect(form()).toBeNull()
    await settle(() => document.activeElement === opener(), 'focus back on the button')
    await click(document.body)
    expect(document.querySelector('[data-slot="scim-fresh"]')).not.toBeNull()
    await ask()
    expect(form().querySelector('input')!.value).toBe('')
    await click(buttonIn(dialog(), tscim.tokens.cancel))
    await settle(() => form() === null, 'the dialog closes')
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
    expect(opener().getAttribute('aria-disabled')).toBe('true')
    await click(opener())
    expect(form()).toBeNull()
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
    expect(form().querySelector('input')!.value).toBe('Sixth')
  })

  it('does not offer to make a token for a name that is empty', async () => {
    await open()
    expect(panel().querySelector('input[type="text"], input:not([type])')).toBeNull()
    await ask()
    await settle(() => document.activeElement === form().querySelector('input'), 'focus in the field')
    expect(buttonIn(dialog(), tscim.make.submit)!.disabled).toBe(true)
  })
})
