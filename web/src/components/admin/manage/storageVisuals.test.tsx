// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { Route, Routes } from 'react-router'
import type { FixtureData } from '@/api/fixtures/data/model'
import { SidebarProvider } from '@/components/ui/sidebar'
import { tg } from '@/i18n/manage'
import { ts } from '@/i18n/storage'
import { formatBytes } from '@/lib/bytes'
import { installDomShims, mount, settle, type FxMounted } from '@/testing/harness'
import { addPerson, addSpace, addTenant, asTenantAdmin } from '@/testing/adminScene'
import { resetChartChoice } from '../home/TrendChart'
import { AdminGate } from '../AdminGate'

// The pictures on the storage page: the largest spaces, who holds the most, where the spaces are, and the bytes over thirty
// days, each from the stored measurements the fixture server answers with, and what happens when a list is empty or the
// caller may not read it.

beforeAll(() => installDomShims())
beforeEach(() => {
  localStorage.clear()
  resetChartChoice()
})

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
const GB = 1024 ** 3
const TENANT = '01TNACMEXX'
const visual = (k: string) => document.querySelector<HTMLElement>(`[data-visual="${k}"]`)
const open = async (
  scene?: (d: FixtureData) => void,
  setup?: (fx: FxMounted['fx']) => void,
  entry = '/admin/storage/manage',
) => {
  m = await mount(routes, {
    signIn: true,
    fixtures: { mode: 'accounts', data: (d) => void scene?.(d) },
    entries: (fx) => {
      setup?.(fx)
      return [entry]
    },
  })
  await settle(() => (document.body.textContent ?? '').includes(tg.summary.title), 'the page')
}
// The seasons: three spaces of different sizes, one of them never measured, and two people holding different amounts.
const scene = (d: FixtureData) => {
  const tang = addPerson(d, 'tang')
  addSpace(d, 'Big', { owner: tang, extra: { sizeBytes: 5 * GB, sizeAt: '2026-12-01T00:00:00Z' } })
  addSpace(d, 'Small', { owner: tang, extra: { sizeBytes: GB / 2, sizeAt: '2026-12-01T00:00:00Z' } })
  addSpace(d, 'Never measured', { owner: tang })
  d.admin.people[tang.id] = { sessions: [], links: [], passkeys: [], held: 3 * GB }
  d.admin.people[d.auth.users[0].id] = { sessions: [], links: [], passkeys: [], held: GB }
}

describe('the storage pictures', () => {
  it('lists the largest spaces, biggest first, each with its size and a link, and links to all of them by size', async () => {
    await open(scene)
    await settle(() => visual('spaces')?.querySelector('[data-slot="largest-spaces"]') != null, 'the bars')
    const items = [...visual('spaces')!.querySelectorAll<HTMLAnchorElement>('[data-slot="bar-item"]')]
    expect(items.map((a) => a.querySelector('.truncate')?.textContent)).toEqual(['Big', 'Small'])
    expect(items[0].textContent).toContain(formatBytes(5 * GB))
    expect(items[0].getAttribute('href')).toMatch(/^\/s\/.+\/$/)
    expect(visual('spaces')!.querySelector<HTMLAnchorElement>('[data-slot="view-all"]')!.getAttribute('href')).toBe(
      '/admin/spaces/all?sort=bytes&order=desc',
    )
    const asked = m!.requests
      .filter((r) => r.url.startsWith('/api/admin/spaces'))
      .map((r) => new URL(r.url, 'http://x'))
    expect(asked.some((u) => u.searchParams.get('sort') === 'bytes' && u.searchParams.get('limit') === '10')).toBe(true)
  })

  it('lists who holds the most, biggest first, linked to the person', async () => {
    await open(scene)
    await settle(() => visual('people')?.querySelector('[data-slot="top-people"]') != null, 'the bars')
    const items = [...visual('people')!.querySelectorAll<HTMLAnchorElement>('[data-slot="bar-item"]')]
    expect(items.map((a) => a.querySelector('.truncate')?.textContent)).toHaveLength(2)
    expect(items[0].textContent).toContain(formatBytes(3 * GB))
    expect(items[1].textContent).toContain(formatBytes(GB))
    expect(items[0].getAttribute('href')).toContain('/admin/user/')
  })

  it('shows where the spaces are as one bar, every state named in text with its count', async () => {
    await open(scene, (fx) => {
      const body = fx.call('GET', '/api/admin/storage').body
      fx.reply('GET', '/api/admin/storage', {
        ...body,
        summary: { ...body.summary, spaces: { local: 6, full: 2, partial: 1, evicted: 0, archived: 1, restoring: 0 } },
      })
    })
    await settle(() => visual('where')?.querySelector('[data-slot="cache-legend"]') != null, 'the legend')
    const legend = visual('where')!.querySelector('[data-slot="cache-legend"]')!
    for (const k of ['local', 'full', 'partial', 'evicted', 'archived', 'restoring'] as const)
      expect(legend.querySelector(`[data-state="${k}"]`)?.textContent).toContain(ts.spaces.caches[k])
    expect(legend.querySelector('[data-state="local"]')!.textContent).toBe(
      tg.visuals.where.item(ts.spaces.caches.local, 6, 60),
    )
    expect(legend.querySelector('[data-state="evicted"]')!.textContent).toBe(
      tg.visuals.where.item(ts.spaces.caches.evicted, 0, 0),
    )
    // A state with none has a line but no part of the bar.
    expect(visual('where')!.querySelector('[data-slot="cache-bar"]')!.children).toHaveLength(4)
    expect(visual('where')!.querySelector('[data-slot="cache-bar"]')!.getAttribute('aria-label')).toBe(
      tg.visuals.where.label(10),
    )
  })

  it('leaves the restoring state out of a tenant administrator’s legend', async () => {
    await open(asTenantAdmin, (fx) => {
      const body = fx.call('GET', '/api/admin/storage').body
      const { restoring: _r, ...spaces } = body.summary.spaces
      void _r
      fx.reply('GET', '/api/admin/storage', { ...body, summary: { ...body.summary, spaces } })
    })
    await settle(() => visual('where')?.querySelector('[data-slot="cache-legend"]') != null, 'the legend')
    expect(visual('where')!.querySelector('[data-state="restoring"]')).toBeNull()
  })

  it('draws the bytes over thirty days from the home’s series', async () => {
    await open()
    await settle(() => visual('trend')?.querySelector('[data-slot="trend-chart"]') != null, 'the trend')
    expect(visual('trend')!.textContent).toContain(tg.visuals.trend.title)
    // It spans its panel, with the latest value above the drawing.
    expect(visual('trend')!.querySelector('[data-slot="trend-chart"]')!.className).toContain('w-full')
    expect(visual('trend')!.querySelector('[data-slot="chart-latest"]')).not.toBeNull()
  })

  it('gives every picture, the thirty-day chart included, the same frame', async () => {
    await open(scene)
    await settle(() => visual('trend')?.querySelector('[data-slot="trend-chart"]') != null, 'the trend')
    await settle(() => visual('where')?.querySelector('[data-slot="cache-legend"]') != null, 'the legend')
    const frames = ['spaces', 'people', 'where', 'trend'].map((k) => {
      const panel = visual(k)
      expect(panel?.hasAttribute('data-panel'), k).toBe(true)
      return panel!.className
        .replace(/\bgrid\b|\bcontent-start\b|\bgap-2\b/g, '')
        .replace(/\s+/g, ' ')
        .trim()
    })
    expect(new Set(frames).size).toBe(1)
    expect(frames[0]).toContain('rounded-lg border')
    // The chart is inside its frame, not beside it.
    expect(visual('trend')!.querySelector('[data-slot="trend-chart"]')).not.toBeNull()
  })
})

describe('when there is nothing to draw, or no right to read it', () => {
  it('says so in each part when nothing has been measured', async () => {
    await open(undefined, (fx) => {
      fx.reply('GET', '/api/admin/spaces', { items: [], next: '' })
      fx.reply('GET', '/api/admin/storage/people', { items: [], next: '' })
      const body = fx.call('GET', '/api/admin/storage').body
      fx.reply('GET', '/api/admin/storage', {
        ...body,
        summary: { ...body.summary, spaces: { local: 0, full: 0, partial: 0, evicted: 0, archived: 0, restoring: 0 } },
      })
    })
    await settle(() => document.querySelectorAll('[data-slot="visual-empty"]').length === 3, 'the empty states')
    const t = visual('spaces')!.textContent + visual('people')!.textContent + visual('where')!.textContent
    expect(t).toContain(tg.visuals.spaces.empty)
    expect(t).toContain(tg.visuals.people.empty)
    expect(t).toContain(tg.visuals.where.empty)
  })

  it('leaves out, without a word, the part a list the caller may not read would draw', async () => {
    await open(scene, (fx) => {
      fx.fail('GET', '/api/admin/storage/people', 403, { code: 'forbidden' })
      fx.fail('GET', '/api/admin/dashboard', 403, { code: 'forbidden' })
    })
    await settle(() => visual('spaces')?.querySelector('[data-slot="largest-spaces"]') != null, 'the spaces')
    expect(visual('people')).toBeNull()
    expect(visual('trend')).toBeNull()
    expect(visual('where')).not.toBeNull()
    expect(document.querySelector('[data-slot="visual-failed"]')).toBeNull()
  })

  it('has no section at all when every part is forbidden', async () => {
    await open(undefined, (fx) => {
      fx.fail('GET', '/api/admin/spaces', 403, { code: 'forbidden' })
      fx.fail('GET', '/api/admin/storage/people', 403, { code: 'forbidden' })
      fx.fail('GET', '/api/admin/dashboard', 403, { code: 'forbidden' })
      const body = fx.call('GET', '/api/admin/storage').body
      const { summary: _s, ...rest } = body
      void _s
      fx.reply('GET', '/api/admin/storage', rest)
    })
    // After the refusals have been handled, not when the last request is sent: every read has been asked for and none
    // is on its way, and nothing of the part is waiting.
    await settle(
      () =>
        m!.requests.some((r) => r.url.startsWith('/api/admin/dashboard')) &&
        m!.qc.isFetching() === 0 &&
        document.querySelector('[data-slot="visual-loading"]') === null,
      'every read answered',
    )
    expect(document.querySelector('[data-slot="storage-visuals"]')).toBeNull()
    expect(document.body.textContent).not.toContain(tg.visuals.title)
  })

  it('draws a tenant’s console from the tenant’s own reads, sent with the scope', async () => {
    await open(
      (d) => {
        scene(d)
        addTenant(d, 'acme', 'Acme')
      },
      undefined,
      `/admin/t/${TENANT}/storage/manage`,
    )
    await settle(() => visual('spaces') !== null, 'the part')
    expect(
      m!.requests.filter((r) => r.url.startsWith('/api/admin/spaces?') && r.url.includes('sort=bytes')).length,
    ).toBeGreaterThan(0)
  })
})

describe('"View all" on the spaces list', () => {
  it('opens the list sorted by size, largest first', async () => {
    m = await mount(routes, {
      signIn: true,
      fixtures: { mode: 'accounts', data: scene },
      entries: () => ['/admin/spaces/all?sort=bytes&order=desc'],
    })
    await settle(
      () =>
        m!.requests.some((r) => {
          const q = new URL(r.url, 'http://x')
          return (
            q.pathname === '/api/admin/spaces' &&
            q.searchParams.get('sort') === 'bytes' &&
            q.searchParams.get('order') === 'desc'
          )
        }),
      'the sorted list',
    )
  })
})
