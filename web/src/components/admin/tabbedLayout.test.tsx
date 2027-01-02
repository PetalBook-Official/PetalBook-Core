// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { Route, Routes } from 'react-router'
import type { FixtureData } from '@/api/fixtures/data/model'
import { exitGhostSwitch } from '@/components/ui/exitGhost'
import { SidebarProvider } from '@/components/ui/sidebar'
import { addTenant, tenancyOn } from '@/testing/adminScene'
import { click, installDomShims, locationText, mount, settle, type FxMounted } from '@/testing/harness'
import { AdminGate } from './AdminGate'
import { tc } from '@/i18n/console'

// The pages of one console page keep the title, the tab bar and the content in the same place: one frame
// (`admin-page`) holds the header, the tabs and the content, and the frame is the same for every tab of a section.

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
const open = (path: string | ((d: FixtureData) => string), scene?: (d: FixtureData) => void) => {
  let where = ''
  return mount(routes, {
    signIn: true,
    fixtures: {
      mode: 'accounts',
      data: (d) => {
        scene?.(d)
        if (typeof path === 'function') where = path(d)
      },
    },
    entries: () => [typeof path === 'string' ? path : where],
  })
}
const frame = () => document.querySelector<HTMLElement>('[data-slot="admin-page"]')!
const tabLinks = () => [...(frame()?.querySelectorAll<HTMLAnchorElement>('nav[aria-label] a[href]') ?? [])]
const content = () => frame().querySelector<HTMLElement>('[data-slot="admin-page-content"]')!

// What does not move between two tabs: the frame's own classes, the main column's, and the order and place of the three
// parts of the frame.
function placement() {
  const main = document.querySelector<HTMLElement>('[data-slot="admin-main"]')!
  const header = frame().querySelector<HTMLElement>('[data-slot="admin-page-header"]')!
  const tabs = frame().querySelector<HTMLElement>('nav[aria-label] ul')!
  return {
    main: main.className,
    frame: frame().className,
    header: header.className,
    title: header.querySelector('h1')!.className,
    tabs: tabs.className,
    parts: [...frame().children].map((c) => c.getAttribute('data-slot') ?? c.tagName),
    inFrame: [header, tabs.closest('nav')!, content()].map((el) => frame().contains(el)),
    // A form page keeps a readable width inside the frame, from the same left edge (no margin of its own).
    contentEdge: content()
      .className.replace(/\banimate-in\b|\bduration-150\b|\bfade-in-0\b|\bmax-w-6xl\b/g, '')
      .trim(),
  }
}

async function walk(tabsToVisit: string[]) {
  const seen = []
  for (const label of tabsToVisit) {
    const link = tabLinks().find((a) => a.textContent?.trim() === label)
    expect(link, label).toBeDefined()
    await click(link)
    await settle(
      () =>
        tabLinks()
          .find((a) => a.textContent?.trim() === label)
          ?.getAttribute('aria-current') === 'page',
      label,
    )
    seen.push(placement())
  }
  return seen
}

describe('the tabs of one page', () => {
  it('Settings and Welcome pages keep the title, the tabs and the content in the same place', async () => {
    m = await open('/admin/users/settings')
    await settle(() => document.querySelector('[data-slot="admin-page"]') !== null, 'the page')
    await settle(() => tabLinks().length > 1, 'the tabs')
    const settings = placement()
    const [welcome] = await walk([
      tabLinks()
        .find((a) => a.getAttribute('href') === '/admin/users/welcome')!
        .textContent!.trim(),
    ])
    expect(locationText()).toBe('/admin/users/welcome')
    expect(welcome).toEqual(settings)
    expect(settings.inFrame).toEqual([true, true, true])
    expect(settings.parts).toEqual(['admin-page-header', 'NAV', 'admin-page-content'])
  })

  it('does the same on every tabbed section, whichever of its pages is wide', async () => {
    for (const section of ['storage', 'users', 'tenants', 'daily']) {
      m = await open(`/admin/${section}`, (d) => tenancyOn(d))
      await settle(() => tabLinks().length > 1, `${section}: the tabs`)
      const labels = tabLinks().map((a) => a.textContent!.trim())
      const first = placement()
      const rest = await walk(labels.slice(1))
      for (const p of rest) expect(p, section).toEqual(first)
      await m.unmount()
      m = undefined
    }
  })

  it("puts a person's tabs and a tenant's tabs in the same frame", async () => {
    m = await open((d) => `/admin/user/${d.auth.users[0].id}`)
    await settle(
      () => document.querySelector('[data-slot="admin-page"]') !== null && tabLinks().length > 2,
      'the person',
    )
    const first = placement()
    expect(first.inFrame).toEqual([true, true, true])
    const labels = tabLinks().map((a) => a.textContent!.trim())
    for (const p of await walk(labels.slice(1, 3))) expect(p).toEqual(first)
    await m.unmount()
    let tenant = ''
    m = await open(
      () => `/admin/tenants/${tenant}`,
      (d) => {
        tenancyOn(d)
        tenant = addTenant(d, 'acme', 'Acme').id
      },
    )
    await settle(
      () => document.querySelector('[data-slot="admin-page"]') !== null && tabLinks().length > 2,
      'the tenant',
    )
    expect(placement().inFrame).toEqual([true, true, true])
  })
})

describe('the content of a page', () => {
  let faded: Element[] = []
  beforeEach(() => {
    exitGhostSwitch.off = false
    faded = []
    Object.assign(Element.prototype, {
      animate(this: Element, frames: Keyframe[]) {
        if (frames[0]?.opacity === 0) faded.push(this)
        return { finished: Promise.resolve(), cancel() {}, onfinish: null, effect: null }
      },
    })
  })
  afterEach(() => {
    exitGhostSwitch.off = true
    delete (Element.prototype as { animate?: unknown }).animate
  })
  const go = async (words: string, end: string) => {
    faded = []
    await click([...document.querySelectorAll('a')].find((a) => a.textContent === words))
    await settle(() => locationText().endsWith(end), words)
  }
  const title = () => frame().querySelector('[data-slot="admin-page-header"]')!
  const fades = (el: Element) => faded.some((f) => f.contains(el))

  it('is simply there the first time, and fades in when a tab or a section takes its place', async () => {
    m = await open('/admin/users/all')
    await settle(() => document.querySelector('[data-slot="admin-page"]') !== null, 'the page')
    expect(fades(title())).toBe(false)
    const box = content()
    await go(tc.tabs.users.invites, '/invites')
    expect(faded.some((f) => content().contains(f))).toBe(true)
    // The title and the tabs are the same: they stand.
    expect(fades(title())).toBe(false)
    expect(content()).toBe(box)
    await go(tc.sections.groups, '/groups')
    // Another section: its title comes with it.
    expect(fades(title())).toBe(true)
  })
})
