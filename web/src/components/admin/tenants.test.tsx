// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { Route, Routes } from 'react-router'
import type { FixtureData } from '@/api/fixtures/data/model'
import { SidebarProvider } from '@/components/ui/sidebar'
import { keys } from '@/api/hooks'
import { tc } from '@/i18n/console'
import { t } from '@/i18n'
import { tt } from '@/i18n/tenants'
import { tenantsEn } from '@/i18n/tenants/en-US'
import { tenantsZhCN } from '@/i18n/tenants/zh-CN'
import {
  asPhone,
  chooseChip,
  click,
  installDomShims,
  menuOf,
  mount,
  settle,
  type,
  type FxMounted,
  openTenantPage,
} from '@/testing/harness'
import { openGroup, openHelp, pickRule, pressSave, saveBar, savePage, openRows } from '@/testing/settingsPage'
import { addPerson, addTenant, asTenantAdmin, ownRule, setting, setSite, tenancyOn } from '@/testing/adminScene'
import { AdminGate } from './AdminGate'

// The administration's Tenants and Settings pages, the administrator kind on a user, and the pages
// a tenant administrator does not get, against the fixture server. What a lock or a maximum does to a value is the
// server's to work out: a scene puts the rules as the server would list them.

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
const text = () => document.body.textContent ?? ''
const button = (label: string, root: ParentNode = document) =>
  [...root.querySelectorAll('button')].find(
    (b) => b.textContent?.trim() === label || b.getAttribute('aria-label') === label,
  ) ?? null
const dlg = () => document.querySelector<HTMLElement>('[role="dialog"]')!
const navLabels = () =>
  [...document.querySelectorAll(`nav[aria-label="${tc.nav}"] a`)].map((a) => a.textContent?.trim())
const rowOf = (key: string) => document.querySelector<HTMLElement>(`[data-slot="setting-row"][data-key="${key}"]`)!
const switchOf = (label: string) => document.querySelector<HTMLElement>(`[role="switch"][aria-label="${label}"]`)!

async function open(
  section: string,
  scene?: (d: FixtureData) => unknown,
  setup?: (fx: FxMounted['fx']) => void,
  delay?: (method: string, url: string) => number | Promise<unknown>,
) {
  let where: unknown
  m = await mount(routes, {
    signIn: true,
    delay,
    fixtures: { mode: 'accounts', data: (d) => void (where = scene?.(d)) },
    // A scene may send the page to one person's own address.
    entries: (fx) => {
      setup?.(fx)
      return [typeof where === 'string' ? where : `/admin/${section}`]
    },
  })
}

describe('the Tenants page', () => {
  it("lists the default tenant with the switch off, the create action disabled and saying why; switching it on lets a tenant be made, with the first administrator's invite", async () => {
    await open('tenants')
    await settle(() => switchOf(tt.tenancy.switchLabel) !== null, 'the switch')
    expect(switchOf(tt.tenancy.switchLabel).getAttribute('aria-checked')).toBe('false')
    expect(text()).toContain(tt.tenancy.count(1))
    // The list is there with the default tenant in it, and the action to make a tenant is disabled with its reason.
    await settle(() => document.querySelectorAll('[data-slot="tenant-list"] [data-tenant]').length === 1, 'the list')
    expect(document.querySelector('[data-slot="tenant-list"] [data-tenant]')!.textContent).toContain(tt.list.default)
    const create = button(tt.list.create)!
    expect(create.disabled).toBe(true)
    const why = document.getElementById(create.getAttribute('aria-describedby')!)!
    expect(why.textContent).toBe(tt.list.off)
    // A heading with one line under it; the long explanation is behind its "?".
    expect(text()).toContain(tt.tenancy.short)
    expect(text()).not.toContain(tt.tenancy.help)
    await openHelp(document.querySelector('section[aria-labelledby="tenancy-heading"]')!, tt.tenancy.isolation)
    // The switch is a change of the page: nothing is written until the bar's Save.
    await click(switchOf(tt.tenancy.switchLabel))
    expect(saveBar()!.textContent).toContain(tt.settings.unsaved(1))
    expect(m!.requests.some((r) => r.method === 'PUT')).toBe(false)
    await pressSave()
    await settle(
      () => switchOf(tt.tenancy.switchLabel).getAttribute('aria-checked') === 'true' && button(tt.list.create) !== null,
      'the switch is on',
    )
    await click(button(tt.list.create))
    await settle(() => dlg()?.textContent?.includes(tt.list.createTitle) === true, 'the form')
    const inputs = dlg().querySelectorAll<HTMLInputElement>('input')
    await type(inputs[0], 'Acme')
    await type(inputs[1], 'acme')
    await type(inputs[2], 'wu')
    await click(button(tt.list.create, dlg()))
    await settle(() => document.querySelector('[data-slot="tenant-invite"]') !== null, 'the invite')
    expect(document.querySelector('[data-slot="tenant-invite"]')!.textContent).toContain(tt.list.created('Acme'))
    expect(m!.requests.find((r) => r.method === 'POST' && r.url === '/api/admin/tenants')!.body).toBe(
      JSON.stringify({ name: 'Acme', slug: 'acme', admin: { name: 'wu' } }),
    )
    await settle(() => document.querySelectorAll('[data-slot="tenant-list"] [data-tenant]').length === 2, 'the list')
    // The default tenant is first and cannot be disabled or deleted.
    const items = [...document.querySelectorAll('[data-slot="tenant-list"] [data-tenant]')]
    expect(items[0].textContent).toContain(tt.list.default)
    await openTenantPage(`${tt.list.open}: Default`, tt.detail.tabs.danger)
    await settle(() => document.querySelector('[data-slot="admin-main"] form') !== null, "the default tenant's details")
    expect(button(tt.list.disable)).toBeNull()
    expect(button(tt.list.delete)).toBeNull()
  })

  it('renames, disables and deletes a tenant, and says a slug is taken', async () => {
    // The server refuses a slug that another tenant has.
    await open(
      'tenants',
      (d) => {
        tenancyOn(d)
        addTenant(d, 'acme', 'Acme')
        addTenant(d, 'zed', 'Zed')
      },
      (fx) => fx.fail('PATCH', '/api/admin/tenants/:id', 409, { code: 'exists' }, { times: 1 }),
    )
    await settle(() => document.querySelectorAll('[data-slot="tenant-list"] [data-tenant]').length === 3, 'the tenants')
    await openTenantPage(`${tt.list.open}: Acme`, tt.detail.tabs.danger)
    await settle(() => button(tt.list.disable) !== null, 'the details')
    const li = document.querySelector<HTMLElement>('[data-slot="admin-main"]')!
    // A slug that is taken.
    const slug = li.querySelectorAll<HTMLInputElement>('form input')[1]
    await type(slug, 'zed')
    await click(button(tt.list.save, li))
    await settle(() => li.textContent!.includes(tt.list.errors.exists), 'the slug is taken')
    await type(slug, 'acme-inc')
    await click(button(tt.list.save, li))
    await settle(() => li.textContent!.includes(tt.list.saved), 'saved')
    await click(button(tt.list.disable, li))
    await settle(() => li.textContent!.includes(tt.list.disabled) && button(tt.list.enable, li) !== null, 'disabled')
    await click(button(tt.list.delete, li))
    await settle(() => dlg()?.textContent?.includes(tt.list.deleteTitle('Acme')) === true, 'asked')
    await click(button(tt.list.delete, dlg()))
    await settle(() => document.querySelectorAll('[data-slot="tenant-list"] [data-tenant]').length === 2, 'gone')
  })

  it('says what still keeps an organization from being deleted, naming only what there is (the recycle bin too)', async () => {
    // docs/api.md: 409 tenant_not_empty carries the counts, and `recycle` for the items the bin holds for it.
    const refuse = (counts: Record<string, number>) =>
      open(
        'tenants',
        (d) => {
          tenancyOn(d)
          addTenant(d, 'acme', 'Acme')
        },
        (fx) => fx.fail('DELETE', '/api/admin/tenants/:id', 409, { code: 'tenant_not_empty', ...counts }, { times: 1 }),
      )
    const tryDelete = async (expected: string) => {
      await settle(() => document.querySelectorAll('[data-slot="tenant-list"] [data-tenant]').length === 2, 'the list')
      await openTenantPage(`${tt.list.open}: Acme`, tt.detail.tabs.danger)
      await settle(() => button(tt.list.delete) !== null, 'the details')
      await click(button(tt.list.delete))
      await settle(() => dlg()?.textContent?.includes(tt.list.deleteTitle('Acme')) === true, 'asked')
      await click(button(tt.list.delete, dlg()))
      await settle(
        () => document.querySelector('[data-slot="admin-main"]')!.textContent!.includes(expected),
        `refused: ${expected}`,
      )
    }

    // Only the recycle bin holds it: the message says so and counts nothing that is not there.
    await refuse({ users: 0, spaces: 0, groups: 0, invites: 0, recycle: 2 })
    await tryDelete(tt.list.notEmpty({ recycle: 2 }))
    expect(tt.list.notEmpty({ recycle: 2 })).toContain('回收站')
    expect(tt.list.notEmpty({ recycle: 2 })).not.toMatch(/(^|\D)0 /)
    await m!.unmount()

    // Several parts: each one there, none at zero.
    await refuse({ users: 3, spaces: 0, groups: 1, invites: 0, recycle: 0 })
    await tryDelete(tt.list.notEmpty({ users: 3, groups: 1 }))
    expect(tt.list.notEmpty({ users: 3, groups: 1 })).not.toMatch(/(^|\D)0 /)
    await m!.unmount()

    // A refusal with nothing counted (an older answer, or a count the console does not know) still says why, in general.
    await refuse({})
    await tryDelete(tt.list.notEmpty({}))
    expect(tt.list.notEmpty({})).not.toMatch(/\d/)

    // Both languages: only the non-zero parts, the recycle bin by name, a general sentence when nothing is counted.
    for (const msg of [tenantsZhCN.list.notEmpty, tenantsEn.list.notEmpty]) {
      expect(msg({ users: 0, spaces: 0, groups: 0, invites: 0, recycle: 2 })).not.toMatch(/(^|\D)0 /)
      expect(msg({ users: 1, spaces: 2, groups: 0, invites: 0, recycle: 0 })).not.toMatch(/(^|\D)0 /)
      expect(msg({})).toBe(msg({ users: 0, spaces: 0, groups: 0, invites: 0, recycle: 0 }))
    }
    expect(tenantsEn.list.notEmpty({ recycle: 1 })).toMatch(/1 item in the recycle bin/)
    expect(tenantsEn.list.notEmpty({ users: 1, spaces: 2, recycle: 3 })).toBe(
      'The organization still has 1 user, 2 spaces, and 3 items in the recycle bin, so it cannot be deleted.',
    )
    expect(tenantsZhCN.list.notEmpty({ users: 1, spaces: 2, recycle: 3 })).toBe(
      '该组织仍有 1 个用户、2 个空间和回收站中的 3 项内容，因此无法删除。',
    )
  })

  it('with the switch off, says nothing until the list is known, then why no organization can be made, with only the default one or with others that stay', async () => {
    // The list is held until the test lets it go: no clock decides whether the line is looked for before or after it.
    let release!: () => void
    const gate = new Promise<void>((r) => (release = r))
    const list = (method: string, url: string) =>
      method === 'GET' && url.startsWith('/api/admin/tenants?') && url.includes('limit=200')
    await open('tenants', undefined, undefined, (method, url) => (list(method, url) ? gate : 0))
    await settle(() => switchOf(tt.tenancy.switchLabel) !== null, 'the switch')
    await settle(() => m!.requests.some((r) => list(r.method, r.url)), 'the list asked for')
    // While the list is on its way nothing is said and there is no action yet: no line that flashes before it is known.
    expect(text()).not.toContain(tt.list.off)
    expect(button(tt.list.create)).toBeNull()
    release()
    // With only the default organization the line is the disabled action's reason.
    await settle(() => document.querySelectorAll('[data-slot="tenant-list"] [data-tenant]').length === 1, 'the list')
    expect(switchOf(tt.tenancy.switchLabel).getAttribute('aria-checked')).toBe('false')
    expect(document.querySelector('[data-slot="tenant-create-off"]')!.textContent).toBe(tt.list.off)
    expect(button(tt.list.create)!.disabled).toBe(true)
    await m!.unmount()
    // Organizations made while it was on stay when it is off: the list is there, and the line over it does not say they are gone.
    await open('tenants', (d) => void addTenant(d, 'acme', 'Acme'))
    await settle(() => document.querySelectorAll('[data-slot="tenant-list"] [data-tenant]').length === 2, 'the list')
    expect(switchOf(tt.tenancy.switchLabel).getAttribute('aria-checked')).toBe('false')
    expect(document.querySelector('[data-slot="tenant-create-off"]')!.textContent).toBe(tt.list.off)
    // In both languages it speaks formally of new organizations being stopped and the existing ones unaffected.
    expect(tenantsEn.list.off).toMatch(/no new organizations.*not affected/i)
    expect(tenantsEn.list.off).not.toMatch(/tenant|only the default/i)
    expect(tenantsZhCN.list.off).toContain('不能再新建组织')
    expect(tenantsZhCN.list.off).toContain('不受影响')
    expect(tenantsZhCN.list.off).not.toContain('租户')
  })

  it('tells the organizations people made themselves from the others, and the filter shows only those', async () => {
    await open('tenants', (d) => {
      tenancyOn(d)
      addTenant(d, 'acme', 'Acme')
      addTenant(d, 'bee-co', 'Bee Co', { origin: 'self' })
    })
    await settle(() => document.querySelectorAll('[data-slot="tenant-list"] [data-tenant]').length === 3, 'the tenants')
    expect(document.querySelectorAll('[data-slot="tenant-list"] [data-tenant]')[2].textContent).toContain(
      tt.list.originSelf,
    )
    expect(document.querySelectorAll('[data-slot="tenant-list"] [data-tenant]')[1].textContent).not.toContain(
      tt.list.originSelf,
    )
    await chooseChip('origin', tt.list.filterSelf(1))
    await settle(
      () => document.querySelectorAll('[data-slot="tenant-list"] [data-tenant]').length === 1,
      'only the made ones',
    )
    expect(text()).toContain('Bee Co')
    // The server did the filtering: its own list is cached under the origin.
    expect(m!.qc.getQueryData([...keys.tenants, 'self'])).toHaveLength(1)
  })

  it('has one icon in a row (open the tenant), and entering its console as administrator under the menu', async () => {
    await open('tenants', (d) => {
      tenancyOn(d)
      addTenant(d, 'acme', 'Acme')
    })
    await settle(() => document.querySelectorAll('[data-slot="tenant-list"] [data-tenant]').length === 2, 'the tenants')
    const row = document.querySelector<HTMLElement>('[data-slot="tenant-list"] [data-tenant]:last-child')!
    expect([...row.querySelectorAll('a, button')].map((e) => e.getAttribute('aria-label') ?? e.textContent)).toEqual([
      'Acme',
      `${tt.list.open}: Acme`,
      tc.lists.tenants.pickLabel('Acme'),
    ])
    expect(await menuOf(row)).toEqual([tt.scope.manageAs])
    expect(row.querySelector('button[class*="bg-primary"]')).toBeNull()
  })

  it('shows a disabled tenant with a warning dot and the others as active', async () => {
    await open('tenants', (d) => {
      tenancyOn(d)
      addTenant(d, 'acme', 'Acme', { disabled: true })
    })
    await settle(() => document.querySelectorAll('[data-slot="tenant-list"] [data-tenant]').length === 2, 'the tenants')
    const tone = (i: number) =>
      document
        .querySelectorAll('[data-slot="tenant-list"] [data-tenant]')
        [i].querySelector('[data-slot="status-dot"]')!
        .getAttribute('data-tone')
    expect(tone(0)).toBe('success')
    expect(tone(1)).toBe('warning')
  })

  it('is stacked cards on a phone, each a link to the tenant', async () => {
    const back = asPhone()
    try {
      await open('tenants', (d) => {
        tenancyOn(d)
        addTenant(d, 'acme', 'Acme')
      })
      await settle(() => document.querySelectorAll('[data-slot="data-cards"] li[data-row]').length === 2, 'the cards')
      expect(document.querySelector('table')).toBeNull()
      expect(document.querySelector('[data-slot="columns-hidden"]')).toBeNull()
      const card = [...document.querySelectorAll<HTMLElement>('[data-slot="data-cards"] li[data-row]')].find((c) =>
        c.textContent!.includes('Acme'),
      )!
      expect(card.querySelector('a')!.getAttribute('href')).toMatch(/^\/admin\/tenants\//)
      expect(card.querySelector('[data-slot="status-dot"]')).not.toBeNull()
      expect(await menuOf(card)).toEqual([tt.scope.manageAs])
    } finally {
      back()
    }
  })

  it('nothing on it can be wider than a phone', async () => {
    await open('tenants', (d) => tenancyOn(d))
    await settle(() => button(tt.list.create) !== null, 'the page')
    const has = (el: Element | null, ...c: string[]) => c.every((x) => el?.classList.contains(x))
    // The page column may shrink, rows wrap, and the long help texts break.
    expect(has(document.querySelector('[data-slot="tenant-list"]'), 'min-w-0')).toBe(true)
    for (const id of ['tenancy-heading', 'tenants-heading'])
      expect(document.querySelector(`section[aria-labelledby="${id}"]`)!.classList.contains('grid-cols-1')).toBe(true)
    // The rows of the settings wrap as well (see the Settings page).
  })
})

describe('the Settings page', () => {
  // The page with an organization picked under the site's layer: the default organization (the administrator's own)
  // has no layer of its own.
  const openOurs = (section: string, scene?: (d: FixtureData) => unknown) =>
    open(`${section}?tenant=01TNOURSXX`, (d) => {
      addTenant(d, 'ours', 'Ours')
      scene?.(d)
    })

  it("has a boolean on both layers, named and explained, and a tenant's switch writes the tenant layer", async () => {
    await openOurs('settings/records')
    await settle(
      () => document.querySelectorAll('[data-slot="setting-row"][data-key="daily.own"]').length === 2,
      'the rows',
    )
    await openRows()
    const rows = [...document.querySelectorAll<HTMLElement>('[data-slot="setting-row"][data-key="daily.own"]')]
    expect(rows[0].textContent).toContain(tt.settings.names['daily.own'])
    expect(rows[0].querySelector('[role="switch"]')!.getAttribute('aria-checked')).toBe('true')
    await click(rows[1].querySelector('[role="switch"][aria-label$="' + tt.settings.follow + '"]'))
    await click(rows[1].querySelector(`[role="switch"][aria-label="${tt.settings.names['daily.own']}"]`))
    await savePage()
    await settle(
      () => m!.requests.some((r) => r.method === 'PUT' && r.url === '/api/admin/tenants/01TNOURSXX/settings/daily.own'),
      'saved',
    )
    expect(
      JSON.parse(m!.requests.find((r) => r.url === '/api/admin/tenants/01TNOURSXX/settings/daily.own')!.body!),
    ).toEqual({ value: false })
  })

  it('shows the site layer and the tenant layer with the lock source, keeps a value a lock hides and brings it back', async () => {
    // A setting the site locks for tenants: the tenant layer says so and cannot change it.
    await openOurs('settings/records', (d) => void (setting(d, 'legal.termsUrl').site.lower = { mode: 'lock' }))
    await settle(
      () => document.querySelectorAll('[data-slot="setting-row"][data-key="legal.termsUrl"]').length === 2,
      'both layers',
    )
    await openRows()
    const rows = [...document.querySelectorAll('[data-slot="setting-row"][data-key="legal.termsUrl"]')]
    expect(rows).toHaveLength(2)
    expect(rows[1].textContent).toContain(tt.settings.lockedBy.site)
    // The controls are not there to be tried: a line says it is locked, and what the value is.
    expect(rows[1].querySelector('[data-slot="above-rule"][data-mode="lock"]')).not.toBeNull()
    expect(rows[1].querySelector('[role="switch"][aria-label$="' + tt.settings.follow + '"]')).toBeNull()
    // The site tightens perHour to 10 after the tenant took 30: kept, marked as not in effect.
    await openGroup(
      'people',
      () => document.querySelectorAll('[data-slot="setting-row"][data-key="registration.perHour"]').length === 2,
    )
    // (The server works out that the tenant's 30 is above the new maximum: its rule is not in effect.)
    const d = m!.fx.data
    ownRule(d, '01TNOURSXX', 'registration.perHour', { value: 30, inEffect: false })
    setting(d, 'registration.perHour').site.lower = { mode: 'restrict', max: 10 }
    await m!.qc.invalidateQueries()
    await settle(() => document.querySelector('[data-slot="not-in-effect"]') !== null, 'the kept value is marked')
    expect(document.querySelector('[data-slot="not-in-effect"]')!.closest('li')!.textContent).toContain(
      tt.settings.keptHint,
    )
    ownRule(d, '01TNOURSXX', 'registration.perHour', { value: 30, inEffect: true })
    setting(d, 'registration.perHour').site.lower = { mode: 'allow' }
    await m!.qc.invalidateQueries()
    await settle(() => document.querySelector('[data-slot="not-in-effect"]') === null, 'it counts again')
  })

  it("saves a rule at the site, says when it makes tenants' values ineffective, and refuses a bad value in words", async () => {
    await open('settings/people')
    await settle(() => rowOf('registration.perHour') != null, 'the settings')
    await openRows()
    // The site layer's perHour row is the first of the two with that key.
    const row = document.querySelectorAll<HTMLElement>('[data-slot="setting-row"][data-key="registration.perHour"]')[0]
    await pickRule(row, 'lock')
    await savePage()
    expect(saveBar()).toBeNull()
    expect(
      m!.requests.find((r) => r.method === 'PUT' && r.url === '/api/admin/settings/registration.perHour')!.body,
    ).toBe(JSON.stringify({ lower: { mode: 'lock' } }))
    // The registration mode is a choice with its own words; a bad value is refused in words.
    const open1 = document.querySelectorAll<HTMLElement>('[data-slot="setting-row"][data-key="registration.mode"]')[0]
    const mode = open1.querySelector<HTMLSelectElement>('select')!
    expect([...mode.options].map((o) => o.textContent)).toEqual([
      tt.settings.choices['registration.mode'].open,
      tt.settings.choices['registration.mode'].invite,
      tt.settings.choices['registration.mode'].closed,
    ])
    expect(mode.value).toBe('invite')
  })

  it('shows where attachments go (separate by default) and the exemption switch, and writes both at the site', async () => {
    await open('settings/storage')
    await settle(() => rowOf('storage.assets') != null, 'the settings')
    await openRows()
    const name = tt.settings.names['storage.assets']
    const row = document.querySelectorAll<HTMLElement>('[data-slot="setting-row"][data-key="storage.assets"]')[0]
    expect(row.textContent).toContain(tt.settings.helps['storage.assets'])
    const select = row.querySelector<HTMLSelectElement>(`select[aria-label="${name}"]`)!
    expect(select.value).toBe('repository')
    expect([...select.options].map((o) => o.textContent)).toEqual([
      tt.settings.choices['storage.assets'].space,
      tt.settings.choices['storage.assets'].repository,
    ])
    await type(select, 'space')
    await savePage()
    expect(saveBar()).toBeNull()
    expect(
      JSON.parse(m!.requests.find((r) => r.method === 'PUT' && r.url === '/api/admin/settings/storage.assets')!.body!),
    ).toEqual({ value: 'space' })
    // The switch is the site's alone, on by default.
    const exempt = tt.settings.names['storage.assets.ownStorageExempt']
    const rows = document.querySelectorAll('[data-slot="setting-row"][data-key="storage.assets.ownStorageExempt"]')
    expect(rows).toHaveLength(1)
    expect(switchOf(exempt).getAttribute('aria-checked')).toBe('true')
    await click(switchOf(exempt))
    await savePage()
    await settle(
      () => m!.requests.some((r) => r.method === 'PUT' && r.url.endsWith('/storage.assets.ownStorageExempt')),
      'saved the switch',
    )
    expect(JSON.parse(m!.requests.find((r) => r.url.endsWith('/storage.assets.ownStorageExempt'))!.body!)).toEqual({
      value: false,
    })
  })

  it('lets a site administrator force where attachments go for one tenant, and shows that it is forced', async () => {
    await openOurs('settings/storage')
    await settle(
      () => document.querySelectorAll('[data-slot="setting-row"][data-key="storage.assets"]').length === 2,
      'both layers',
    )
    await openRows()
    const name = tt.settings.names['storage.assets']
    const row = document.querySelectorAll<HTMLElement>('[data-slot="setting-row"][data-key="storage.assets"]')[1]
    // Nothing to force while the tenant follows the site.
    expect(switchOf(`${name}: ${tt.settings.siteLock}`).hasAttribute('data-disabled')).toBe(true)
    await click(switchOf(`${name}: ${tt.settings.follow}`))
    await type(row.querySelector<HTMLSelectElement>(`select[aria-label="${name}"]`)!, 'space')
    await click(switchOf(`${name}: ${tt.settings.siteLock}`))
    await savePage()
    await settle(
      () => m!.requests.some((r) => r.method === 'PUT' && r.url.endsWith('/settings/storage.assets')),
      'saved',
    )
    expect(
      JSON.parse(
        m!.requests.find(
          (r) => r.method === 'PUT' && r.url === '/api/admin/tenants/01TNOURSXX/settings/storage.assets',
        )!.body!,
      ),
    ).toEqual({ value: 'space', siteLock: true })
    await settle(
      () =>
        document
          .querySelectorAll<HTMLElement>('[data-slot="setting-row"][data-key="storage.assets"]')[1]
          ?.textContent?.includes(tt.settings.siteLockedByYou) === true,
      'the badge',
    )
    await openRows()
  })

  it("forces the tenant's saved value as it is: forcing alone names the value and changes nothing the tenant gets", async () => {
    await openOurs('settings/storage')
    await settle(
      () => document.querySelectorAll('[data-slot="setting-row"][data-key="storage.assets"]').length === 2,
      'both layers',
    )
    await openRows()
    const name = tt.settings.names['storage.assets']
    const puts = () =>
      m!.requests.filter((r) => r.method === 'PUT' && r.url === '/api/admin/tenants/01TNOURSXX/settings/storage.assets')
    await click(switchOf(`${name}: ${tt.settings.follow}`))
    const row = () => document.querySelectorAll<HTMLElement>('[data-slot="setting-row"][data-key="storage.assets"]')[1]
    await type(row().querySelector<HTMLSelectElement>(`select[aria-label="${name}"]`)!, 'space')
    await savePage()
    await settle(() => puts().length === 1, 'the value saved')
    await click(switchOf(`${name}: ${tt.settings.siteLock}`))
    await savePage()
    await settle(() => puts().length === 2, 'forced')
    expect(JSON.parse(puts()[1].body!)).toEqual({ value: 'space', siteLock: true })
    const got = m!.fx.call('GET', '/api/admin/tenants/01TNOURSXX/settings').body
    const s = (got.settings as { key: string; effective: unknown }[]).find((x) => x.key === 'storage.assets')!
    expect(s.effective).toBe('space')
  })

  it('keeps a forced value forced when its row is switched to follow: the save names the value in effect', async () => {
    await openOurs('settings/storage', (d) =>
      ownRule(d, '01TNOURSXX', 'storage.assets', {
        value: 'space',
        siteLocked: true,
        rules: [{ source: 'manual', value: 'space', lower: { mode: 'lock' }, inEffect: true }],
      }),
    )
    await settle(
      () => document.querySelectorAll('[data-slot="setting-row"][data-key="storage.assets"]').length === 2,
      'both layers',
    )
    await openRows()
    const name = tt.settings.names['storage.assets']
    const puts = () =>
      m!.requests.filter((r) => r.method === 'PUT' && r.url === '/api/admin/tenants/01TNOURSXX/settings/storage.assets')
    await click(switchOf(`${name}: ${tt.settings.follow}`))
    await savePage()
    await settle(() => puts().length === 1, 'saved')
    expect(JSON.parse(puts()[0].body!)).toEqual({ value: 'space', siteLock: true })
    const got = m!.fx.call('GET', '/api/admin/tenants/01TNOURSXX/settings').body
    const s = (got.settings as { key: string; effective: unknown; tenant: { siteLocked?: boolean } }[]).find(
      (x) => x.key === 'storage.assets',
    )!
    expect([s.effective, s.tenant.siteLocked]).toEqual(['space', true])
  })

  it('starts the editor of a value not in effect from the value in effect, with nothing to save', async () => {
    await openOurs('settings/people', (d) => {
      // The tenant took 30 and the site tightened the maximum to 10 after: the rule is kept, not in effect.
      ownRule(d, '01TNOURSXX', 'registration.perHour', { value: 30, inEffect: false })
      setSite(d, 'registration.perHour', 10, { mode: 'restrict', max: 10 })
    })
    await settle(() => document.querySelector('[data-slot="not-in-effect"]') !== null, 'the kept value')
    await openRows()
    const row = document.querySelectorAll<HTMLElement>('[data-slot="setting-row"][data-key="registration.perHour"]')[1]
    const name = tt.settings.names['registration.perHour']
    expect(row.querySelector<HTMLInputElement>(`input[aria-label="${name}"]`)!.value).toBe('10')
    expect(row.hasAttribute('data-changed')).toBe(false)
    expect(saveBar()).toBeNull()
  })

  it('refuses a site value above its own maximum and says so in the row', async () => {
    // The server refuses a value above the maximum the site's own rule for perHour allows (50 by default).
    await open('settings/people', undefined, (fx) =>
      fx.fail('PUT', '/api/admin/settings/registration.perHour', 400, { code: 'setting_above_max' }),
    )
    await settle(() => rowOf('registration.perHour') != null, 'the settings')
    await openRows()
    const row = document.querySelectorAll<HTMLElement>('[data-slot="setting-row"][data-key="registration.perHour"]')[0]
    const name = tt.settings.names['registration.perHour']
    await type(row.querySelector<HTMLInputElement>(`input[aria-label="${name}"]`)!, '80')
    await savePage()
    await settle(() => row.textContent!.includes(tt.settings.errors.setting_above_max), 'the refusal')
    expect(
      JSON.parse(
        m!.requests.find((r) => r.method === 'PUT' && r.url === '/api/admin/settings/registration.perHour')!.body!,
      ),
    ).toMatchObject({ value: 80 })
  })
})

describe('administrators and tenants in the Users page and the navigation', () => {
  it('names the kind of administrator, and a site administrator can make or end another', async () => {
    await open('users', (d) => void addPerson(d, 'second', { role: 'admin', siteAdmin: true }))
    await settle(() => document.querySelectorAll('[data-slot="admin-kind"]').length === 2, 'two administrators')
    expect(
      [...document.querySelectorAll('[data-slot="admin-kind"]')].every(
        (b) => b.textContent === tc.users.adminKinds.site,
      ),
    ).toBe(true)
    // The switch is on the person's own page.
    await click([...document.querySelectorAll('tbody a')].find((a) => a.textContent === '名 second'))
    await settle(
      () => document.querySelector(`[role="switch"][aria-label="${tt.siteAdminFor('名 second')}"]`) !== null,
      'the switch',
    )
    const sw = document.querySelector<HTMLElement>(`[role="switch"][aria-label="${tt.siteAdminFor('名 second')}"]`)!
    expect(sw.getAttribute('aria-checked')).toBe('true')
    await click(sw)
    await savePage()
    await settle(
      () =>
        document
          .querySelector(`[role="switch"][aria-label="${tt.siteAdminFor('名 second')}"]`)
          ?.getAttribute('aria-checked') === 'false',
      'a tenant administrator',
    )
    expect(m!.requests.find((r) => r.method === 'PATCH' && r.url.startsWith('/api/users/'))!.body).toBe(
      JSON.stringify({ siteAdmin: false }),
    )
  })

  it('shows a site administrator every section, and a tenant administrator only those of their tenant', async () => {
    await open('users')
    await settle(() => navLabels().length > 0, 'the navigation')
    expect(navLabels()).toEqual([
      tc.sections.home,
      tc.sections.statistics,
      tc.sections.users,
      tc.sections.groups,
      tc.sections.tenants,
      tc.sections.spaces,
      tc.sections.storage,
      tc.sections.exports,
      tc.sections.settings,
      tc.sections.security,
      tc.sections.mail,
      tc.sections.push,
      tc.sections.daily,
      tc.sections.links,
      tc.sections.audit,
      tc.sections.reports,
      tc.sections.announcements,
      tc.sections.feedback,
      tc.sections.status,
    ])
    await m!.unmount()
    // Another site administrator exists; the signed-in one is made a tenant administrator.
    await open('users', (d) => {
      addPerson(d, 'second', { role: 'admin', siteAdmin: true })
      asTenantAdmin(d)
    })
    // The entry of third-party apps and tokens comes once the server says there is something to decide.
    await settle(() => navLabels().includes(tc.tabs.security.access), 'the navigation')
    expect(navLabels()).toEqual([
      tc.sections.home,
      tc.sections.statistics,
      tc.sections.users,
      tc.sections.groups,
      tc.sections.spaces,
      tc.sections.storage,
      tc.sections.exports,
      tc.sections.settings,
      // What third-party apps and API tokens may do in the organization, which is all its section of that name holds.
      tc.tabs.security.access,
      tc.sections.audit,
      // For the words of the organization's word filter.
      tc.sections.reports,
    ])
    expect(t.appName).not.toBe('')
  })

  it("the Users page of a tenant administrator never asks for the server's security settings", async () => {
    let second = ''
    await open('users', (d) => {
      second = addPerson(d, 'second', { role: 'admin', siteAdmin: true }).id
      asTenantAdmin(d)
      return `/admin/user/${second}/security`
    })
    // How a person signs in is not theirs to see: the address leads to the profile.
    await settle(() => document.querySelector('[data-slot="person-profile"]') !== null, 'the page')
    expect(m!.requests.filter((r) => r.url.startsWith('/api/admin/security'))).toEqual([])
    await m!.unmount()
    // A site administrator's does: it holds the roles a passkey is required of.
    await open('users', (d) => `/admin/user/${addPerson(d, 'second', { role: 'admin', siteAdmin: true }).id}/security`)
    await settle(
      () => m!.requests.some((r) => r.method === 'GET' && r.url.startsWith('/api/admin/security')),
      'the security settings',
    )
  })
})
