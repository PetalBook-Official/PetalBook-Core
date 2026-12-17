// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { Route, Routes } from 'react-router'
import { SidebarProvider } from '@/components/ui/sidebar'
import { ADMIN_HEADER_ROW, ADMIN_MAX } from '@/components/layout/frames'
import type { FixtureData } from '@/api/fixtures/data/model'
import { tc } from '@/i18n/console'
import { tsec } from '@/i18n/security'
import { chooseChip, click, installDomShims, mount, settle, type, type FxMounted } from '@/testing/harness'
import { AdminGate } from './AdminGate'
import { auditFiltersOf } from './AuditSection'

beforeAll(installDomShims)
beforeEach(() => localStorage.clear())

let m: FxMounted | undefined
afterEach(async () => {
  await m?.unmount()
  m = undefined
  vi.unstubAllGlobals()
})

const routes = (
  <SidebarProvider>
    <Routes>
      <Route path="/admin/*" element={<AdminGate />} />
    </Routes>
  </SidebarProvider>
)
const q = <T extends HTMLElement = HTMLElement>(sel: string) => document.querySelector<T>(sel)
const chip = (c: string) => q<HTMLButtonElement>(`[data-slot="audit-categories"] [data-category="${c}"]`)!
const listCalls = () => m!.requests.filter((r) => r.method === 'GET' && r.url.startsWith('/api/admin/audit?'))
const lastList = () => listCalls().at(-1)?.url ?? ''

async function open(path: string, scene?: (d: FixtureData) => void) {
  m = await mount(routes, {
    entries: [path],
    signIn: true,
    fixtures: {
      mode: 'accounts',
      data: (d) => {
        d.features['features.auditDownload'] = true
        scene?.(d)
      },
    },
  })
  await settle(() => q('[data-chip="kind"]') !== null && lastList() !== '', 'the audit log')
}

describe('the filters of the audit log page', () => {
  it('reads the filters from the address, the same names as the API, and ignores what is not one', () => {
    expect(
      auditFiltersOf(
        new URLSearchParams(
          'category=security,nope,data&kind=login&from=2026-11-01&to=yesterday&capacity=root&tenant=T1',
        ),
      ),
    ).toEqual({
      category: ['security', 'data'],
      kind: 'login',
      user: '',
      actor: '',
      capacity: '',
      from: '2026-11-01',
      to: '',
      tenant: 'T1',
      sensitive: false,
    })
    expect(auditFiltersOf(new URLSearchParams('sensitive=1')).sensitive).toBe(true)
    expect(auditFiltersOf(new URLSearchParams('sensitive=yes')).sensitive).toBe(false)
  })

  it('starts on the sensitive actions when the address says so (the home\'s "View all"), and the chip toggles it', async () => {
    await open('/admin/audit/audit?sensitive=1')
    expect(lastList()).toContain('sensitive=1')
    const chip = q<HTMLButtonElement>('[data-filter="sensitive"]')!
    expect(chip.getAttribute('aria-pressed')).toBe('true')
    await click(chip)
    await settle(() => !lastList().includes('sensitive=1'), 'the log without the filter')
    expect(q<HTMLButtonElement>('[data-filter="sensitive"]')!.getAttribute('aria-pressed')).toBe('false')
    // On again: the answer of the first visit is still fresh, so the chip is what shows it.
    await click(q('[data-filter="sensitive"]'))
    await settle(
      () => q<HTMLButtonElement>('[data-filter="sensitive"]')!.getAttribute('aria-pressed') === 'true',
      'the filter again',
    )
  })

  it('asks for what the address says, and a link reproduces the view', async () => {
    await open('/admin/audit?category=security,data&kind=login_failed&from=2026-11-01')
    expect(lastList()).toBe('/api/admin/audit?category=security%2Cdata&kind=login_failed&from=2026-11-01&limit=50')
    expect(chip('security').getAttribute('aria-pressed')).toBe('true')
    expect(chip('admin').getAttribute('aria-pressed')).toBe('false')
    expect(q('[data-chip="kind"]')!.textContent).toContain(tsec.audit.kinds.login_failed)
    // Days of its own make the range custom: the two dates show, and say what the address says.
    expect(q<HTMLButtonElement>('[data-range="custom"]')!.getAttribute('aria-pressed')).toBe('true')
    expect(q<HTMLInputElement>('#audit-from')!.value).toBe('2026-11-01')
    // The CSV is the same filter, by link.
    expect(q<HTMLAnchorElement>('[data-slot="audit-download"]')!.getAttribute('href')).toBe(
      '/api/admin/audit/download?category=security%2Cdata&kind=login_failed&from=2026-11-01',
    )
    expect(q('[data-slot="audit-download-note"]')!.textContent).toMatch(/10 万|100,000/)
  })

  it('toggles a category, narrows by action from the kinds of those categories, and clears', async () => {
    await open('/admin/audit')
    expect(chip('').getAttribute('aria-pressed')).toBe('true')
    await click(chip('admin'))
    await settle(() => lastList().includes('category=admin'), 'the category')
    expect(chip('admin').getAttribute('aria-pressed')).toBe('true')
    await click(chip('data'))
    await settle(() => lastList().includes('category=admin%2Cdata'), 'two categories')
    // The actions offered are those of the chosen categories.
    await click(q('[data-chip="kind"] button'))
    await settle(() => document.querySelector('[role="menuitemradio"]') !== null, 'the action menu')
    const offered = [...document.querySelectorAll('[role="menuitemradio"]')].map((i) => i.textContent)
    expect(offered).toContain(tsec.audit.kinds.space_deleted)
    expect(offered).not.toContain(tsec.audit.kinds.login)
    // Grouped under the categories' headings, in the registry's order.
    const groups = [...document.querySelectorAll('[data-slot="dropdown-menu-label"]')].map((g) => g.textContent)
    expect(groups).toEqual([tsec.audit.categories.admin, tsec.audit.categories.data])
    document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    await settle(() => document.querySelector('[role="menuitemradio"]') === null, 'the menu closing')
    await chooseChip('kind', tsec.audit.kinds.space_deleted)
    await settle(() => lastList().includes('kind=space_deleted'), 'the action')
    const clear = [...document.querySelectorAll('button')].find((b) => b.textContent?.trim() === tc.chips.clearAll)!
    await click(clear)
    // The unfiltered page is in the cache, so nothing is asked again: the controls show it.
    await settle(() => chip('').getAttribute('aria-pressed') === 'true', 'cleared')
    expect(q('[data-chip="kind"]')!.hasAttribute('data-set')).toBe(false)
  })

  it('says that an optional category is off, and where it is switched', async () => {
    await open('/admin/audit')
    await settle(() => chip('reads').hasAttribute('data-off'), 'the registry')
    expect(chip('reads').textContent).toContain(tsec.audit.categoryOff)
    expect(chip('reads').getAttribute('title')).toBe(tsec.audit.categoryOffHint('audit.reads'))
    expect(chip('signins').hasAttribute('data-off')).toBe(false)
    expect(chip('security').hasAttribute('data-off')).toBe(false)
  })
})

describe('purging the audit log by hand', () => {
  const dialog = () => q('[data-slot="audit-purge-dialog"]')
  const countText = () => q('[data-slot="audit-purge-count"]')?.textContent ?? ''
  const posts = () => m!.requests.filter((r) => r.method === 'POST' && r.url.startsWith('/api/admin/audit/purge'))
  const button = (text: string) =>
    [...document.querySelectorAll('[data-slot="audit-purge-dialog"] button')].find(
      (b) => b.textContent?.trim() === text,
    )

  // Purging is in the "⋯" menu of the page header, not among the everyday controls.
  const openPurge = async () => {
    expect(q('[data-slot="audit-purge-open"]')).toBeNull()
    await click(q(`button[aria-label="${tsec.audit.moreActions}"]`))
    await settle(() => q('[data-slot="audit-purge-open"]') !== null, 'the menu')
    await click(q('[data-slot="audit-purge-open"]'))
  }

  it('counts with a dry run, says what will go, and deletes only when confirmed', async () => {
    await open('/admin/audit')
    await openPurge()
    await settle(() => dialog() !== null && countText().includes('5'), 'the count of every row')
    // Nothing was deleted by looking: only a dry run was asked, and the button names the number.
    expect(posts().map((r) => r.url)).toEqual(['/api/admin/audit/purge?dry_run=true'])
    expect(button(tsec.audit.purge.confirm(5))).toBeDefined()
    await type(dialog()!.querySelector('select')!, 'security')
    await settle(
      () => countText() === tsec.audit.purge.will(2, tsec.audit.categories.security, ''),
      'the security count',
    )
    expect(button(tsec.audit.purge.confirm(2))).toBeDefined()
    await click(button(tsec.audit.purge.confirm(2)))
    // The purge is a job: the dialog follows it and says what it did, then closes on request.
    await settle(
      () => q('[data-slot="audit-purge-result"]')?.textContent === tsec.audit.purge.done(2),
      'the result of the job',
    )
    await click(button(tsec.audit.purge.close))
    await settle(() => dialog() === null, 'the dialog closing')
    const real = posts().filter((r) => !r.url.includes('dry_run'))
    expect(real).toHaveLength(1)
    expect(JSON.parse(real[0].body!)).toEqual({ category: 'security' })
    // The log is read again and shows the one record of the purge.
    await settle(
      () => q('[data-slot="audit-rows"]')?.textContent?.includes(tsec.audit.kinds.audit_purged) === true,
      'the record',
    )
  })

  it('does not delete when cancelled', async () => {
    await open('/admin/audit')
    await openPurge()
    await settle(() => countText().includes('5'), 'the count')
    await click(button(tsec.audit.purge.cancel))
    await settle(() => dialog() === null, 'the dialog closing')
    expect(posts().filter((r) => !r.url.includes('dry_run'))).toHaveLength(0)
  })
})

describe('the table of the audit log', () => {
  const tr = () => [...document.querySelectorAll<HTMLElement>('tr[data-audit]')]

  it('is a table with a heading for each day, human labels, and names rather than identifiers', async () => {
    await open('/admin/audit')
    await settle(() => tr().length === 5, 'the rows')
    const heads = [...document.querySelectorAll('thead th')].map((h) => h.textContent)
    expect(heads).toEqual(Object.values(tsec.audit.columns))
    // The rows are under day headings (a header cell that spans the table).
    expect(document.querySelectorAll('tbody[data-day] th[scope="colgroup"]').length).toBeGreaterThan(0)
    const login = tr().find((r) => r.dataset.category === 'signins')!
    expect(login.textContent).toContain(tsec.audit.kinds.login)
    expect(login.textContent).toContain(tsec.audit.categories.signins)
    // The raw event key and the raw identifiers are not in the row.
    expect(login.textContent).not.toContain('login')
    expect(
      tr()
        .map((r) => r.textContent)
        .join(' '),
    ).not.toMatch(/A0DEMO|01F/)
    // The row's own words: who (by name), what and to whom.
    expect(login.textContent).toContain('admin')
  })

  it('is in the console column, which uses the room of a wide window', async () => {
    await open('/admin/audit')
    expect(document.querySelector('main')!.className).toContain(ADMIN_MAX)
  })

  it('opens a drawer with every field, the detail as JSON and the identifiers, and narrows to its actor or target', async () => {
    await open('/admin/audit')
    await settle(() => tr().length === 5, 'the rows')
    const row = tr().find((r) => r.dataset.category === 'signins')!
    await click(row)
    await settle(() => q('[data-slot="audit-drawer"]') !== null, 'the drawer')
    const drawer = q('[data-slot="audit-drawer"]')!
    expect(drawer.getAttribute('role')).toBe('dialog')
    expect(drawer.textContent).toContain(tsec.audit.drawer.key)
    expect(q('[data-slot="audit-drawer-json"]')!.textContent).toContain('password')
    // The identifiers are there, each with a button that copies it.
    const ids = q('[data-slot="audit-drawer-ids"]')!
    expect(ids.querySelectorAll('code')).toHaveLength(2)
    expect(
      ids.querySelector(`button[aria-label="${tsec.audit.drawer.copy(tsec.audit.drawer.targetId)}"]`),
    ).not.toBeNull()
    await click(q('[data-slot="audit-only-target"]'))
    await settle(() => /[?&]user=/.test(lastList()), 'the log narrowed to the target')
    await settle(() => q('[data-slot="audit-drawer"]') === null, 'the drawer closing')
    expect(q('[data-chip="user"]')!.hasAttribute('data-set')).toBe(true)
  })

  it('narrows by time with presets that send a time, and Custom keeps the days they set', async () => {
    await open('/admin/audit')
    expect(q('#audit-from')).toBeNull()
    await click(q('[data-range="d7"]'))
    // A time (RFC 3339), not a day: a bare day is UTC midnight to the server, which is not "the last 7 days".
    await settle(() => /[?&]from=\d{4}-\d{2}-\d{2}T\d{2}%3A\d{2}%3A\d{2}Z/.test(lastList()), 'the seven days')
    expect(lastList()).not.toContain('to=')
    expect(q('[data-range="d7"]')!.getAttribute('aria-pressed')).toBe('true')
    // Custom keeps what is set, and shows the day of it.
    const sent = lastList()
    await click(q('[data-range="custom"]'))
    await settle(() => q('#audit-from') !== null, 'the dates')
    expect(q<HTMLInputElement>('#audit-from')!.value).toMatch(/^\d{4}-\d{2}-\d{2}$/)
    expect(q('[data-range="d7"]')!.getAttribute('aria-pressed')).toBe('false')
    expect(q('[data-range="custom"]')!.getAttribute('aria-pressed')).toBe('true')
    expect(q('[data-slot="audit-custom-hint"]')!.textContent).toBe(tsec.audit.customHint)
    expect(lastList()).toBe(sent)
    // Pressing Custom again does not throw the days away.
    await click(q('[data-range="custom"]'))
    expect(q<HTMLInputElement>('#audit-from')!.value).toMatch(/^\d{4}-\d{2}-\d{2}$/)
  })

  it('a preset named in the address starts again from now, however old the time in it is', async () => {
    await open('/admin/audit?range=24h&from=2026-01-01T00:00:00Z')
    await settle(() => !lastList().includes('from=2026-01-01'), 'the preset restarted from now')
    const from = new URLSearchParams(lastList().split('?')[1]).get('from')!
    expect(Math.abs(Date.now() - 86_400_000 - Date.parse(from))).toBeLessThan(120_000)
    expect(q('[data-range="h24"]')!.getAttribute('aria-pressed')).toBe('true')
    expect(q('[data-range="custom"]')!.getAttribute('aria-pressed')).toBe('false')
    expect(q('#audit-from')).toBeNull()
  })

  it('a deep link with its own days opens on Custom with them', async () => {
    await open('/admin/audit?from=2026-11-01&to=2026-11-09')
    expect(q('[data-range="custom"]')!.getAttribute('aria-pressed')).toBe('true')
    expect(q<HTMLInputElement>('#audit-to')!.value).toBe('2026-11-09')
  })

  it('reads the actor only from an actor id, never from the person the row is about', async () => {
    await open('/admin/audit', (d) => {
      const base = { capacity: null, ip: '', detail: {}, category: 'security' as const, sensitive: false }
      d.admin.audit.push(
        {
          ...base,
          id: 'AX1',
          at: new Date().toISOString(),
          kind: 'login_failed',
          actor: null,
          user: null,
          username: 'alice',
        },
        {
          ...base,
          id: 'AX2',
          at: new Date().toISOString(),
          kind: 'view_as_started',
          sensitive: true,
          actor: '01HXYZABCDEFGH',
          user: null,
          username: '',
        },
      )
    })
    await settle(() => tr().length === 7, 'the rows')
    const refused = tr().find((r) => r.dataset.audit === 'AX1')!
    const actor = refused.querySelector<HTMLElement>('[data-actor]')!
    expect(actor.dataset.actor).toBe('none')
    expect(actor.textContent).toBe('—')
    expect(actor.getAttribute('title')).toBe(tsec.audit.noActor)
    // alice is who was typed: the target.
    expect(refused.textContent).toContain('alice')
    expect(refused.querySelector('td:nth-of-type(3)')!.textContent).toContain('alice')
    // A refused sign-in is a security event (warning), not a sensitive action.
    expect(refused.dataset.tone).toBe('warning')
    expect(refused.textContent).toContain(tsec.audit.toneWarning)
    expect(refused.textContent).not.toContain(tsec.audit.toneDanger)
    // An actor nobody names is its short id, in mono, with the whole id as the tooltip: never a role.
    const unknown = tr().find((r) => r.dataset.audit === 'AX2')!
    const who = unknown.querySelector<HTMLElement>('[data-actor]')!
    expect(who.textContent).toBe('01HXYZAB')
    expect(who.getAttribute('title')).toBe('01HXYZABCDEFGH')
    expect(who.className).toContain('font-mono')
    expect(unknown.dataset.tone).toBe('danger')
    expect(unknown.textContent).toContain(tsec.audit.toneDanger)
  })

  it("takes the danger tone from the row's own flag, not from its kind", async () => {
    await open('/admin/audit', (d) => {
      const base = { category: 'admin' as const, capacity: null, actor: null, user: null, username: '', ip: '' }
      const at = new Date().toISOString()
      d.admin.audit.push(
        { ...base, id: 'AS1', at, kind: 'setting_changed', sensitive: true, detail: { key: 'signin.mode' } },
        { ...base, id: 'AS2', at, kind: 'setting_changed', sensitive: false, detail: { key: 'audit.reads' } },
        // A kind the registry always flags, on a row written without the flag: the row decides.
        { ...base, id: 'AS3', at, kind: 'space_viewed', sensitive: false, detail: {} },
      )
    })
    await settle(() => tr().some((r) => r.dataset.audit === 'AS3'), 'the rows')
    const tone = (id: string) => tr().find((r) => r.dataset.audit === id)!.dataset.tone
    expect(tone('AS1')).toBe('danger')
    expect(tone('AS2')).toBe('neutral')
    expect(tone('AS3')).toBe('neutral')
  })

  it('shows the short id of a target nobody has a name for, with a copy button', async () => {
    await open('/admin/audit', (d) => {
      d.admin.audit.push({
        id: 'AX3',
        at: new Date().toISOString(),
        kind: 'user_changed',
        category: 'admin',
        capacity: null,
        actor: null,
        user: '01JTARGETIDLONG',
        username: '',
        ip: '',
        sensitive: false,
        detail: {},
      })
    })
    await settle(() => tr().some((r) => r.dataset.audit === 'AX3'), 'the row')
    await click(tr().find((r) => r.dataset.audit === 'AX3'))
    await settle(() => q('[data-slot="audit-drawer"]') !== null, 'the drawer')
    const drawer = q('[data-slot="audit-drawer"]')!
    expect(drawer.textContent).not.toContain(tsec.audit.noPerson)
    expect(drawer.querySelector('code[title="01JTARGETIDLONG"]')!.textContent).toBe('01JTARGE')
    expect(
      drawer.querySelectorAll(`button[aria-label="${tsec.audit.drawer.copy(tsec.audit.drawer.targetId)}"]`).length,
    ).toBeGreaterThan(1)
  })

  it('keeps the header\'s "⋯" on the title row: the title takes the room and the actions sit at the right', async () => {
    await open('/admin/audit')
    const row = q('[data-slot="admin-page-title-row"]')!
    expect(row.className).toContain(ADMIN_HEADER_ROW)
    expect(row.contains(q('[data-slot="admin-page-actions"]'))).toBe(true)
    expect(q('[data-slot="admin-page-actions"]')!.className).toContain('ml-auto')
  })
})
