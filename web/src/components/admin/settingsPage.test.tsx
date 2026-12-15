// @vitest-environment jsdom
import { act } from 'react'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { Link, Route, Routes } from 'react-router'
import type { FixtureData } from '@/api/fixtures/data/model'
import { newDomain } from '@/api/fixtures/routes/admin'
import { SidebarProvider } from '@/components/ui/sidebar'
import { tdom } from '@/i18n/domains'
import { tt } from '@/i18n/tenants'
import { click, installDomShims, locationText, mount, settle, type, type FxMounted } from '@/testing/harness'
import { addTenant, setSite, setting, tenancyOn } from '@/testing/adminScene'
import { openHelp, pickRule, pressSave, ruleRadios, saveBar, savePage } from '@/testing/settingsPage'
import { AdminGate } from './AdminGate'
import { isLongHelp } from './SettingsPanel'

// The Settings page saves as one: a changed row is marked and can be undone, one bar at the bottom counts the changes
// and saves them all (a request for each, no batch), a row the server refuses keeps what was typed, and leaving with
// changes asks first. The groups are a directory beside the rows.

beforeAll(installDomShims)
beforeEach(() => localStorage.clear())

let m: FxMounted | undefined
afterEach(async () => {
  vi.restoreAllMocks()
  await m?.unmount()
  m = undefined
})

const ts = tt.settings
const names = ts.names
const routes = (
  <SidebarProvider>
    <Routes>
      <Route path="/admin/*" element={<AdminGate />} />
      <Route path="*" element={<div>elsewhere</div>} />
    </Routes>
  </SidebarProvider>
)
const row = (key: string, layer = 0) =>
  document.querySelectorAll<HTMLElement>(`[data-slot="setting-row"][data-key="${key}"]`)[layer]
const approvalSwitch = () => row('registration.approval').querySelector<HTMLElement>('[role="switch"]')!
const perHour = () =>
  row('registration.perHour').querySelector<HTMLInputElement>(`input[aria-label="${names['registration.perHour']}"]`)!
const tenantPuts = () =>
  m!.requests.filter(
    (r) => r.method === 'PUT' && r.url.startsWith('/api/admin/tenants/') && r.url.includes('/settings/'),
  )
// The server's settings change under the page (another administrator, another tab), and the page reads them again.
async function changedOnServer(change: (d: FixtureData) => void) {
  change(m!.fx.data)
  await act(async () => {
    await m!.qc.invalidateQueries({ queryKey: ['admin', 'settings'] })
  })
}
const puts = () => m!.requests.filter((r) => r.method === 'PUT' && r.url.startsWith('/api/admin/settings/'))

async function open(scene?: (d: FixtureData) => void, delay?: (method: string, url: string) => number) {
  m = await mount(routes, {
    signIn: true,
    fixtures: { mode: 'accounts', data: (d) => void scene?.(d) },
    entries: () => ['/admin/settings'],
    delay,
  })
  await settle(() => row('registration.perHour', 1) !== undefined, 'both layers')
}

describe('a page that saves as one', () => {
  it('shows no save bar until a row is changed, then marks the row and counts it', async () => {
    await open()
    expect(saveBar()).toBeNull()
    expect(row('registration.approval').hasAttribute('data-changed')).toBe(false)
    await click(approvalSwitch())
    expect(saveBar()!.textContent).toContain(ts.unsaved(1))
    const changed = row('registration.approval')
    expect(changed.hasAttribute('data-changed')).toBe(true)
    // Said in words, not by colour alone.
    expect(changed.querySelector('[data-slot="changed-mark"]')!.textContent).toBe(ts.changed)
    // A row has no Save button of its own on this page.
    expect([...changed.querySelectorAll('button')].some((b) => b.textContent?.trim() === ts.save)).toBe(false)
    await type(perHour(), '40')
    expect(saveBar()!.textContent).toContain(ts.unsaved(2))
    expect(document.documentElement.hasAttribute('data-floating-bar')).toBe(true)
    // The count is said once: by the status, not again as the name of the bar.
    expect(saveBar()!.hasAttribute('aria-label')).toBe(false)
    expect(saveBar()!.querySelectorAll('[role="status"]')).toHaveLength(1)
  })

  it('undoes one row, or every row with Discard, and the bar goes away', async () => {
    await open()
    await click(approvalSwitch())
    await type(perHour(), '40')
    await click(row('registration.approval').querySelector(`[aria-label="${ts.undo(names['registration.approval'])}"]`))
    expect(approvalSwitch().getAttribute('aria-checked')).toBe('false')
    expect(saveBar()!.textContent).toContain(ts.unsaved(1))
    await type(perHour(), '41')
    await click(saveBar()!.querySelector('[data-slot="save-bar-discard"]'))
    expect(saveBar()).toBeNull()
    expect(perHour().value).toBe('50')
    expect(document.documentElement.hasAttribute('data-floating-bar')).toBe(false)
    expect(puts()).toHaveLength(0)
  })

  it('sends one request for each changed row, only for those, and shows a summary', async () => {
    await open()
    await click(approvalSwitch())
    await type(perHour(), '40')
    await savePage()
    expect(saveBar()).toBeNull()
    expect(puts().map((r) => [r.url.slice('/api/admin/settings/'.length), JSON.parse(r.body!)])).toEqual([
      ['registration.perHour', { value: 40 }],
      ['registration.approval', { value: true }],
    ])
    await settle(() => document.body.textContent!.includes(ts.savedCount(2)), 'the summary')
  })

  it('keeps a row the server refuses as it was typed, with its error, and saves the others', async () => {
    await open()
    m!.fx.fail('PUT', '/api/admin/settings/registration.perHour', 400, { code: 'invalid' })
    await click(approvalSwitch())
    await type(perHour(), '80')
    await savePage()
    // The refused row stays changed with what was typed and says why; the other went through.
    expect(saveBar()!.textContent).toContain(ts.unsaved(1))
    expect(perHour().value).toBe('80')
    expect(row('registration.perHour').textContent).toContain(ts.errors.invalid)
    expect(row('registration.perHour').hasAttribute('data-changed')).toBe(true)
    expect(row('registration.approval').hasAttribute('data-changed')).toBe(false)
    expect(puts()).toHaveLength(2)
    await settle(() => document.body.textContent!.includes(ts.savedSome(1, 1)), 'the summary')
    // The first row that needs attention takes the focus.
    await settle(() => document.activeElement === row('registration.perHour'), 'the focus')
  })

  it('asks for the confirmation of a feature in use after the others are saved, and keeps the row when it is declined', async () => {
    await open((d) => {
      tenancyOn(d)
      d.admin.siteHost = 'notes.example.test'
      const id = addTenant(d, 'acme', 'Acme').id
      d.admin.domains[id] = [{ ...newDomain('acme.example', 'x', 'x'), state: 'verified', verifiedAt: 'x' }]
    })
    await click(row('features.domains').querySelector('[role="switch"]'))
    await click(approvalSwitch())
    await pressSave()
    const dlg = () => document.querySelector<HTMLElement>('[role="dialog"]')
    await settle(() => dlg()?.querySelector('[data-slot="plan-line"]') != null, 'the preview')
    // The row without a question was sent first.
    expect(puts().map((r) => r.url.slice('/api/admin/settings/'.length))).toContain('registration.approval')
    const cancel = [...dlg()!.querySelectorAll('button')].find((b) => b.textContent === tdom.capability.cancel)!
    await click(cancel)
    await settle(() => !saveBar()?.querySelector<HTMLButtonElement>('[data-slot="save-bar-save"]')!.disabled, 'saved')
    expect(saveBar()!.textContent).toContain(ts.unsaved(1))
    expect(row('features.domains').hasAttribute('data-changed')).toBe(true)
  })
})

describe('a change kept by the page, not by the row', () => {
  it('sends what each row had when Save was pressed, even when a row is drawn anew by an earlier request', async () => {
    // The site's requests change what the tenant's rows show, so the tenant's row is drawn again before its turn.
    await open(undefined, (method, url) =>
      method === 'PUT' && url === '/api/admin/settings/registration.approval' ? 100 : 0,
    )
    await type(perHour(), '40')
    await click(approvalSwitch())
    const tenantRow = row('registration.perHour', 1)
    await click(tenantRow.querySelector(`[role="switch"][aria-label="${names['registration.perHour']}: ${ts.follow}"]`))
    await type(
      row('registration.perHour', 1).querySelector<HTMLInputElement>(
        `input[aria-label="${names['registration.perHour']}"]`,
      )!,
      '33',
    )
    expect(saveBar()!.textContent).toContain(ts.unsaved(3))
    await savePage()
    expect(puts().map((r) => JSON.parse(r.body!))).toEqual([{ value: 40 }, { value: true }])
    expect(tenantPuts().map((r) => JSON.parse(r.body!))).toEqual([{ value: 33 }])
    expect(saveBar()).toBeNull()
    await settle(() => document.body.textContent!.includes(ts.savedCount(3)), 'the summary')
  })

  it('keeps an unsaved change when the server value of the row changes under it', async () => {
    await open()
    await type(perHour(), '40')
    await changedOnServer((d) => setSite(d, 'registration.perHour', 45))
    // The tenant's layer shows the site's new value: the page has read the settings again.
    await settle(() => row('registration.perHour', 1).textContent!.length > 0 && perHour() !== null, 'read again')
    await settle(() => m!.requests.filter((r) => r.url === '/api/admin/settings').length >= 2, 'the refetch')
    expect(perHour().value).toBe('40')
    expect(row('registration.perHour').hasAttribute('data-changed')).toBe(true)
    expect(saveBar()!.textContent).toContain(ts.unsaved(1))
    await savePage()
    expect(puts().map((r) => JSON.parse(r.body!))).toEqual([{ value: 40 }])
  })

  it('drops a change the server has come to, so that it does not come back once the server moves on', async () => {
    await open()
    await type(perHour(), '40')
    // Another administrator saves the same value: the row is no longer changed.
    await changedOnServer((d) => setSite(d, 'registration.perHour', 40))
    await settle(() => !row('registration.perHour').hasAttribute('data-changed'), 'the row clean')
    // Then someone saves another: the row shows it, with nothing to send.
    await changedOnServer((d) => setSite(d, 'registration.perHour', 55))
    await settle(() => perHour().value === '55', 'the new value')
    expect(row('registration.perHour').hasAttribute('data-changed')).toBe(false)
    expect(saveBar()).toBeNull()
  })

  it('does not let a row be undone while the page saves', async () => {
    await open(undefined, (method, url) =>
      method === 'PUT' && url === '/api/admin/settings/registration.perHour' ? 100 : 0,
    )
    await type(perHour(), '40')
    await click(approvalSwitch())
    await pressSave()
    const undo = row('registration.approval').querySelector<HTMLButtonElement>('[data-slot="undo-row"]')!
    expect(undo.disabled).toBe(true)
    await settle(() => saveBar() === null, 'saved')
  })

  it('keeps the confirmation of a feature in use open when its row is drawn anew, and ends the save on cancel', async () => {
    await open((d) => {
      tenancyOn(d)
      d.admin.siteHost = 'notes.example.test'
      const id = addTenant(d, 'acme', 'Acme').id
      d.admin.domains[id] = [{ ...newDomain('acme.example', 'x', 'x'), state: 'verified', verifiedAt: 'x' }]
    })
    await click(row('features.domains').querySelector('[role="switch"]'))
    await pressSave()
    const dlg = () => document.querySelector<HTMLElement>('[role="dialog"]')
    await settle(() => dlg()?.querySelector('[data-slot="plan-line"]') != null, 'the preview')
    // Its rule changes on the server while the question is open: the row is drawn again.
    await changedOnServer((d) => {
      setting(d, 'features.domains').site.lower = { mode: 'lock' }
    })
    await settle(
      () =>
        ruleRadios(row('features.domains'))
          .find((r) => r.dataset.value === 'lock')
          ?.getAttribute('aria-checked') === 'true',
      'the row drawn anew',
    )
    expect(dlg()).not.toBeNull()
    const cancel = [...dlg()!.querySelectorAll('button')].find((b) => b.textContent === tdom.capability.cancel)!
    await click(cancel)
    await settle(() => !saveBar()?.querySelector<HTMLButtonElement>('[data-slot="save-bar-save"]')!.disabled, 'saved')
    expect(saveBar()!.querySelector<HTMLButtonElement>('[data-slot="save-bar-discard"]')!.disabled).toBe(false)
    expect(row('features.domains').hasAttribute('data-changed')).toBe(true)
  })
})

describe('leaving with changes', () => {
  async function openRouted() {
    m = await mount(null, {
      signIn: true,
      fixtures: { mode: 'accounts' },
      entries: ['/admin/settings'],
      routes: [
        {
          path: '/admin/*',
          element: (
            <SidebarProvider>
              <AdminGate />
              <Link to="/elsewhere">leave</Link>
            </SidebarProvider>
          ),
        },
        { path: '/elsewhere', element: <div>elsewhere</div> },
      ],
    })
    await settle(() => row('registration.perHour', 1) !== undefined, 'both layers')
  }
  const leave = () => [...document.querySelectorAll('a')].find((a) => a.textContent === 'leave')!

  it('asks before going elsewhere in the app, and stays if the answer is no', async () => {
    await openRouted()
    await click(approvalSwitch())
    const ask = vi.spyOn(window, 'confirm').mockReturnValue(false)
    await click(leave())
    expect(ask).toHaveBeenCalledWith(ts.leaveUnsaved(1))
    expect(locationText()).toBe('/admin/settings')
    expect(saveBar()).not.toBeNull()
    ask.mockReturnValue(true)
    await click(leave())
    await settle(() => locationText() === '/elsewhere', 'gone')
  })

  it('does not ask when nothing is changed', async () => {
    await openRouted()
    const ask = vi.spyOn(window, 'confirm')
    await click(leave())
    await settle(() => locationText() === '/elsewhere', 'gone')
    expect(ask).not.toHaveBeenCalled()
  })

  it('asks the browser before the tab is closed, only while something is changed', async () => {
    await open()
    const closing = () => {
      const e = new Event('beforeunload', { cancelable: true })
      window.dispatchEvent(e)
      return e.defaultPrevented
    }
    expect(closing()).toBe(false)
    await click(approvalSwitch())
    expect(closing()).toBe(true)
  })

  it('asks before another organisation is picked, and keeps the pick if the answer is no', async () => {
    await open((d) => {
      tenancyOn(d)
      addTenant(d, 'acme', 'Acme')
      addTenant(d, 'beta', 'Beta')
    })
    const pick = () => document.querySelector<HTMLSelectElement>('#settings-tenant-pick')!
    await settle(() => document.querySelector('#settings-tenant-pick') !== null, 'the picker')
    const first = pick().value
    await click(approvalSwitch())
    const ask = vi.spyOn(window, 'confirm').mockReturnValue(false)
    const other = [...pick().options].find((o) => o.value !== first)!.value
    await type(pick(), other)
    expect(ask).toHaveBeenCalledWith(ts.leaveUnsaved(1))
    expect(pick().value).toBe(first)
  })
})

describe('the categories', () => {
  const nav = () => document.querySelector('[data-slot="setting-groups"]')!
  const category = (id: string, layer = 0) =>
    document.querySelectorAll<HTMLElement>(`[data-slot="setting-group"][data-group="${id}"]`)[layer]
  // The category on show in a layer: the one section not hidden.
  const shown = (layer = 0) =>
    [
      ...document
        .querySelectorAll<HTMLElement>('[data-slot="setting-layer"]')
        [layer].querySelectorAll<HTMLElement>('[data-slot="setting-group"]'),
    ]
      .filter((g) => !g.hidden)
      .map((g) => g.dataset.group)

  it('shows one category at a time, the first to begin with, and the one in the address when there is one', async () => {
    await open()
    expect(shown()).toEqual(['features'])
    expect(
      nav().querySelector('button[data-group="features"], a[data-group="features"]')!.getAttribute('aria-current'),
    ).toBe('true')
    await m!.unmount()
    m = await mount(routes, {
      signIn: true,
      fixtures: { mode: 'accounts' },
      entries: () => ['/admin/settings?category=signin'],
    })
    await settle(() => row('registration.perHour', 1) !== undefined, 'both layers')
    expect(shown()).toEqual(['signin'])
    // A category that does not exist is no category: the first one.
    await m.unmount()
    m = await mount(routes, {
      signIn: true,
      fixtures: { mode: 'accounts' },
      entries: () => ['/admin/settings?category=nothing'],
    })
    await settle(() => row('registration.perHour', 1) !== undefined, 'both layers')
    expect(shown()).toEqual(['features'])
  })

  it('switches to the category that is picked, writes it in the address, and moves the mark', async () => {
    await open()
    await click(nav().querySelector('[data-group="quota"]'))
    expect(shown()).toEqual(['quota'])
    expect(locationText()).toBe('/admin/settings?category=quota')
    expect(nav().querySelector('[data-group="quota"]')!.getAttribute('aria-current')).toBe('true')
    expect(nav().querySelectorAll('[aria-current]')).toHaveLength(1)
    // The switch is a short fade and a small move, none for a person who asked for less motion.
    expect(category('quota').className).toContain('animate-in')
    expect(category('quota').className).toContain('duration-150')
    expect(category('quota').className).toContain('motion-reduce:animate-none')
  })

  it('names each category with its count and marks the ones with changes', async () => {
    await open()
    const reg = nav().querySelector<HTMLElement>('[data-group="registration"]')!
    expect(reg.textContent).toContain(ts.groups.registration)
    expect(reg.querySelector('[data-slot="group-changed"]')).toBeNull()
    await click(nav().querySelector('[data-group="registration"]'))
    await click(approvalSwitch())
    expect(nav().querySelector('[data-group="registration"] [data-slot="group-changed"]')!.textContent).toContain('1')
    expect(category('registration').querySelector('[data-slot="group-changed-note"]')).not.toBeNull()
  })

  it('keeps the changes of several categories in one draft: the bar counts all, and Save sends all', async () => {
    await open()
    await click(nav().querySelector('[data-group="registration"]'))
    await click(approvalSwitch())
    expect(saveBar()!.textContent).toContain(ts.unsaved(1))
    // Away to another category and a change there: the first is still counted, though its rows are out of sight.
    await click(nav().querySelector('[data-group="features"]'))
    expect(shown()).toEqual(['features'])
    expect(saveBar()!.textContent).toContain(ts.unsaved(1))
    await click(row('features.tokens').querySelector('[role="switch"]'))
    await settle(() => row('features.tokens').hasAttribute('data-changed'), 'the second change')
    expect(saveBar()!.textContent).toContain(ts.unsaved(2))
    await savePage()
    expect(
      puts()
        .map((r) => r.url)
        .sort(),
    ).toEqual(['/api/admin/settings/features.tokens', '/api/admin/settings/registration.approval'].sort())
  })

  it('shows the category of a refused row when the save is pressed from another category', async () => {
    await open()
    m!.fx.fail('PUT', '/api/admin/settings/registration.perHour', 400, { code: 'invalid' })
    await click(nav().querySelector('[data-group="registration"]'))
    await type(perHour(), '80')
    // Away to another category, with the change still in the draft: the refused row is out of sight when Save runs.
    await click(nav().querySelector('[data-group="features"]'))
    expect(shown()).toEqual(['features'])
    expect(category('registration').hidden).toBe(true)
    await savePage()
    // jsdom clicks hidden things too, so this asserts on the selected category and the attribute, not on a click.
    await settle(() => shown()[0] === 'registration', 'the category of the refused row')
    expect(shown()).toEqual(['registration'])
    expect(category('registration').hidden).toBe(false)
    expect(category('features').hidden).toBe(true)
    expect(locationText()).toContain('category=registration')
    expect(row('registration.perHour').textContent).toContain(ts.errors.invalid)
  })

  it('has a select for a narrow screen, with the same categories, that picks the category', async () => {
    await open()
    const pick = document.querySelector<HTMLSelectElement>(
      `[data-slot="setting-jump"] select[aria-label="${ts.jumpTo}"]`,
    )!
    const groups = [...document.querySelectorAll('[data-slot="setting-group"]')]
      .map((g) => g.getAttribute('data-group'))
      .filter((g, i, all) => all.indexOf(g) === i)
    expect([...new Set([...pick.options].map((o) => o.value))]).toEqual(groups)
    await type(pick, 'quota')
    expect(shown()).toEqual(['quota'])
    expect(pick.value).toBe('quota')
  })

  it('shows no raw key as the name of a category', async () => {
    await open()
    const ids = [...nav().querySelectorAll<HTMLElement>('[data-group]')].map((b) => b.dataset.group!)
    for (const id of ids) expect(nav().querySelector(`[data-group="${id}"]`)!.textContent).not.toContain(`${id} `)
    expect(ids.map((id) => ts.groups[id])).not.toContain(undefined)
  })
})

describe('the rule for the layers below', () => {
  it('is a radio group of only the modes the key allows, moved with the arrow keys', async () => {
    await open()
    // A boolean: allow, restrict, lock. A key with an order adds the minimum; a free text has no restriction.
    const radios = () => ruleRadios(row('daily.own'))
    expect(radios().map((r) => r.dataset.value)).toEqual(['allow', 'restrict', 'lock'])
    expect(radios().map((r) => r.textContent)).toEqual([ts.modes.allow, ts.modes.restrict, ts.modes.lock])
    expect(ruleRadios(row('storage.partial.unsupported')).map((r) => r.dataset.value)).toEqual([
      'allow',
      'tighten',
      'restrict',
      'lock',
    ])
    expect(ruleRadios(row('legal.termsUrl')).map((r) => r.dataset.value)).toEqual(['allow', 'lock'])
    const group = row('daily.own').querySelector<HTMLElement>('[role="radiogroup"]')!
    expect(group.getAttribute('aria-label')).toBe(`${names['daily.own']}: ${ts.rule}`)
    expect(radios().map((r) => r.getAttribute('aria-checked'))).toEqual(['true', 'false', 'false'])
    // One stop for Tab, on the chosen one.
    expect(radios().map((r) => r.tabIndex)).toEqual([0, -1, -1])
    radios()[0].focus()
    radios()[0].dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true }))
    await settle(() => radios()[1].getAttribute('aria-checked') === 'true', 'restrict')
    radios()[1].dispatchEvent(new KeyboardEvent('keydown', { key: 'End', bubbles: true, cancelable: true }))
    await settle(() => radios()[2].getAttribute('aria-checked') === 'true', 'lock')
    expect(saveBar()!.textContent).toContain(ts.unsaved(1))
    await pickRule(row('daily.own'), 'allow')
    // Back to what is stored: nothing is changed.
    expect(saveBar()).toBeNull()
  })

  it('keeps the details of a restriction below the control, and sends them with the rule', async () => {
    await open()
    await pickRule(row('registration.perHour'), 'lock')
    await pickRule(row('registration.perHour'), 'restrict')
    const max = row('registration.perHour').querySelector<HTMLInputElement>(
      `input[aria-label="${names['registration.perHour']}: ${ts.rule}: ${ts.maxLabel}"]`,
    )!
    await type(max, '20')
    await savePage()
    expect(JSON.parse(puts()[0].body!)).toEqual({ lower: { mode: 'restrict', max: 20 } })
  })

  it('keeps the details of a restriction while the mode moves past it, and back to the stored rule is no change', async () => {
    await open((d) => setSite(d, 'registration.perHour', 50, { mode: 'restrict', max: 20, note: 'why' }))
    const r = () => row('registration.perHour')
    const radio = (mode: string) => ruleRadios(r()).find((x) => x.dataset.value === mode)!
    const max = () =>
      r().querySelector<HTMLInputElement>(
        `input[aria-label="${names['registration.perHour']}: ${ts.rule}: ${ts.maxLabel}"]`,
      )
    const key = (el: HTMLElement, k: string) =>
      act(async () => {
        el.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }))
      })
    expect(max()!.value).toBe('20')
    // Through the lock and back: the stored rule again, so nothing is changed.
    await key(radio('restrict'), 'ArrowRight')
    await settle(() => radio('lock').getAttribute('aria-checked') === 'true', 'lock')
    await key(radio('lock'), 'ArrowLeft')
    await settle(() => radio('restrict').getAttribute('aria-checked') === 'true', 'restrict')
    expect(max()!.value).toBe('20')
    expect(saveBar()).toBeNull()
    // Through allowing everything (which has no note) and back: the note too.
    await pickRule(r(), 'allow')
    await pickRule(r(), 'restrict')
    expect(max()!.value).toBe('20')
    expect(saveBar()).toBeNull()
    // A maximum typed is kept while the mode moves past.
    await type(max()!, '30')
    await pickRule(r(), 'lock')
    await pickRule(r(), 'restrict')
    expect(max()!.value).toBe('30')
    await savePage()
    expect(JSON.parse(puts()[0].body!)).toEqual({ lower: { mode: 'restrict', max: 30, note: 'why' } })
  })
})

describe('what the site above says', () => {
  it('replaces the controls of a locked value by a line that says who locked it and to what', async () => {
    await open((d) => {
      setSite(d, 'registration.approval', true, { mode: 'lock' })
    })
    const tenantRow = row('registration.approval', 1)
    const line = tenantRow.querySelector('[data-slot="above-rule"][data-mode="lock"]')!
    expect(line.textContent).toBe(ts.lockedValue(ts.on))
    expect(line.querySelector('svg')).not.toBeNull()
    // Nothing to try: no follow switch, no value control; the tenant's own rule for the layers below is still its own.
    expect(tenantRow.querySelector(`[role="switch"][aria-label$="${ts.follow}"]`)).toBeNull()
    expect(tenantRow.querySelector(`[role="switch"][aria-label="${names['registration.approval']}"]`)).toBeNull()
    expect(ruleRadios(tenantRow).length).toBeGreaterThan(0)
  })

  it('says a restriction and a minimum in a sentence with an icon', async () => {
    await open((d) => {
      setSite(d, 'registration.perHour', 20, { mode: 'tighten' })
      setSite(d, 'groups.adminsAppoint', false, { mode: 'restrict', options: [false] })
    })
    const minimum = row('registration.perHour', 1).querySelector('[data-slot="above-rule"]')!
    expect(minimum.textContent).toBe(ts.tightenedBy)
    expect(minimum.querySelector('svg')).not.toBeNull()
    const restricted = row('groups.adminsAppoint', 1).querySelector('[data-slot="above-rule"]')!
    expect(restricted.textContent).toBe(ts.restrictedBy(ts.onlyOff))
  })
})

describe('the words of a row', () => {
  it('keeps a short help as the line under the name, and puts a long one behind a "?"', async () => {
    await open()
    // A short one.
    const short = row('daily.languages')
    expect(isLongHelp(ts.helps['daily.languages'])).toBe(false)
    expect(short.textContent).toContain(ts.helps['daily.languages'])
    expect(short.querySelector('[data-slot="help-popover"]')).toBeNull()
    // A long one is not on the page until the "?" is opened.
    const long = row('registration.mode')
    expect(isLongHelp(ts.helps['registration.mode'])).toBe(true)
    expect(long.textContent).not.toContain(ts.helps['registration.mode'])
    expect(long.querySelector('[data-slot="help-popover"]')!.getAttribute('aria-label')).toBe(
      ts.helpOf(names['registration.mode']),
    )
    await openHelp(long, ts.helps['registration.mode'])
  })

  it('has one line under the heading of the layer, and its longer explanation behind a "?"', async () => {
    await open()
    const heading = document.getElementById('settings-site-heading')!
    const section = heading.closest('section')!
    expect(section.textContent).toContain(ts.siteHelp)
    expect(section.textContent).not.toContain(ts.help)
    await click(section.querySelector('[data-slot="help-popover"]'))
    await settle(() => document.body.textContent!.includes(ts.help), 'the explanation')
  })
})
