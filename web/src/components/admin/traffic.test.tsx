// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { Route, Routes } from 'react-router'
import type { FixtureData } from '@/api/fixtures/data/model'
import { addSite, seedTraffic } from '@/api/fixtures/data/traffic'
import { createFixtureServer } from '@/api/fixtures/server'
import type { PublishTraffic } from '@/api/types'
import { SidebarProvider } from '@/components/ui/sidebar'
import { tc } from '@/i18n/console'
import { tp } from '@/i18n/publish'
import { formatBytes } from '@/lib/bytes'
import {
  asPhone,
  byLabel,
  byText,
  click,
  installDomShims,
  menuOf,
  mount,
  pickFromMenu,
  settle,
  type,
  type FxMounted,
} from '@/testing/harness'
import { addTenant, asOrgAdmin, asTenantAdmin, tenancyOn } from '@/testing/adminScene'
import { AdminGate } from './AdminGate'

// The traffic of public sites (docs/api.md, "Traffic of public sites"): the fixture route, and the page of the spaces
// that lists it, with the takedown from a row.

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

async function open(scene: (d: FixtureData) => unknown = (d) => seedTraffic(d), path = '/admin/spaces/traffic') {
  m = await mount(routes, {
    signIn: true,
    fixtures: { mode: 'accounts', empty: true, data: (d) => void scene(d) },
    entries: [path],
  })
}
const rows = () => [...document.querySelectorAll<HTMLElement>('[data-row]')]
const names = () => rows().map((r) => r.getAttribute('data-row'))
const row = (id: string) => document.querySelector<HTMLElement>(`[data-row="${id}"]`)!
const listed = () => settle(() => rows().length > 0, 'the sites')
const asks = () =>
  m!.requests.filter((r) => r.url.startsWith('/api/admin/publishing/traffic')).map((r) => r.url.split('?')[1])
const menu = (name: string) => tp.traffic.actions(name)
const only = (keys: string[]) => (d: FixtureData) => {
  seedTraffic(d)
  asTenantAdmin(d)
  d.auth.users[0].permissions = keys as never
}

describe('the fixture route', () => {
  const server = (scene: (d: FixtureData) => unknown) => {
    const fx = createFixtureServer({ mode: 'accounts', signedIn: true, empty: true, data: (d) => void scene(d) })
    const get = (query = '') => fx.call('GET', `/api/admin/publishing/traffic${query}`)
    return { fx, get }
  }
  const ids = (b: PublishTraffic) => b.sites.map((s) => s.space)

  it('sorts by today, or by 30 days, and leaves out a space deleted for good', () => {
    const { get } = server(seedTraffic)
    const today = get().body as PublishTraffic
    expect(ids(today)).toEqual([
      '01SPSITE02',
      '01SPSITE01',
      '01SPSITE03',
      '01SPSITE04',
      '01SPSITE07',
      '01SPSITE06',
      '01SPSITE05',
    ])
    expect(today.day).toMatch(/^\d{4}-\d{2}-\d{2}$/)
    expect(today.more).toBe(false)
    expect(ids(get('?sort=days30').body)).toEqual([
      '01SPSITE03',
      '01SPSITE01',
      '01SPSITE02',
      '01SPSITE04',
      '01SPSITE07',
      '01SPSITE05',
      '01SPSITE06',
    ])
    const [, handbook, , bySite, byOrganization, , unnamed] = today.sites
    expect([bySite.down, bySite.downBy]).toEqual([true, 'site'])
    expect([byOrganization.down, byOrganization.downBy]).toEqual([true, 'organisation'])
    expect([handbook.down, handbook.downBy]).toEqual([false, null])
    expect([unnamed.slug, unnamed.url]).toEqual(['', ''])
    expect(today.sites[1].url).toBe('https://notes.example.test/p/handbook/')
  })

  it('breaks ties by the other figure, then by the space, and drops what sent nothing', () => {
    const { get } = server((d) => {
      addSite(d, { id: 'B', name: 'b', slug: 'b', today: [1], days30: [2] })
      addSite(d, { id: 'A', name: 'a', slug: 'a', today: [1], days30: [2] })
      addSite(d, { id: 'C', name: 'c', slug: 'c', today: [1], days30: [9] })
      addSite(d, { id: 'D', name: 'd', slug: 'd' })
    })
    expect(ids(get().body)).toEqual(['C', 'A', 'B'])
  })

  it('cuts at the limit and says there are more, and refuses what is out of range', () => {
    const { get } = server(seedTraffic)
    const two = get('?limit=2').body as PublishTraffic
    expect([two.sites.length, two.more]).toEqual([2, true])
    for (const bad of ['?limit=0', '?limit=201', '?limit=x', '?sort=name']) expect(get(bad).status, bad).toBe(400)
  })

  it('needs tenant.spaces.read, and shows an organization its own sites only', () => {
    expect(server(only(['tenant.users.read'])).get().status).toBe(403)
    const { get } = server((d) => {
      const acme = addTenant(d, 'acme', 'Acme')
      seedTraffic(d, acme.id)
      asOrgAdmin(d, acme)
    })
    expect(ids(get().body)).toEqual(['01SPSITE02', '01SPSITE04', '01SPSITE07'])
  })
})

describe('the fixture route in a scope', () => {
  it('gives whoever administers an organization by a role in it the keys its scope lists', () => {
    let tenant = ''
    const fx = createFixtureServer({
      mode: 'accounts',
      signedIn: true,
      empty: true,
      data: (d) => {
        tenant = addTenant(d, 'acme', 'Acme').id
        addSite(d, { id: 'S', name: 'Shop', slug: 'shop', tenant, today: [1], days30: [1] })
        asTenantAdmin(d)
        d.auth.users[0].permissions = ['tenant.spaces.create']
        d.admin.scopeTenants.push(tenant)
      },
    })
    const headers = new Headers({ 'petalbook-scope': `tenant:${tenant}` })
    expect(fx.handle('GET', '/api/admin/publishing/traffic', undefined, headers).status).toBe(200)
  })
})

describe('the traffic page', () => {
  it('lists the sites, most sent today first, with their address, figures and marks', async () => {
    await open()
    await listed()
    expect(names()).toEqual([
      '01SPSITE02',
      '01SPSITE01',
      '01SPSITE03',
      '01SPSITE04',
      '01SPSITE07',
      '01SPSITE06',
      '01SPSITE05',
    ])
    const first = row('01SPSITE01')
    expect(first.querySelector('a[href="https://notes.example.test/p/handbook/"]')!.textContent).toBe('Team handbook')
    expect(first.textContent).toContain(formatBytes(184 * 1024 ** 2))
    expect(first.textContent).toContain(tp.traffic.pictures(formatBytes(121 * 1024 ** 2)))
    expect(first.textContent).toContain(tp.traffic.downloads(formatBytes(36 * 1024 ** 2)))
    expect(row('01SPSITE04').textContent).toContain(tp.admin.badgeBySite)
    expect(row('01SPSITE07').textContent).toContain(tp.admin.badge)
    expect(row('01SPSITE07').textContent).not.toContain(tp.admin.badgeBySite)
    expect(row('01SPSITE04').querySelector('a')).toBeNull()
    expect(row('01SPSITE05').querySelector('a')).toBeNull()
    expect(row('01SPSITE05').textContent).toContain(tp.traffic.noAddress)
    expect(document.body.textContent).toContain(tc.pageHelp['spaces/traffic'])
    expect(document.querySelector('[data-slot="traffic-more"]')).toBeNull()
    expect(first.textContent).not.toContain('Default')
  })

  it('sorts by a header, the most first and never the other way', async () => {
    await open()
    await listed()
    const th = (id: string) => document.querySelector(`thead th[data-column="${id}"]`)!
    expect([th('today'), th('days30'), th('name')].map((x) => x.getAttribute('aria-sort'))).toEqual([
      'descending',
      'none',
      null,
    ])
    await click(th('days30').querySelector('button'))
    await settle(() => names()[0] === '01SPSITE03', 'the other order')
    expect(asks().at(-1)).toContain('sort=days30')
    expect(th('days30').getAttribute('aria-sort')).toBe('descending')
    const before = asks().length
    await click(th('days30').querySelector('button'))
    expect(th('days30').getAttribute('aria-sort')).toBe('descending')
    expect(asks().length).toBe(before)
    expect(document.querySelector('[role="radio"]')).toBeNull()
  })

  it('keeps the name in the middle of its row on a touch screen: the same room above and below', async () => {
    await open((d) => {
      tenancyOn(d)
      seedTraffic(d, addTenant(d, 'acme', 'Acme').id)
    })
    await listed()
    const link = row('01SPSITE01').querySelector('a')!
    expect(link.className).toContain('pointer-coarse:py-3')
    const below = link.nextElementSibling!.className
    expect(below).toContain('pointer-coarse:peer-[a]:-mt-3')
    expect(below).toContain('pointer-coarse:peer-[a]:pb-3')
  })

  it('names the organization where the site has several', async () => {
    await open((d) => {
      tenancyOn(d)
      seedTraffic(d, addTenant(d, 'acme', 'Acme').id)
    })
    await listed()
    await settle(() => row('01SPSITE02').textContent!.includes('Acme'), 'the organization')
  })

  it('takes a site down from its row with the existing dialog, and lifts it, the list following', async () => {
    await open()
    await listed()
    await pickFromMenu(row('01SPSITE01'), tp.admin.action)
    await settle(() => document.querySelector('[role="dialog"] input') !== null, 'the dialog')
    await type(document.querySelector<HTMLInputElement>('[role="dialog"] input')!, 'spam')
    await click(byText('[role="dialog"] button', tp.admin.confirm))
    await settle(() => row('01SPSITE01').textContent!.includes(tp.admin.badgeBySite), 'the mark')
    const post = m!.requests.find((r) => r.method === 'POST' && r.url.endsWith('/01SPSITE01/publishing/takedown'))!
    expect(JSON.parse(post.body!)).toEqual({ reason: 'spam' })
    expect(await menuOf(row('01SPSITE01'))).toEqual([tp.admin.lift])
    await pickFromMenu(row('01SPSITE01'), tp.admin.lift)
    await settle(() => !row('01SPSITE01').textContent!.includes(tp.admin.badgeBySite), 'the mark gone')
  })

  it('offers nothing to take down on a site with no public name', async () => {
    await open()
    await listed()
    expect(byLabel(menu('旧课程笔记'))).toBeNull()
  })

  const shop = (d: FixtureData, down: 'site' | 'organisation') => {
    const acme = addTenant(d, 'acme', 'Acme')
    addSite(d, { id: 'S', name: 'Shop', slug: 'shop', tenant: acme.id, today: [1], days30: [1], down })
    asOrgAdmin(d, acme)
  }
  const items = () => [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')]

  it('does not offer an organization the lift of what the site took down, and says why', async () => {
    await open((d) => shop(d, 'site'))
    await listed()
    await click(row('S').querySelector('button[aria-haspopup="menu"]'))
    await settle(() => items().length > 0, 'the menu')
    expect(items().map((i) => [i.textContent, i.getAttribute('aria-disabled')])).toEqual([
      [tp.admin.liftBySite, 'true'],
    ])
  })

  it('lets an organization lift its own takedown', async () => {
    await open((d) => shop(d, 'organisation'))
    await listed()
    expect(await menuOf(row('S'))).toEqual([tp.admin.lift])
  })

  it('lets the site lift its own takedown', async () => {
    await open()
    await listed()
    expect(await menuOf(row('01SPSITE04'))).toEqual([tp.admin.lift])
  })

  it('says in plain words that the site got there first, when a lift loses that race', async () => {
    await open((d) => shop(d, 'organisation'))
    await listed()
    m!.fx.fail('DELETE', '/api/admin/spaces/S/publishing/takedown', 409, { code: 'site_decision' })
    const before = asks().length
    await pickFromMenu(row('S'), tp.admin.lift)
    await settle(() => document.body.textContent!.includes(tp.admin.liftBySite), 'the refusal')
    await settle(() => asks().length > before, 'the list read again')
  })

  it('offers no action without tenant.spaces.manage, and no page without tenant.spaces.read', async () => {
    await open(only(['tenant.spaces.read']))
    await listed()
    expect(byLabel(menu('Team handbook'))).toBeNull()
    await m!.unmount()
    await open(only(['tenant.users.read']))
    await settle(() => document.querySelector('h1') !== null, 'another page')
    expect(byText('a', tc.tabs.spaces.traffic)).toBeNull()
    expect(asks()).toEqual([])
  })

  it('says when nothing was sent', async () => {
    await open(() => undefined)
    await settle(() => document.body.textContent!.includes(tp.traffic.empty), 'the empty page')
  })

  it('says when the list is cut', async () => {
    await open((d) => {
      for (let i = 0; i < 201; i++) addSite(d, { id: `S${i}`, name: `s${i}`, slug: `s${i}`, days30: [1] })
    })
    await listed()
    expect(document.querySelector('[data-slot="traffic-more"]')!.textContent).toBe(tp.traffic.more(200))
  })

  it('says why it could not be read, and tries again', async () => {
    m = await mount(routes, {
      signIn: true,
      fixtures: { mode: 'accounts', empty: true, data: seedTraffic },
      entries: (fx) => {
        fx.fail('GET', '/api/admin/publishing/traffic', 500, { code: 'internal' }, { times: 1 })
        return ['/admin/spaces/traffic']
      },
    })
    await settle(() => document.body.textContent!.includes(tp.traffic.loadFailed), 'the error')
    await click(byText('button', tc.table.retry))
    await listed()
  })

  it('is stacked cards on a phone', async () => {
    const back = asPhone()
    try {
      await open()
      await settle(() => document.querySelector('[data-slot="data-cards"] li[data-row]') !== null, 'the cards')
      expect(document.querySelector('table')).toBeNull()
      expect(row('01SPSITE01').textContent).toContain(tp.traffic.sort.days30)
      expect(byLabel(menu('Team handbook'))).not.toBeNull()
      // The sort is a choice of the column alone: there is one order.
      const pick = document.querySelector<HTMLSelectElement>('[data-slot="card-sort"] select')!
      expect([...pick.options].map((o) => o.value)).toEqual(['today', 'days30'])
      expect(document.querySelector('[data-slot="card-sort"] button')).toBeNull()
    } finally {
      back()
    }
  })
})
