// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { Route, Routes } from 'react-router'
import { api, ApiError } from '@/api/client'
import { SidebarProvider } from '@/components/ui/sidebar'
import { TopBar } from '@/components/layout/TopBar'
import { tmo } from '@/i18n/moderation'
import { tn } from '@/i18n/notify'
import { click, installDomShims, locationText, mount, settle, type FxMounted } from '@/testing/harness'
import { addNotification, addProblems } from '@/api/fixtures/data/area'
import { invitedBy, shareSpace } from '@/api/fixtures/data/scenes'
import type { FixtureServer } from '@/api/fixtures/server'
import NotificationsPage from './NotificationsPage'
import { expectCompactHit } from '@/testing/touch'

beforeAll(installDomShims)
beforeEach(() => localStorage.clear())

let m: FxMounted | undefined
afterEach(async () => {
  await m?.unmount()
  m = undefined
  vi.restoreAllMocks()
})

const routes = (
  <SidebarProvider>
    <Routes>
      <Route
        path="/"
        element={
          <>
            <TopBar />
            <p data-testid="home">home</p>
          </>
        }
      />
      <Route path="/notifications" element={<NotificationsPage />} />
      <Route path="/s/:space/check" element={<p data-testid="check">check</p>} />
      <Route path="/s/:space" element={<p data-testid="space">space</p>} />
      <Route path="/settings/:section" element={<p data-testid="settings">settings</p>} />
    </Routes>
  </SidebarProvider>
)

// A phone, which has the bar at the bottom.
const onAPhone = () =>
  vi.spyOn(window, 'matchMedia').mockImplementation(
    (q: string) =>
      ({
        matches: q.includes('max-width: 767px'),
        media: q,
        addEventListener: () => {},
        removeEventListener: () => {},
      }) as unknown as MediaQueryList,
  )

const bell = () => document.querySelector<HTMLElement>('[data-slot="bell"]')
const dot = () => document.querySelector<HTMLElement>('[data-slot="bell-dot"]')
const panel = () => document.querySelector<HTMLElement>('[data-slot="bell-panel"]')
const rows = () => [...document.querySelectorAll<HTMLElement>('[data-slot="notification"]')]
const text = () => document.body.textContent ?? ''
const filter = (f: string) => document.querySelector<HTMLElement>(`[data-filter="${f}"]`)
const dotShown = () => dot()?.className.includes('opacity-100') ?? false

const invited = (fx: FixtureServer, who = 'sharer', role: 'owner' | 'editor' | 'viewer' = 'editor', at?: string) =>
  invitedBy(fx, who, role, '团队', at)

async function open(entries: (server: FixtureServer) => string[]) {
  m = await mount(routes, { signIn: true, fixtures: { mode: 'accounts' }, entries })
  await settle(() => bell() !== null, 'the bell')
}

// jsdom has no media queries: this makes the phone-width one match.
function phone(on: boolean) {
  vi.spyOn(window, 'matchMedia').mockImplementation(
    (q: string) =>
      ({
        matches: on && q.includes('max-width'),
        media: q,
        addEventListener() {},
        removeEventListener() {},
        addListener() {},
        removeListener() {},
        dispatchEvent: () => false,
        onchange: null,
      }) as unknown as MediaQueryList,
  )
}

describe('the bell', () => {
  it('has no dot while nothing is unread, and says how many when something is', async () => {
    await open(() => ['/'])
    await settle(() => bell()!.getAttribute('aria-label') === tn.bell.label, 'the plain label')
    expect(dotShown()).toBe(false)
    const { space } = invited(m!.fx)
    expect(space).toBeTruthy()
    await m!.qc.invalidateQueries({ queryKey: ['notifications'] })
    await settle(() => bell()!.getAttribute('aria-label') === tn.bell.unread(1), 'one unread')
    expect(dotShown()).toBe(true)
  })

  it('opens a popover with the latest items: title, body, when, and a dot while unread', async () => {
    await open((server) => (invited(server), ['/']))
    await settle(() => dotShown(), 'the dot')
    await click(bell())
    await settle(() => rows().length === 1, 'the item')
    const row = rows()[0]
    expect(row.dataset.unread).toBe('true')
    expect(row.textContent).toContain('名 sharer 把你加入了「团队」')
    expect(row.textContent).toContain('你在该空间的角色是编辑者')
    expect(row.querySelector('[data-slot="notification-dot"]')!.className).toContain('bg-destructive')
    expect(panel()!.textContent).toContain(tn.markAll)
    expect(panel()!.textContent).toContain(tn.viewAll)
    // Both are at least 44px to touch (a tablet gets the popover too), and keep their size for a mouse.
    const markAll = [...panel()!.querySelectorAll('button')].find((b) => b.textContent === tn.markAll)!
    const viewAll = [...panel()!.querySelectorAll('a')].find((a) => a.textContent === tn.viewAll)!
    for (const el of [markAll, viewAll]) {
      expectCompactHit(el)
      expect(el.className).toMatch(/\bh-8\b/)
    }
  })

  it('"mark all as read" clears the dot and the unread marks', async () => {
    await open((server) => (invited(server), ['/']))
    await settle(() => dotShown(), 'the dot')
    await click(bell())
    await settle(() => rows().length === 1, 'the item')
    await click([...panel()!.querySelectorAll('button')].find((b) => b.textContent === tn.markAll))
    await settle(() => !dotShown() && rows()[0]?.dataset.unread === 'false', 'everything read')
    expect(bell()!.getAttribute('aria-label')).toBe(tn.bell.label)
    expect(m!.requests.some((r) => r.method === 'POST' && r.url === '/api/notifications/read-all')).toBe(true)
  })

  it('clicking an item goes to its target and marks it read', async () => {
    let space = ''
    await open((server) => ((space = invited(server).space), ['/']))
    await settle(() => dotShown(), 'the dot')
    await click(bell())
    await settle(() => rows().length === 1, 'the item')
    await click(rows()[0])
    await settle(() => locationText() === `/s/${space}/`, 'the space')
    const sent = m!.requests.find((r) => r.method === 'POST' && r.url === '/api/notifications/read')
    expect(sent).toBeTruthy()
    await settle(() => m!.qc.getQueryData<number>(['notifications', 'unread']) === 0, 'the count')
  })

  it('"see all" goes to the full page', async () => {
    await open((server) => (invited(server), ['/']))
    await click(bell())
    await settle(() => panel() !== null, 'the popover')
    await click([...panel()!.querySelectorAll('a')].find((a) => a.textContent === tn.viewAll))
    await settle(() => locationText() === '/notifications', 'the page')
  })

  it('says so when there is nothing, with what would be told here', async () => {
    await open(() => ['/'])
    await click(bell())
    await settle(() => panel()?.textContent?.includes(tn.empty) === true, 'the empty popover')
    expect(panel()!.textContent).toContain(tn.emptyHelp)
  })

  it('is not there on a phone, where the bar at the bottom has the count', async () => {
    phone(true)
    m = await mount(routes, { signIn: true, fixtures: { mode: 'accounts' }, entries: ['/'] })
    await settle(() => document.querySelector('[data-testid="home"]') !== null, 'the page')
    expect(bell()).toBeNull()
  })

  it('is not there for someone who is not signed in', async () => {
    m = await mount(routes, { fixtures: { mode: 'accounts' }, entries: ['/'] })
    await settle(() => document.querySelector('[data-testid="home"]') !== null, 'the page')
    expect(bell()).toBeNull()
  })

  it('is 44 px to touch (the tap area the owner asked for) and 36 px for a mouse (a little smaller, also asked)', async () => {
    await open(() => ['/'])
    expectCompactHit(bell())
    expect(bell()!.className).toMatch(/(^| )size-9( |$)/)
  })
})

describe('the full page', () => {
  // Two invitations, the second one later: the first is to 团队, the second to 第二个.
  const scene = (fx: FixtureServer) => {
    invited(fx, 'sharer', 'editor', '2026-11-25T10:00:00Z')
    const second = shareSpace(fx, 'owner', '第二个', 'second')
    addNotification(
      fx.data,
      'invite',
      second.space,
      { space: '第二个', role: 'owner', by: '名 second' },
      '2026-11-25T11:00:00Z',
    )
    return second.space
  }

  it('lists everything newest first, and the filters narrow it by kind', async () => {
    await open((server) => (scene(server), ['/notifications']))
    await settle(() => rows().length === 2, 'two items')
    expect(rows()[0].textContent).toContain('第二个')
    expect(rows()[1].textContent).toContain('团队')
    expect(filter('all')!.getAttribute('aria-pressed')).toBe('true')
    await click(filter('invite'))
    await settle(() => filter('invite')!.getAttribute('aria-pressed') === 'true' && rows().length === 2, 'invitations')
    await click(filter('sync'))
    await settle(() => text().includes(tn.emptyKind), 'no sync notices yet')
    await click(filter('mention'))
    await settle(() => text().includes(tn.emptyKind), 'mentions are reserved: nothing yet')
    expect(locationText()).toContain('show=mention')
  })

  it('says nothing about older notices under a list that could not be read', async () => {
    await open(() => ['/notifications'])
    await settle(() => text().includes(tn.historyHelp), 'the empty list')
    vi.spyOn(api, 'notifications').mockRejectedValue(new ApiError(500, 'internal', 'Broken.'))
    await click(filter('sync'))
    await settle(() => text().includes(tn.loadFailed), 'the failure')
    expect(text()).not.toContain(tn.historyHelp)
  })

  it('shows the problems of a space the person writes in, and leads to the page that lists them', async () => {
    let space = ''
    await open((server) => {
      const shared = invited(server)
      space = shared.space
      // A file that is not a page: the check page lists it.
      addProblems(server.data, shared.data.info, { no_id: 1 })
      return ['/notifications?show=problems']
    })
    await settle(() => rows().length === 1, 'the problem')
    expect(rows()[0].textContent).toContain('「团队」有 1 个问题')
    expect(rows()[0].textContent).toContain(tn.ongoing)
    await click(rows()[0])
    await settle(() => locationText() === `/s/${space}/check`, 'the check page')
  })

  it('pages the history: a button brings the earlier ones', async () => {
    await open((server) => {
      for (let i = 0; i < 23; i++)
        invited(server, `owner${i}`, 'viewer', `2026-11-25T10:${String(i).padStart(2, '0')}:00Z`)
      return ['/notifications']
    })
    await settle(() => rows().length === 20, 'the first page')
    const more = [...document.querySelectorAll('button')].find((b) => b.textContent === tn.more)
    expect(more).toBeTruthy()
    await click(more)
    await settle(() => rows().length === 23, 'the rest')
    expect([...document.querySelectorAll('button')].some((b) => b.textContent === tn.more)).toBe(false)
  })

  it('is a page of its own on a phone, with no arrow back, and the filters scroll sideways in their own row', async () => {
    phone(true)
    m = await mount(routes, {
      signIn: true,
      fixtures: { mode: 'accounts' },
      entries: (server) => (invited(server), ['/notifications']),
    })
    await settle(() => rows().length === 1, 'the item')
    expect(document.querySelector('header a[href="/"]')).toBeNull()
    const group = document.querySelector<HTMLElement>('[role="group"]')!
    expect(group.className).toContain('overflow-x-auto')
    for (const f of document.querySelectorAll<HTMLElement>('[data-filter]'))
      expect(f.className).toContain('pointer-coarse:h-9')
  })

  it('"mark all as read" on the page marks them', async () => {
    await open((server) => (scene(server), ['/notifications']))
    await settle(() => rows().length === 2, 'two items')
    await click([...document.querySelectorAll('button')].find((b) => b.textContent === tn.markAll))
    await settle(() => rows().every((r) => r.dataset.unread === 'false'), 'all read')
    await click(filter('unread'))
    await settle(() => text().includes(tn.emptyUnread), 'nothing unread')
  })
})

describe('the notice of being added to a space', () => {
  it('is a row like the others: reporting is in the menu of the space', async () => {
    await open((server) => (invited(server), ['/notifications']))
    await settle(() => rows().length === 1, 'the item')
    expect(text()).not.toContain(tmo.report.space)
  })
})

describe('the page on a phone', () => {
  it('has no top bar, a heading for a screen reader, and “mark all read” beside the filters', async () => {
    onAPhone()
    m = await mount(routes, {
      signIn: true,
      fixtures: { mode: 'accounts' },
      entries: (fx) => (invited(fx), ['/notifications']),
    })
    await settle(() => rows().length === 1, 'the row')
    expect(document.querySelector('header[data-fold]')).toBeNull()
    expect([...document.querySelectorAll('h1')].map((h) => [h.textContent, h.className])).toEqual([['通知', 'sr-only']])
    const all = [...document.querySelectorAll<HTMLButtonElement>('button')].filter((b) => b.title === '全部标为已读')
    expect(all).toHaveLength(1)
    expect(all[0]!.parentElement!.contains(filter('all'))).toBe(true)
    await click(all[0]!)
    await settle(() => all[0]!.disabled, 'nothing is new')
  })
})
