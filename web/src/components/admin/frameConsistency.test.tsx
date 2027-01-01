// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { Route, Routes } from 'react-router'
import type { ConsoleScope } from '@/api/types'
import type { FixtureData } from '@/api/fixtures/data/model'
import { Button } from '@/components/ui/button'
import { SidebarProvider } from '@/components/ui/sidebar'
import { ADMIN_HEADER_LINE, ADMIN_HEADER_ROW, ADMIN_MAX, ADMIN_READABLE } from '@/components/layout/frames'
import { tc } from '@/i18n/console'
import { tt } from '@/i18n/tenants'
import { click, installDomShims, locationText, mount, press, settle, type, type FxMounted } from '@/testing/harness'
import { addTenant, tenancyOn } from '@/testing/adminScene'
import type { ReactNode } from 'react'
import { AdminGate } from './AdminGate'
import { AdminPageHeader } from './AdminPageHeader'
import { NAV } from './adminNav'
import { GROUP_IDS } from './settings/categories'

// What every page of the console shares: one header of a fixed shape (so the tabs stand at the same height), one column
// (so the title, the tabs and the edges line up), the switcher in the whole site as in an organization, and the bar that
// says the console acts beyond the person's own rights only where it does.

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

const ids: Record<string, string> = {}
// Holds back the switcher's first organizations (the request with no text) until the test ends.
const holdFill = (_method: string, url: string) => (url === '/api/admin/tenants?limit=8' ? Infinity : 0)

async function open(
  path: (id: Record<string, string>) => string,
  scene: (d: FixtureData) => void = () => {},
  delay?: (method: string, url: string) => number | Promise<unknown>,
) {
  await m?.unmount()
  m = await mount(routes, {
    signIn: true,
    delay,
    fixtures: {
      mode: 'accounts',
      empty: true,
      data: (d) => {
        tenancyOn(d)
        ids.acme = addTenant(d, 'acme', 'Acme').id
        ids.beta = addTenant(d, 'beta', 'Beta Labs').id
        scene(d)
      },
    },
    entries: () => [path(ids)],
  })
}
const q = (sel: string) => document.querySelector<HTMLElement>(sel)
const banner = () => q('[data-slot="scope-banner"]')
const trigger = () => q('[data-slot="scope-side"] [data-slot="popover-trigger"]')
const options = () => [...document.querySelectorAll<HTMLElement>('[data-slot="scope-panel"] [role="option"]')]
const names = () => options().map((o) => o.querySelector('[data-slot="scope-name"]')!.textContent)
const field = () => q('[data-slot="scope-panel"] [role="combobox"]') as HTMLInputElement | null

describe('the header of an administration page', () => {
  const pages = [
    '/admin/tenants/tenants',
    '/admin/tenants/plans',
    '/admin/tenants/domains',
    '/admin/storage/usage',
    '/admin/security/signin',
    '/admin/users/all',
    '/admin/settings',
  ]
  it('has one shape on every page, with an action or without and with a line of help or without', async () => {
    const shapes = new Set<string>()
    for (const path of pages) {
      await open(() => path)
      await settle(
        () => q('[data-slot="admin-page-header"]') !== null && q('[data-slot="page-description"]') !== null,
        path,
      )
      const row = q('[data-slot="admin-page-title-row"]')!
      const line = q('[data-slot="page-description"]')!
      // The title's row is the same height whatever it holds, and the line under it is a slot that is always there.
      expect(row.className, path).toContain(ADMIN_HEADER_ROW)
      expect(line.className, path).toContain(ADMIN_HEADER_LINE)
      expect(line.className, path).toContain('truncate')
      // The tab strip follows the header directly.
      expect(q('[data-slot="admin-page-header"]')!.nextElementSibling?.tagName, path).toBe('NAV')
      shapes.add(`${row.className}|${line.className}|${q('[data-slot="admin-page-header"]')!.className}`)
      await m!.unmount()
      m = undefined
    }
    expect(shapes.size).toBe(1)
  })

  it('keeps the action in the title row, so it does not make the row taller', async () => {
    await open(() => '/admin/tenants/plans')
    await settle(() => q('[data-slot="admin-page-actions"]')?.textContent === tt.plans.create, 'the action')
    expect(q('[data-slot="admin-page-title-row"]')!.contains(q('[data-slot="admin-page-actions"]'))).toBe(true)
    expect(q('[data-slot="admin-page-title-row"]')!.className).toContain(ADMIN_HEADER_ROW)
  })

  it('has a line of help for every page of the console, in both languages', () => {
    const missing: string[] = []
    for (const s of NAV)
      for (const t of s.tabs) {
        const key =
          s.key === 'settings' && (GROUP_IDS as readonly string[]).includes(t.key)
            ? 'settings/settings'
            : `${s.key}/${t.key}`
        if (!(tc.pageHelp as Record<string, string>)[key]) missing.push(key)
      }
    expect(missing).toEqual([])
  })
})

describe('the header component', () => {
  const tokens = (el: Element | null) => (el?.getAttribute('class') ?? '').split(/\s+/)
  const draw = async (props: { title: string; description?: string; actions?: ReactNode; leading?: ReactNode }) => {
    const { createRoot } = await import('react-dom/client')
    const { act } = await import('react')
    const host = document.createElement('div')
    document.body.appendChild(host)
    const root = createRoot(host)
    act(() => root.render(<AdminPageHeader {...props} />))
    return {
      host,
      done: () => {
        act(() => root.unmount())
        host.remove()
      },
    }
  }
  it('is one structure with an action or without, and with a line of help or with an empty one', async () => {
    const forms = [
      { title: 'T' },
      { title: 'T', description: 'A line.' },
      { title: 'T', actions: <button type="button">Go</button> },
      { title: 'T', description: 'A line.', actions: <button type="button">Go</button> },
    ]
    const shapes = new Set<string>()
    for (const f of forms) {
      const d = await draw(f)
      const row = d.host.querySelector('[data-slot="admin-page-title-row"]')
      const line = d.host.querySelector('[data-slot="page-description"]')
      // The row has a least height and no height (Firefox would not grow it for large text), and the slot of the line is
      // there with no text in it.
      expect(tokens(row)).toContain('min-h-10')
      expect(tokens(row).filter((c) => /^(?:[\w-]+:)*h-/.test(c))).toEqual([])
      expect(line).not.toBeNull()
      // A phone reserves two lines (the text wraps and is cut at two), a tablet and a desktop one.
      expect(tokens(line)).toEqual(expect.arrayContaining(['h-10', 'md:h-5', 'line-clamp-2', 'md:truncate']))
      // (With neither a line nor an action the title is the phone's bar's alone.)
      shapes.add(
        `${row!.className}|${line!.className}|${d.host.querySelector('header')!.className.replace('phone:sr-only', '').replace(/ +/g, ' ')}`,
      )
      d.done()
    }
    expect(shapes.size).toBe(1)
  })
  it('gives the buttons in the slot of the actions their own size on a desktop, and 40 px on a touch screen only', async () => {
    // A page's own button may be the small or the default size; on a desktop it stays that size, centered in the row.
    for (const leading of [undefined, <span key="a">A</span>]) {
      const d = await draw({ title: 'T', leading, actions: <Button size="sm">One</Button> })
      const slot = tokens(d.host.querySelector('[data-slot="admin-page-actions"]'))
      expect(slot).toContain('pointer-coarse:*:data-[slot=button]:min-h-10')
      // No height of the slot's own outside a touch screen: a desktop gets the Button's 32.
      expect(
        slot.filter((c) => /data-\[slot=button\]:(?:min-)?h-/.test(c) && !/^(pointer-coarse|phone):/.test(c)),
      ).toEqual([])
      // A phone's title row is 36 px, and so is the action in it: a taller one would lie over the line under it.
      if (!leading) expect(slot).toContain('phone:*:data-[slot=button]:min-h-9')
      expect(slot).toContain('items-center')
      d.done()
    }
  })

  it('keeps the heights in the constants the loading shape shares, and always draws the slot of the line', () => {
    expect(ADMIN_HEADER_ROW.split(' ')).toEqual(['min-h-10', 'phone:min-h-9'])
    expect(ADMIN_HEADER_LINE.split(' ')).toEqual(expect.arrayContaining(['mt-1', 'h-10', 'md:h-5']))
    expect(ADMIN_HEADER_LINE).not.toContain('phone:mt-')
    const sources = import.meta.glob('/src/components/admin/AdminPageHeader.tsx', {
      query: '?raw',
      import: 'default',
      eager: true,
    }) as Record<string, string>
    const src = Object.values(sources)[0]
    // The slot of the line is not conditional on its text. The row grows only for an action of more than one line (large text).
    expect(src).not.toMatch(/\{\s*description\s*(&&|\?\s*[(<])/)
    expect(src).toMatch(/data-slot="page-description"/)
  })
})

describe('the column of an administration page', () => {
  it('is one container for every section, a person, an organization and a scope, with the readable width inside it', async () => {
    const seen = new Set<string>()
    const narrow: Record<string, boolean> = {}
    const paths = (id: Record<string, string>) => [
      '/admin',
      '/admin/users/all',
      '/admin/security/signin',
      '/admin/mail',
      '/admin/settings/features',
      `/admin/tenants/${id.acme}`,
      `/admin/t/${id.acme}/users/all`,
      `/admin/t/${id.acme}/roles`,
    ]
    for (const path of paths({ acme: '01TNACMEXX' })) {
      await open((id) => paths(id)[paths({ acme: '01TNACMEXX' }).indexOf(path)])
      await settle(() => q('[data-slot="admin-main"]') !== null && q('[data-slot="admin-page-header"]') !== null, path)
      seen.add(q('[data-slot="admin-main"]')!.className)
      narrow[path] = q('[data-slot="admin-page-content"]')?.className.includes(ADMIN_READABLE) ?? false
      await m!.unmount()
      m = undefined
    }
    expect([...seen]).toHaveLength(1)
    expect([...seen][0]).toContain(ADMIN_MAX)
    // A list fills the column; a form keeps the readable width at its left edge.
    expect(narrow['/admin/users/all']).toBe(false)
    expect(narrow['/admin/security/signin']).toBe(true)
    expect(narrow['/admin/mail']).toBe(true)
  })

  it('is built in one place: the pages use the shared header and the shared container, and none writes its own', () => {
    const sources = import.meta.glob('/src/components/admin/**/*.tsx', {
      query: '?raw',
      import: 'default',
      eager: true,
    }) as Record<string, string>
    const own = (re: RegExp) =>
      Object.entries(sources)
        .filter(([f]) => !f.endsWith('.test.tsx') && re.test(sources[f]))
        .map(([f]) => f.replace('/src/components/admin/', ''))
    // The page's title is the shared header's h1; the page's column is the layout's main.
    expect(own(/<h1[\s>]/)).toEqual(['AdminPageHeader.tsx'])
    expect(own(/<main[\s>]/)).toEqual([])
    expect(own(/data-slot="admin-main"/)).toEqual(['AdminLayout.tsx'])
    expect(own(/data-slot="admin-page-header"/)).toEqual(['AdminPageHeader.tsx'])
    expect(own(/max-w-\[1600px\]/)).toEqual([])
    // Every page with a header (a section's, a person's, an organization's) gets it from AdminPage.
    expect(own(/<AdminPageHeader[\s>]/)).toEqual(['AdminPage.tsx'])
    expect(own(/<AdminPage[\s>]/).sort()).toEqual([
      'AdminRoute.tsx',
      'TenantPage.tsx',
      'announcements/DraftEditor.tsx',
      'announcements/SentAnnouncement.tsx',
      'users/PersonPage.tsx',
    ])
  })
})

describe("the console's switcher in the whole site", () => {
  it('shows the whole site as the current place, with the search, in the sidebar of the site console', async () => {
    await open(() => '/admin/users/all')
    await settle(() => trigger() !== null, 'the switcher')
    expect(trigger()!.getAttribute('aria-label')).toBe(tt.scope.selector.current(tt.scope.selector.site))
    expect(q('aside')!.contains(trigger())).toBe(true)
    await click(trigger())
    // The whole site, the default organization, and the first organizations, before anything is typed.
    await settle(() => options().length === 4 && field() !== null, 'the panel')
    expect(names()).toEqual([tt.scope.selector.site, 'Default', 'Acme', 'Beta Labs'])
    expect(options()[0].getAttribute('aria-selected')).toBe('true')
    expect(field()!.getAttribute('aria-label')).toBe(tt.scope.selector.search)
  })

  it('searches the organizations on the server, as it is typed, and enters the one chosen', async () => {
    // The first organizations are held back, so what is found is the search's.
    await open(() => '/admin', undefined, holdFill)
    await settle(() => trigger() !== null, 'the switcher')
    await click(trigger())
    await settle(() => field() !== null, 'the field')
    const searches = () => m!.requests.filter((r) => /^\/api\/admin\/tenants\?/.test(r.url) && r.url.includes('q='))
    // Nothing is asked until something is typed.
    expect(searches()).toHaveLength(0)
    await type(field()!, 'beta')
    await settle(() => names().includes('Beta Labs'), 'the match')
    expect(searches().length).toBeGreaterThan(0)
    const asked = new URL(searches().at(-1)!.url, 'http://x').searchParams
    expect(asked.get('q')).toBe('beta')
    expect(asked.get('limit')).toBe('20')
    // The search is the site's: no scope header.
    for (const r of searches()) expect(r.scope).toBeFalsy()
    await click(options().find((o) => o.textContent?.includes('Beta Labs')))
    await settle(() => locationText() === `/admin/t/${ids.beta}`, 'in Beta')
    // The person entered it from a search: the bar says they act beyond their own rights, and the switcher says where.
    await settle(() => banner() !== null, 'the bar')
    expect(trigger()!.getAttribute('aria-label')).toBe(tt.scope.selector.current('Beta Labs'))
  })

  it('is used with the keyboard: arrows move, Enter takes the active option, and the field names it', async () => {
    await open(() => '/admin')
    await settle(() => trigger() !== null, 'the switcher')
    await click(trigger())
    await settle(() => field() !== null, 'the field')
    await type(field()!, 'acme')
    await settle(() => names().includes('Acme'), 'the match')
    const input = field()!
    expect(input.getAttribute('aria-activedescendant')).toBe(options()[0].id)
    expect(input.getAttribute('aria-controls')).toBe(q('[data-slot="scope-panel"] [role="listbox"]')!.id)
    await press(input, 'Enter')
    await settle(() => locationText() === `/admin/t/${ids.acme}`, 'in Acme')
  })

  it('has the same switcher inside an organization, to search again or to go back to the whole site', async () => {
    await open((id) => `/admin/t/${id.acme}/users/all`, undefined, holdFill)
    await settle(() => trigger()?.getAttribute('aria-label') === tt.scope.selector.current('Acme'), 'Acme chosen')
    await click(trigger())
    await settle(() => field() !== null, 'the field')
    expect(names()).toEqual([tt.scope.selector.site, 'Default', 'Acme'])
    // A search made inside a scope is the site's own request, not the scope's.
    await type(field()!, 'beta')
    await settle(() => names().includes('Beta Labs'), 'the match')
    const searches = m!.requests.filter((r) => /^\/api\/admin\/tenants\?/.test(r.url) && r.url.includes('q=beta'))
    expect(searches.length).toBeGreaterThan(0)
    for (const r of searches) expect(r.scope).toBeFalsy()
    await type(field()!, '')
    await settle(() => names().length === 3, 'the places as they were')
    await click(options().find((o) => o.textContent?.includes(tt.scope.selector.site)))
    await settle(() => locationText() === '/admin/users', 'back in the site')
    expect(banner()).toBeNull()
  })

  it('is in the phone menu, where its rows are touch targets', async () => {
    await open(() => '/admin/users/all')
    await settle(() => trigger() !== null, 'the switcher')
    await click(q(`button[aria-label="${tc.menu}"]`))
    await settle(() => q('[data-slot="scope-drawer"]') !== null, 'the drawer')
    await click(q('[data-slot="scope-drawer"] [data-slot="popover-trigger"]'))
    await settle(() => field() !== null, 'the field')
    expect(field()!.className).toContain('pointer-coarse:h-11')
    expect(options()[0].className).toContain('pointer-coarse:min-h-11')
  })
})

describe('the search of the switcher', () => {
  it('takes nothing from the answer to what was typed before: retyped, Enter waits for the answer to the new text', async () => {
    await open(
      () => '/admin',
      undefined,
      // The answers are slow, so the new text is typed while the old rows are still on show; the first organizations
      // are held back, so what is found is the search's.
      (method, url) => (/^\/api\/admin\/tenants\?/.test(url) && url.includes('q=') ? 200 : holdFill(method, url)),
    )
    await settle(() => trigger() !== null, 'the switcher')
    await click(trigger())
    await settle(() => field() !== null, 'the field')
    await type(field()!, 'acme')
    await settle(() => names().includes('Acme'), 'Acme found')
    await type(field()!, 'beta')
    // Straight after retyping: the rows of "acme" are not shown, and Enter takes none of them.
    await settle(() => !names().includes('Acme'), 'the old rows gone')
    await press(field()!, 'Enter')
    expect(locationText()).toBe('/admin')
    // After the pause, while the answer to "beta" is on its way: the old rows still stay away and Enter takes none.
    await settle(
      () => m!.requests.some((r) => /^\/api\/admin\/tenants\?/.test(r.url) && r.url.includes('q=beta')),
      'the search for beta sent',
    )
    expect(names()).not.toContain('Beta Labs')
    expect(names()).not.toContain('Acme')
    await press(field()!, 'Enter')
    expect(locationText()).toBe('/admin')
    await settle(() => names().includes('Beta Labs'), 'Beta found')
    await press(field()!, 'Enter')
    await settle(() => locationText() === `/admin/t/${ids.beta}`, 'in Beta')
  })
})

describe('the bar that says the console acts beyond the person own rights', () => {
  it('shows for a scope entered from the list or a search, which the person does not hold by a role of their own', async () => {
    await open((id) => `/admin/t/${id.acme}/users/all`)
    await settle(() => banner() !== null, 'the bar')
    expect(banner()!.textContent).toContain(tt.scope.managing('Acme'))
  })

  it('shows where the list says capacity site_admin: some of what they hold there is held across the site only', async () => {
    await open(
      (id) => `/admin/t/${id.acme}/users/all`,
      (d) => {
        d.admin.scopeTenants.push(ids.acme)
        d.admin.scopeSiteHeld.push(ids.acme)
      },
    )
    await settle(() => banner() !== null, 'the bar')
  })

  it('has none where the list says tenant_admin: they administer the organization by its own roles, and the switcher says where', async () => {
    await open(
      (id) => `/admin/t/${id.acme}/users/all`,
      (d) => void d.admin.scopeTenants.push(ids.acme),
    )
    await settle(() => trigger()?.getAttribute('aria-label') === tt.scope.selector.current('Acme'), 'in Acme')
    await settle(() => q('[data-slot="admin-main"] [data-slot="admin-page-header"]') !== null, 'the page')
    expect(banner()).toBeNull()
    expect(q('[data-slot="admin-layout"]')!.hasAttribute('data-banner')).toBe(false)
  })

  // Whether a bar is on screen: the real one, or the loading shape's. Recorded at every change of the page.
  const watchBar = () => {
    const seen: boolean[] = []
    const watch = new MutationObserver(() => {
      const on = banner() !== null || q('[data-skeleton="scope-bar"]') !== null
      if (seen.at(-1) !== on) seen.push(on)
    })
    watch.observe(document.body, { childList: true, subtree: true })
    return { seen, stop: () => watch.disconnect() }
  }
  const slowScopes = (_method: string, url: string) => (url.startsWith('/api/admin/scopes') ? 150 : 0)

  it('is never drawn and taken away for a site administrator who administers the organization: not by the page, not by its loading shape', async () => {
    const w = watchBar()
    try {
      await open(
        (id) => `/admin/t/${id.acme}/users/all`,
        (d) => void d.admin.scopeTenants.push(ids.acme),
        slowScopes,
      )
      await settle(() => q('[data-slot="admin-page-header"]') !== null, 'the page')
      await settle(() => trigger()?.getAttribute('aria-label') === tt.scope.selector.current('Acme'), 'in Acme')
      // Nothing is shown while the list is unknown, and nothing after it says there is none.
      expect(w.seen.includes(true)).toBe(false)
      expect(banner()).toBeNull()
    } finally {
      w.stop()
    }
  })

  it('shows the bar once it is known for a site administrator who holds some of the scope across the site, and keeps it', async () => {
    const w = watchBar()
    try {
      await open(
        (id) => `/admin/t/${id.acme}/users/all`,
        (d) => {
          d.admin.scopeTenants.push(ids.acme)
          d.admin.scopeSiteHeld.push(ids.acme)
        },
        slowScopes,
      )
      await settle(() => banner() !== null, 'the bar')
      await settle(() => q('[data-slot="admin-page-header"]') !== null, 'the page')
      // It comes, and once it has come it is not taken away (the loading shape may draw it too, once known).
      expect(w.seen.at(-1)).toBe(true)
      expect(w.seen.indexOf(false, w.seen.indexOf(true))).toBe(-1)
    } finally {
      w.stop()
    }
  })

  it('has a loading shape that draws the bar only where it is known to be, never for an unknown list', async () => {
    const { AdminPagePlaceholder } = await import('@/components/skeletons')
    const { shapeOfPath } = await import('@/components/admin/adminShapes')
    const { bannerExpected } = await import('./TenantScope')
    const { createRoot } = await import('react-dom/client')
    const { act, createElement } = await import('react')
    const host = document.createElement('div')
    document.body.appendChild(host)
    const root = createRoot(host)
    const known: ConsoleScope[] = [{ kind: 'tenant', id: 'x', capacity: 'tenant_admin', permissions: [] }]
    const draw = (scoped: boolean) =>
      act(() =>
        root.render(createElement(AdminPagePlaceholder, { shape: { ...shapeOfPath('/admin/t/x/users'), scoped } })),
      )
    // The address alone says nothing of it.
    expect(shapeOfPath('/admin/t/x/users').scoped).toBeFalsy()
    draw(!!shapeOfPath('/admin/t/x/users').scoped)
    expect(host.querySelector('[data-skeleton="scope-bar"]')).toBeNull()
    draw(bannerExpected([{ ...known[0], capacity: 'site_admin' }], 'x', true))
    expect(host.querySelector('[data-skeleton="scope-bar"]')).not.toBeNull()
    draw(bannerExpected(known, 'x', true))
    expect(host.querySelector('[data-skeleton="scope-bar"]')).toBeNull()
    act(() => root.unmount())
    host.remove()
  })
})
