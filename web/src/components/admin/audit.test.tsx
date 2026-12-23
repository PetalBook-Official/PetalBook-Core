// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { Route, Routes } from 'react-router'
import { SidebarProvider } from '@/components/ui/sidebar'
import { ADMIN_MAX } from '@/components/layout/frames'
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
const toolbar = () => q('[data-slot="list-toolbar"]')!
const tools = () => q('[data-slot="list-tools"]')!
const categoryChip = () => q('[data-chip="category"]')!
const moreMenu = () => q<HTMLButtonElement>(`button[aria-label="${tsec.audit.moreActions}"]`)!
// Opens the "..." menu of the toolbar and waits for its items.
async function openMore() {
  await click(moreMenu())
  await settle(() => q('[role="menu"] [role="menuitem"]') !== null, 'the menu')
}
const listCalls = () => m!.requests.filter((r) => r.method === 'GET' && r.url.startsWith('/api/admin/audit?'))
const lastList = () => listCalls().at(-1)?.url ?? ''

async function open(
  path: string,
  scene?: (d: FixtureData) => void,
  delay?: (method: string, url: string) => number | Promise<unknown>,
) {
  m = await mount(routes, {
    delay,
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
    const toggle = () => q<HTMLButtonElement>('[data-chip="sensitive"] button')!
    expect(toggle().getAttribute('aria-pressed')).toBe('true')
    await click(toggle())
    await settle(() => !lastList().includes('sensitive=1'), 'the log without the filter')
    expect(toggle().getAttribute('aria-pressed')).toBe('false')
    // On again: the answer of the first visit is still fresh, so the chip is what shows it.
    await click(toggle())
    await settle(() => toggle().getAttribute('aria-pressed') === 'true', 'the filter again')
  })

  it('asks for what the address says, and a link reproduces the view', async () => {
    await open('/admin/audit?category=security,data&kind=login_failed&from=2026-11-01')
    expect(lastList()).toBe('/api/admin/audit?category=security%2Cdata&kind=login_failed&from=2026-11-01&limit=50')
    // Two categories in the address: the one chip says both, and can clear them.
    expect(categoryChip().hasAttribute('data-set')).toBe(true)
    expect(categoryChip().textContent).toContain(tsec.audit.categories.security)
    expect(categoryChip().textContent).toContain(tsec.audit.categories.data)
    expect(q('[data-chip="kind"]')!.textContent).toContain(tsec.audit.kinds.login_failed)
    // Days of its own make the range custom: the two dates show, and say what the address says.
    expect(q<HTMLButtonElement>('[data-range="custom"]')!.getAttribute('aria-pressed')).toBe('true')
    expect(q<HTMLInputElement>('#audit-from')!.value).toBe('2026-11-01')
    // The CSV is the same filter, by link, in the "..." menu.
    await openMore()
    expect(q<HTMLAnchorElement>('[data-slot="audit-download"]')!.getAttribute('href')).toBe(
      '/api/admin/audit/download?category=security%2Cdata&kind=login_failed&from=2026-11-01',
    )
  })

  it('filters by category with one chip, narrows by action from the kinds of that category, and clears', async () => {
    await open('/admin/audit')
    // The category is a chip like the others, not a row of buttons of its own.
    expect(q('[data-slot="audit-categories"]')).toBeNull()
    expect(categoryChip().hasAttribute('data-set')).toBe(false)
    expect(categoryChip().textContent).toContain(tsec.audit.category)
    await chooseChip('category', tsec.audit.categories.admin)
    await settle(() => lastList().includes('category=admin'), 'the category')
    expect(categoryChip().hasAttribute('data-set')).toBe(true)
    expect(categoryChip().textContent).toContain(tsec.audit.categories.admin)
    // The actions offered are those of the chosen category.
    await click(q('[data-chip="kind"] button'))
    await settle(() => document.querySelector('[role="menuitemradio"]') !== null, 'the action menu')
    const offered = [...document.querySelectorAll('[role="menuitemradio"]')].map((i) => i.textContent)
    expect(offered).toContain(tsec.audit.kinds.setting_changed)
    expect(offered).not.toContain(tsec.audit.kinds.login)
    // Grouped under the category's heading.
    const groups = [...document.querySelectorAll('[data-slot="dropdown-menu-label"]')].map((g) => g.textContent)
    expect(groups).toEqual([tsec.audit.categories.admin])
    document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    await settle(() => document.querySelector('[role="menuitemradio"]') === null, 'the menu closing')
    await chooseChip('kind', tsec.audit.kinds.setting_changed)
    await settle(() => lastList().includes('kind=setting_changed'), 'the action')
    // Another category from the same menu replaces the first; every set chip has its own x.
    await chooseChip('category', tsec.audit.categories.data)
    await settle(() => lastList().includes('category=data'), 'the other category')
    expect(lastList()).not.toContain('category=admin')
    await click(q(`[data-chip="category"] button[aria-label="${tc.chips.clear(tsec.audit.category)}"]`))
    await settle(() => !lastList().includes('category='), 'the category cleared by its x')
    expect(categoryChip().hasAttribute('data-set')).toBe(false)
    // "Clear filters" takes the rest away.
    const clear = [...document.querySelectorAll('button')].find((b) => b.textContent?.trim() === tc.chips.clearAll)!
    await click(clear)
    await settle(() => !q('[data-chip="kind"]')!.hasAttribute('data-set'), 'cleared')
    expect(categoryChip().hasAttribute('data-set')).toBe(false)
  })

  it('has Refresh in the "..." menu while the line is too short for it beside the times', async () => {
    // Each text 50 px, each button 36 px: 36 + 36 + 4 texts with their padding do not go into 260 px, and do into 400.
    let bar = 260
    let resized = () => {}
    vi.stubGlobal(
      'ResizeObserver',
      class {
        told: () => void
        constructor(told: () => void) {
          this.told = told
        }
        observe(el: Element) {
          if (el.matches('[data-slot="audit-range"]')) {
            resized = this.told
            queueMicrotask(this.told)
          }
        }
        unobserve() {}
        disconnect() {}
      },
    )
    vi.spyOn(HTMLElement.prototype, 'scrollWidth', 'get').mockReturnValue(50)
    vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(36)
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(() => bar)
    try {
      await open('/admin/audit')
      const button = () => tools().querySelector(`button[aria-label="${tsec.audit.refresh}"]`)
      await settle(() => button() === null, 'the short toolbar')
      await openMore()
      const before = listCalls().length
      await click(q('[data-slot="audit-refresh"]')!)
      await settle(() => listCalls().length > before, 'the list asked for again')
      bar = 600
      resized()
      await settle(() => button() !== null, 'the button again')
      await openMore()
      expect(q('[data-slot="audit-refresh"]')).toBeNull()
    } finally {
      vi.restoreAllMocks()
    }
  })

  it('has one toolbar row: search-less chips at the left, the range, refresh and the "..." menu at the right', async () => {
    await open('/admin/audit')
    expect(document.querySelectorAll('[data-slot="list-toolbar"]')).toHaveLength(1)
    const chips = [...toolbar().querySelectorAll('[data-slot="filter-chip"]')].map((c) => c.getAttribute('data-chip'))
    expect(chips).toEqual(['category', 'sensitive', 'kind', 'user', 'actor'])
    // The right end: the time range, refresh, "..." and nothing else (the CSV and the help are inside the menu).
    expect(tools().contains(q('[data-slot="audit-range"]'))).toBe(true)
    expect(tools().querySelector(`button[aria-label="${tsec.audit.refresh}"]`)).not.toBeNull()
    expect(tools().contains(moreMenu())).toBe(true)
    expect(toolbar().querySelector('[data-slot="audit-download"]')).toBeNull()
    expect(toolbar().querySelector('[data-slot="help-popover"]')).toBeNull()
    // No separate row of categories, and nothing about categories not being recorded on the page itself.
    expect(q('[data-slot="audit-categories"]')).toBeNull()
    expect(q('[data-slot="audit-log"]')!.textContent).not.toContain(tsec.audit.categoryOff)
    // Every control of the row is 32px with a pointer (36px on touch), like the chips beside it.
    for (const el of [
      moreMenu(),
      tools().querySelector(`button[aria-label="${tsec.audit.refresh}"]`)!,
      q('[data-slot="audit-range"]')!,
    ])
      expect(el.className, el.getAttribute('aria-label') ?? el.textContent ?? '').toMatch(/\bh-8\b|\bsize-8\b/)
    // The "..." menu: the CSV, the help, and (the site's) purging.
    await openMore()
    expect(q('[data-slot="audit-download"]')).not.toBeNull()
    expect(q('[data-slot="audit-help-open"]')).not.toBeNull()
    expect(q('[data-slot="audit-purge-open"]')).not.toBeNull()
  })

  it('shows a skeleton of the table while the rows load, and no empty message before they arrive', async () => {
    let release!: () => void
    const held = new Promise<void>((r) => (release = r))
    await open('/admin/audit', undefined, (_method, url) => (url.startsWith('/api/admin/audit?') ? held : 0))
    await settle(() => q('[data-slot="audit-skeleton"]') !== null, 'the skeleton')
    expect(q('[data-slot="audit-skeleton"]')!.getAttribute('aria-busy')).toBe('true')
    expect(q('[data-slot="audit-log"]')!.textContent).not.toContain(tsec.audit.empty)
    expect(q('[data-slot="audit-log"]')!.textContent).not.toContain(tsec.audit.emptyFiltered)
    expect(q('[data-slot="audit-rows"]')).toBeNull()
    // The toolbar is already there, in its place.
    expect(q('[data-chip="category"]')).not.toBeNull()
    release()
    await settle(() => document.querySelectorAll('tr[data-audit]').length === 5, 'the rows')
    expect(q('[data-slot="audit-skeleton"]')).toBeNull()
  })

  it('has the header and the rows of the data tables: 36px header (40 on touch), muted small type, 10px-padded cells', async () => {
    await open('/admin/audit')
    await settle(() => document.querySelectorAll('tr[data-audit]').length === 5, 'the rows')
    const head = q('[data-slot="audit-rows"] thead')!
    expect(head.className).toContain('bg-muted/40')
    expect(head.className).toContain('text-xs')
    expect(head.className).toContain('text-muted-foreground')
    const hr = head.querySelector('tr')!
    expect(hr.className).toMatch(/\bh-9\b/)
    expect(hr.className).toContain('pointer-coarse:h-10')
    for (const th of head.querySelectorAll('th')) expect(th.className).toContain('font-medium')
    expect(document.querySelector('tr[data-audit] td')!.className).toContain('py-2.5')
  })

  it('lists the categories that are not recorded in the help, in the "..." menu, with the setting that switches each on', async () => {
    await open('/admin/audit')
    expect(q('[data-slot="audit-help"]')).toBeNull()
    await openMore()
    await click(q('[data-slot="audit-help-open"]'))
    await settle(() => q('[data-slot="audit-help"]') !== null, 'the help')
    const help = q('[data-slot="audit-help"]')!
    expect(help.getAttribute('role')).toBe('dialog')
    expect(help.textContent).toContain(tsec.audit.help)
    await settle(() => help.querySelector('[data-slot="audit-unrecorded"] li') !== null, 'the registry')
    const items = [...help.querySelectorAll('[data-slot="audit-unrecorded"] li')]
    // Reads, downloads and API calls are off by default; sign-ins and the core ones are on.
    expect(items.map((i) => i.getAttribute('data-category'))).toEqual(['reads', 'downloads', 'api'])
    expect(items[0].textContent).toContain(tsec.audit.categories.reads)
    expect(items[0].textContent).toContain('audit.reads')
    // The cap of the CSV is told here, not under the table.
    expect(help.querySelector('[data-slot="audit-download-note"]')!.textContent).toMatch(/10 万|100,000/)
    expect(help.textContent).not.toContain(`${tsec.audit.categories.security}${tsec.audit.categoryOffHint('')}`)
  })

  describe('purging the audit log by hand', () => {
    const dialog = () => q('[data-slot="audit-purge-dialog"]')
    const countText = () => q('[data-slot="audit-purge-count"]')?.textContent ?? ''
    const posts = () => m!.requests.filter((r) => r.method === 'POST' && r.url.startsWith('/api/admin/audit/purge'))
    const button = (text: string) =>
      [...document.querySelectorAll('[data-slot="audit-purge-dialog"] button')].find(
        (b) => b.textContent?.trim() === text,
      )

    // Purging is in the "⋯" menu of the toolbar, not among the everyday controls.
    const openPurge = async () => {
      expect(q('[data-slot="audit-purge-open"]')).toBeNull()
      await openMore()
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

    it('does not delete when canceled', async () => {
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
      expect(document.querySelector('[data-slot="admin-main"]')!.className).toContain(ADMIN_MAX)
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

    it('names the client a sign-in came from', async () => {
      await open('/admin/audit', (d) => {
        for (const r of d.admin.audit)
          if (r.kind === 'login') r.detail = { ...r.detail, client: 'desktop.windows', clientVersion: '1.2.0' }
      })
      await settle(() => tr().length === 5, 'the rows')
      await click(tr().find((r) => r.dataset.category === 'signins')!)
      await settle(() => q('[data-slot="audit-drawer"]') !== null, 'the drawer')
      expect(q('[data-slot="audit-client"]')!.textContent).toContain('PetalBook for Windows 1.2.0')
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

    it('reads the actor only from an actor id, except on sign-in rows, where the person signing in is the actor', async () => {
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
          // Some other kind with a username: that is who it was done to, never who did it.
          {
            ...base,
            id: 'AX4',
            at: new Date().toISOString(),
            kind: 'user_changed',
            actor: null,
            user: 'U9',
            username: 'carol',
          },
        )
      })
      await settle(() => tr().length === 8, 'the rows')
      // A refused sign-in: the name that was typed is the actor, and says so.
      const refused = tr().find((r) => r.dataset.audit === 'AX1')!
      const actor = refused.querySelector<HTMLElement>('[data-actor]')!
      expect(actor.dataset.actor).toBe('typed')
      expect(actor.textContent).toBe('alice')
      expect(actor.getAttribute('title')).toBe(tsec.audit.typedName)
      // It is not repeated as the object.
      expect(refused.querySelector('td:nth-of-type(3)')!.textContent).toBe('—')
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
      // Another kind: the username is the object, and there is no actor.
      const changed = tr().find((r) => r.dataset.audit === 'AX4')!
      expect(changed.querySelector<HTMLElement>('[data-actor]')!.dataset.actor).toBe('none')
      expect(changed.querySelector('td:nth-of-type(3)')!.textContent).toBe('carol')
    })

    it('names the person on a sign-in row, which the server writes with the account and no actor', async () => {
      await open('/admin/audit')
      await settle(() => tr().length === 5, 'the rows')
      const login = tr().find((r) => r.dataset.category === 'signins')!
      const who = login.querySelector<HTMLElement>('[data-actor]')!
      expect(who.dataset.actor).toBe('name')
      expect(who.textContent).toBe('admin')
      await click(login)
      await settle(() => q('[data-slot="audit-drawer"]') !== null, 'the drawer')
      expect(q('[data-slot="audit-drawer"] dl')!.textContent).toContain('admin')
    })

    it('names the organization on a "manage as" row, from the organizations the page can list, and links it', async () => {
      const tenantId = '01JACMEORG0001'
      await open('/admin/audit', (d) => {
        d.admin.tenants.push({ ...d.admin.tenants[0], id: tenantId, slug: 'acme', name: 'Acme', default: false })
        d.admin.audit.push({
          id: 'AM1',
          at: new Date().toISOString(),
          kind: 'tenant_console_opened',
          category: 'admin',
          capacity: 'site_admin',
          actor: d.admin.audit[0].user,
          user: null,
          username: '',
          ip: '',
          sensitive: false,
          detail: { tenant: tenantId },
        })
      })
      await settle(() => tr().some((r) => r.dataset.audit === 'AM1'), 'the row')
      const row = tr().find((r) => r.dataset.audit === 'AM1')!
      await settle(() => row.querySelector('td:nth-of-type(3) a') !== null, 'the organization by name')
      const link = row.querySelector<HTMLAnchorElement>('td:nth-of-type(3) a')!
      expect(link.textContent).toBe('Acme')
      expect(link.getAttribute('href')).toBe(`/admin/tenants/${tenantId}`)
      // The raw id is not what the row says.
      expect(row.textContent).not.toContain(tenantId)
      // Following it does not open the drawer as well.
      await click(link)
      expect(q('[data-slot="audit-drawer"]')).toBeNull()
    })

    it('says the short id of an organization it has no name for', async () => {
      await open('/admin/audit', (d) => {
        d.admin.audit.push({
          id: 'AM2',
          at: new Date().toISOString(),
          kind: 'tenant_console_opened',
          category: 'admin',
          capacity: 'site_admin',
          actor: null,
          user: null,
          username: '',
          ip: '',
          sensitive: false,
          detail: { tenant: '01JUNKNOWNORGANIZATION' },
        })
      })
      await settle(() => tr().some((r) => r.dataset.audit === 'AM2'), 'the row')
      const cell = tr()
        .find((r) => r.dataset.audit === 'AM2')!
        .querySelector('td:nth-of-type(3)')!
      expect(cell.textContent).toBe('01JUNKNO')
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

    it('has one "..." on the page: the toolbar\'s, not another in the page header', async () => {
      await open('/admin/audit')
      expect(document.querySelectorAll(`button[aria-label="${tsec.audit.moreActions}"]`)).toHaveLength(1)
      expect(q('[data-slot="admin-page-actions"]')?.querySelector('button') ?? null).toBeNull()
    })
  })
})
