// @vitest-environment jsdom
import { act, useEffect } from 'react'
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { Route, Routes, useNavigate, type NavigateFunction } from 'react-router'
import { giveLogo } from '@/api/fixtures/data/avatars'
import { exitGhostSwitch } from '@/components/ui/exitGhost'
import { SidebarProvider } from '@/components/ui/sidebar'
import { tp } from '@/i18n/people'
import { tsec } from '@/i18n/security'
import { tt } from '@/i18n/tenants'
import { tdom } from '@/i18n/domains'
import { addPerson, addPlan, addProvider, addTenant, tenancyOn } from '@/testing/adminScene'
import { click, installDomShims, locationText, mount, settle, type, type FxMounted } from '@/testing/harness'
import { pressSave, saveBar, openRows } from '@/testing/settingsPage'
import { AdminGate } from './AdminGate'
import { TENANT_TABS } from './TenantPage'
import { PERSON_TABS } from './users/PersonPage'

// One organization's or person's page taking another's place without the list between (the browser's history menu,
// another organization picked on the settings): nothing typed, shown or asked for the first one stays for the second.

beforeAll(installDomShims)
beforeEach(() => localStorage.clear())

let m: FxMounted | undefined
afterEach(async () => {
  exitGhostSwitch.off = true
  await m?.unmount()
  m = undefined
  document.querySelectorAll('[data-exit-ghost]').forEach((g) => g.remove())
})

let nav: NavigateFunction
function Nav() {
  const navigate = useNavigate()
  useEffect(() => {
    nav = navigate
  })
  return null
}

let A = ''
let B = ''
let P = ''
let Q = ''
async function open(path: () => string) {
  m = await mount(
    <SidebarProvider>
      <Nav />
      <Routes>
        <Route path="/admin/*" element={<AdminGate />} />
      </Routes>
    </SidebarProvider>,
    {
      signIn: true,
      fixtures: {
        mode: 'accounts',
        empty: true,
        data: (d) => {
          tenancyOn(d)
          addPlan(d, 'gold', 'Gold')
          A = addTenant(d, 'acme', 'Acme', { plan: { slug: 'gold', name: 'Gold' } }).id
          B = addTenant(d, 'beta', 'Beta Labs').id
          giveLogo(d, A)
          giveLogo(d, B)
          addProvider(d, 'beta-sso', 'BetaSSO', {}, { owner: B })
          P = addPerson(d, 'pia').id
          Q = addPerson(d, 'quin').id
        },
      },
      entries: () => [path()],
    },
  )
}

const to = (path: string | number) => act(async () => void nav(path as string))
const wait = () => act(async () => void (await new Promise((r) => setTimeout(r, 300))))
const title = () => document.querySelector('h1')?.textContent
const dialog = () => document.querySelector<HTMLElement>('[role="dialog"]')
const byLabel = (label: string) => document.querySelector<HTMLElement>(`[aria-label="${label}"]`)
// What was sent to change something, after signing in.
const sent = () => m!.requests.filter((r) => r.method !== 'GET' && r.url !== '/api/login')
const writes = () => sent().map((r) => `${r.method} ${r.url}`)

// B's tab, the list, A's tab, then the history menu straight back to B's.
async function jump(tab: string, inA?: () => Promise<void>) {
  await open(() => `/admin/tenants/${B}/${tab}`)
  await settle(() => title() === 'Beta Labs', 'B')
  await wait()
  await to('/admin/tenants/tenants')
  await settle(() => title() !== 'Beta Labs', 'the list')
  await to(`/admin/tenants/${A}/${tab}`)
  await settle(() => title() === 'Acme', 'A')
  await wait()
  await inA?.()
  await to(-2)
  await settle(() => title() === 'Beta Labs' && locationText() === `/admin/tenants/${B}/${tab}`, 'B again')
}

// The organization's captcha secret, not the site's of the same name (nor its mail password, off until allowed).
async function openReplaceSecret() {
  const replace = () =>
    document.querySelector<HTMLElement>(
      `section[aria-labelledby="secrets-tenant-heading"] [aria-label="${tt.secrets.replaceFor(tt.secrets.names['captcha.secret'])}"]`,
    )
  await settle(() => replace() !== null, 'the secrets')
  await click(replace())
  await settle(() => dialog() !== null, 'the dialog')
}

describe("another organization's page in this one's place", () => {
  it('checks a sign-in provider of the organization shown', async () => {
    await jump('signin')
    await settle(() => byLabel(tsec.providers.refreshFor('BetaSSO')) !== null, "B's provider")
    const before = writes().length
    await click(byLabel(tsec.providers.refreshFor('BetaSSO')))
    await settle(() => writes().length > before, 'the request')
    expect(writes()[before]).toContain(`/api/admin/tenants/${B}/providers/`)
  })

  it('does not keep the domain typed for the other one', async () => {
    const add = () => document.querySelector<HTMLElement>('[data-slot="tenant-signin"] [data-add="domain"]')
    const input = () => document.querySelector<HTMLInputElement>('[data-slot="domain-claim"] input')
    const openAdd = async () => {
      await settle(() => add() !== null, 'the button')
      await click(add())
      await settle(() => input() !== null, 'the dialog')
    }
    await jump('signin', async () => {
      await openAdd()
      await type(input()!, 'acme.example')
      expect(input()!.value).toBe('acme.example')
    })
    await settle(() => input() === null, "no dialog of A's")
    await openAdd()
    expect(input()!.value).toBe('')
  })

  it('shows and saves its own name on the danger tab', async () => {
    await jump('danger')
    const save = [...document.querySelectorAll('button')].find((b) => b.textContent === tt.list.save)!
    const [name, slug] = [...save.closest('form')!.querySelectorAll('input')]
    expect([name.value, slug.value]).toEqual(['Beta Labs', 'beta'])
    await type(slug, 'beta-two')
    await click(save)
    await settle(() => writes().length > 0, 'the save')
    expect(sent()[0].url).toBe(`/api/admin/tenants/${B}`)
    expect(JSON.parse(sent()[0].body!).name).toBe('Beta Labs')
  })

  it('shows its own plan', async () => {
    await jump('plan')
    await settle(() => document.querySelector(`#plan-${B}`) !== null, 'the plan')
    expect(document.querySelector<HTMLSelectElement>(`#plan-${B}`)!.value).toBe('')
  })

  it('closes a dialog of the other one as dialogs close, and sends nothing', async () => {
    let asked = ''
    await jump('settings?group=secrets', async () => {
      await openReplaceSecret()
      asked = dialog()!.textContent!
      exitGhostSwitch.off = false
    })
    expect(dialog()).toBeNull()
    const leaving = document.querySelector('[data-slot="dialog-content"][data-exit-ghost]')
    expect(leaving?.textContent).toBe(asked)
    expect(leaving?.hasAttribute('data-closed')).toBe(true)
    expect(writes()).toEqual([])
  })

  it('is drawn anew on every tab, and only the tab changes within one organization', async () => {
    await open(() => `/admin/tenants/${A}/overview`)
    const go = async (id: string, name: string, tab: string) => {
      await to(`/admin/tenants/${id}/${tab}`)
      await settle(() => title() === name, name)
      return document.querySelector('h1')!
    }
    // Both are read once first, so that no loading shape stands between them.
    await go(A, 'Acme', 'overview')
    await go(B, 'Beta Labs', 'overview')
    for (const tab of TENANT_TABS) {
      const first = await go(B, 'Beta Labs', 'overview')
      expect(await go(B, 'Beta Labs', tab), tab).toBe(first)
      expect(await go(A, 'Acme', tab), tab).not.toBe(first)
    }
  })
})

describe('another organization picked on the settings', () => {
  const settings = async (group: string) => {
    await open(() => `/admin/tenants/${A}/settings?group=${group}`)
    return () => to(`/admin/tenants/${B}/settings?group=${group}`)
  }

  it('does not show why the logo of the other one was not removed', async () => {
    const pickB = await settings('general')
    const remove = () => [...document.querySelectorAll('button')].find((b) => b.textContent === tp.logo.remove)
    const alert = () =>
      document.querySelector('[data-slot="tenant-logo"]')?.closest('section')?.querySelector('[role="alert"]')
    await settle(() => remove() !== undefined, 'the button')
    const real = globalThis.fetch
    globalThis.fetch = async (input, init) =>
      init?.method === 'DELETE'
        ? new Response(JSON.stringify({ error: 'invalid', message: 'no' }), {
            status: 400,
            headers: (await real('/api/session')).headers,
          })
        : real(input, init)
    await click(remove())
    await settle(() => !!alert()?.textContent, 'the refusal')
    await pickB()
    await settle(() => document.querySelector(`#logo-heading-${B}`) !== null, 'B')
    await settle(() => remove() !== undefined, 'the logo of B')
    expect(alert()?.textContent ?? '').toBe('')
  })

  it("closes a secret's dialog opened for the other one, and sends nothing", async () => {
    const pickB = await settings('secrets')
    await openReplaceSecret()
    await pickB()
    await wait()
    expect(dialog()).toBeNull()
    expect(writes()).toEqual([])
  })
})

describe("another person's page in this one's place", () => {
  const page = (id: string, tab: string) => `/admin/user/${id}${tab === 'profile' ? '' : `/${tab}`}`

  it("closes a temporary password's dialog opened for the other one, and sends nothing", async () => {
    await open(() => page(Q, 'security'))
    await settle(() => title() === '名 quin', 'Q')
    await wait()
    await to('/admin/users/all')
    await settle(() => title() !== '名 quin', 'the list')
    await to(page(P, 'security'))
    await settle(() => title() === '名 pia', 'P')
    const set = () => [...document.querySelectorAll('button')].find((b) => b.textContent === tp.admin.setTemporary)
    await settle(() => set() !== undefined, 'the button')
    await click(set())
    await settle(() => dialog() !== null, 'the dialog')
    await type(dialog()!.querySelector<HTMLInputElement>('input[type="password"]')!, 'meant-for-pia')
    await to(-2)
    await settle(() => title() === '名 quin', 'Q again')
    await wait()
    expect(dialog()).toBeNull()
    expect(writes()).toEqual([])
  })

  it('is drawn anew on every tab, and only the tab changes for one person', async () => {
    await open(() => page(P, 'profile'))
    const go = async (id: string, name: string, tab: string) => {
      await to(page(id, tab))
      await settle(() => title() === name, name)
      return document.querySelector('h1')!
    }
    await go(P, '名 pia', 'profile')
    await go(Q, '名 quin', 'profile')
    for (const tab of PERSON_TABS) {
      const first = await go(Q, '名 quin', 'profile')
      expect(await go(Q, '名 quin', tab), tab).toBe(first)
      expect(await go(P, '名 pia', tab), tab).not.toBe(first)
    }
  })
})

// The page's own question before a feature in use is switched off (settings/draft), asked about a row of A's.
describe("the settings' question before a feature is switched off", () => {
  const KEY = 'registration.perHour'
  const realAnimations = Element.prototype.getAnimations
  afterEach(() => {
    Element.prototype.getAnimations = realAnimations
  })

  // Types a new value in A's row and saves. The server's refusal and preview are stood in for; the refusal waits for
  // `refusal`, and the confirmed request's answer for `held.confirmed`.
  async function save(refusal = Promise.resolve()) {
    await open(() => `/admin/tenants/${A}/settings?group=users`)
    const row = () => document.querySelector<HTMLElement>(`[data-setting-id="tenant:${A}:${KEY}"]`)
    const input = () => row()!.querySelector<HTMLInputElement>('input[type="number"]')!
    await settle(() => row() !== null, 'the row')
    await openRows()
    const puts: (string | null)[] = []
    const held = { confirmed: Promise.resolve(), refused: false }
    const real = globalThis.fetch
    globalThis.fetch = async (url, init) => {
      const answer = async (status: number, body: unknown) =>
        new Response(JSON.stringify(body), { status, headers: (await real('/api/session')).headers })
      if (init?.method === 'PUT' && String(url).includes(KEY)) {
        const confirm = (JSON.parse(init.body as string) as { confirm?: string }).confirm ?? null
        puts.push(confirm)
        if (confirm === null) {
          await refusal
          return answer(409, { error: 'confirm_required', message: 'in use' })
        }
        await held.confirmed
        return held.refused ? answer(500, { error: 'internal', message: 'no' }) : answer(200, {})
      }
      if (String(url).endsWith('/api/admin/confirm'))
        return answer(200, { confirm: 'token', plan: [{ tenant: A, name: 'Acme', slug: 'acme', domains: 1 }] })
      return real(url, init)
    }
    // No longer the value of the level above: its own.
    await click(row()!.querySelector('[role="switch"][aria-checked="true"]'))
    await type(input(), '7')
    await pressSave()
    return { puts, held }
  }
  const pickB = () => to(`/admin/tenants/${B}/settings?group=users`)
  const confirmButton = () =>
    [...(dialog()?.querySelectorAll('button') ?? [])].find((b) => b.textContent === tdom.capability.confirm)
  const answer = async () => {
    await settle(() => dialog()?.querySelector('input') != null, 'the preview')
    await type(dialog()!.querySelector('input')!, '1')
  }

  it('is closed by another organization picked, drawn as it was, and sends nothing', async () => {
    const { puts } = await save()
    await answer()
    const asked = dialog()!.textContent
    // The closing motion does not end.
    Element.prototype.getAnimations = () => [{ finished: new Promise(() => {}) } as unknown as Animation]
    // Another organization's page is drawn anew: what leaves is the dialog's picture, as any dialog leaves.
    exitGhostSwitch.off = false
    await pickB()
    const leaving = document.querySelector('[data-slot="dialog-content"][data-exit-ghost]')!
    expect(leaving.hasAttribute('data-closed')).toBe(true)
    expect(leaving.textContent).toBe(asked)
    // Still on the screen for a moment, it no longer answers a press.
    for (const b of leaving.querySelectorAll('button')) await click(b)
    await wait()
    expect(puts).toEqual([null])
  })

  it('is not asked when the refusal arrives after another organization is picked', async () => {
    let release!: () => void
    const { puts } = await save(new Promise((r) => (release = r)))
    await settle(() => puts.length === 1, 'the request')
    await pickB()
    await wait()
    await act(async () => release())
    await wait()
    expect(dialog()).toBeNull()
    expect(puts).toEqual([null])
  })

  it('lets a confirmed change still out complete as saved', async () => {
    let release!: () => void
    const { puts, held } = await save()
    held.confirmed = new Promise((r) => (release = r))
    await answer()
    await click(confirmButton())
    await pickB()
    await wait()
    expect(dialog()).toBeNull()
    await act(async () => release())
    await wait()
    expect(puts).toEqual([null, 'token'])
    expect(document.body.textContent).toContain(tt.settings.savedCount(1))
    expect(saveBar()).toBeNull()
  })

  it('ends the save when a confirmed change still out is refused', async () => {
    let release!: () => void
    const { puts, held } = await save()
    Object.assign(held, { confirmed: new Promise<void>((r) => (release = r)), refused: true })
    await answer()
    await click(confirmButton())
    await pickB()
    await act(async () => release())
    await wait()
    expect(puts).toEqual([null, 'token'])
    // Nothing waits for an answer any more: another change can be saved.
    const input = document.querySelector<HTMLElement>(`[data-setting-id="tenant:${B}:${KEY}"]`)!
    await openRows(input)
    await click(input.querySelector('[role="switch"][aria-checked="true"]'))
    await type(input.querySelector<HTMLInputElement>('input[type="number"]')!, '8')
    const before = puts.length
    await pressSave()
    await settle(() => puts.length > before, 'the next save')
  })
})
