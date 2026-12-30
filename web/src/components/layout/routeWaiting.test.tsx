// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest'
import { act, useRef } from 'react'
import { createRoot } from 'react-dom/client'
import { Route, Routes } from 'react-router'
import { SidebarProvider } from '@/components/ui/sidebar'
import NotificationsPage from '@/components/notifications/NotificationsPage'
import { useScrollCurrentIntoView } from '@/components/ui/scroll-fade'
import { invitedBy } from '@/api/fixtures/data/scenes'
import { exitGhostSwitch } from '@/components/ui/exitGhost'
import { click, installDomShims, mount, settle, type FxMounted } from '@/testing/harness'
import { PAGE_ICONS } from '@/lib/pageIcons'
import { setWidth } from '@/testing/phoneApp'
import { t } from '@/i18n'
import { OverDrop, OverTodos, RouteWaiting } from './RouteWaiting'
import { SpaceGate } from './SpaceGate'

// While a page is waited for, what the page before it and the page itself both have stays where it is
// (docs/design/motion.md, "What was waited for").

beforeAll(installDomShims)
beforeEach(() => localStorage.clear())

let m: FxMounted | undefined
afterEach(async () => {
  await m?.unmount()
  m = undefined
  exitGhostSwitch.off = true
  vi.restoreAllMocks()
})

const bars = () => [...document.querySelectorAll('header')]
const inBar = (what: string) => document.querySelector(`header ${what}`)

describe('a page whose code is being read', () => {
  it('has its bar with its name, the button of the sidebar and the bell, and its placeholder below', async () => {
    m = await mount(
      <SidebarProvider>
        <RouteWaiting kind="narrow" title={() => 'To-dos'} icon={PAGE_ICONS.todos} above={<OverTodos />} />
      </SidebarProvider>,
      { signIn: true, fixtures: { mode: 'accounts' } },
    )
    await settle(() => inBar('[data-slot="bell"]') !== null, 'the bell')
    expect(bars()).toHaveLength(1)
    expect(inBar('h1')?.textContent).toBe('To-dos')
    // From 768 px a list has no way back in its bar.
    expect(inBar('[data-slot="bar-back"]')).toBeNull()
    expect(inBar('[data-slot="skeleton"]')).toBeNull()
    expect(document.querySelectorAll('[data-slot="skeleton"]').length).toBeGreaterThan(3)
  })

  it('has the same Back on a phone where the page will', async () => {
    const media = window.matchMedia
    setWidth(390)
    onTestFinished(() => {
      window.matchMedia = media
      vi.unstubAllGlobals()
    })
    m = await mount(
      <SidebarProvider>
        <RouteWaiting kind="narrow" title={() => 'To-dos'} icon={PAGE_ICONS.todos} />
      </SidebarProvider>,
      { signIn: true, entries: ['/todos'], fixtures: { mode: 'accounts' } },
    )
    expect(inBar('[data-slot="bar-back"]')?.getAttribute('aria-label')).toBe(t.nav.backTo)
    // The name is where the page will have it, over the list, and not in the bar.
    expect(inBar('h1')).toBeNull()
    expect(document.querySelector('[data-slot="page-heading"] h1')?.textContent).toBe('To-dos')
  })

  it.each(['list', 'import'] as const)('has the name over its placeholder on a phone (%s)', async (kind) => {
    const media = window.matchMedia
    setWidth(390)
    onTestFinished(() => {
      window.matchMedia = media
      vi.unstubAllGlobals()
    })
    m = await mount(
      <SidebarProvider>
        <RouteWaiting kind={kind} title={() => 'Tags'} icon={PAGE_ICONS.tags} />
      </SidebarProvider>,
      { signIn: true, fixtures: { mode: 'accounts' } },
    )
    expect(inBar('h1')).toBeNull()
    expect(document.querySelector('[data-slot="page-heading"] h1')?.textContent).toBe('Tags')
  })

  it('asks for nothing of its own', async () => {
    m = await mount(
      <SidebarProvider>
        <RouteWaiting kind="narrow" title={() => 'Drop'} icon={PAGE_ICONS.drop} above={<OverDrop />} />
      </SidebarProvider>,
      { signIn: true, fixtures: { mode: 'accounts' } },
    )
    await settle(() => inBar('[data-slot="bell"]') !== null, 'the bell')
    expect(m.requests.filter((r) => r.url.startsWith('/api/drop'))).toEqual([])
  })
})

describe('a space that is not known yet', () => {
  const gate = (bare: boolean) => (
    <Routes>
      <Route path="/s/:space" element={<SpaceGate bare={bare} />}>
        <Route index element={<p data-testid="page">page</p>} />
      </Route>
    </Routes>
  )
  const held = { signIn: true, fixtures: { mode: 'accounts' as const }, entries: ['/s/default'] }
  const delay = (_method: string, url: string) => (/^\/api\/spaces(\?|$)/.test(url) ? Infinity : 0)

  it('keeps the bar', async () => {
    m = await mount(<SidebarProvider>{gate(false)}</SidebarProvider>, { ...held, delay })
    await settle(() => inBar('[data-slot="bell"]') !== null, 'the bell')
    expect(document.querySelector('[data-testid="page"]')).toBeNull()
  })

  it('has none where no app is around it (the print view), and does not need the sidebar', async () => {
    m = await mount(gate(true), { ...held, delay })
    await settle(() => m!.requests.some((r) => /^\/api\/spaces(\?|$)/.test(r.url)), 'the question')
    expect(bars()).toEqual([])
  })
})

describe('another filter of the notifications', () => {
  it('keeps the rows until the answer is there', async () => {
    let hold = false
    m = await mount(
      <SidebarProvider>
        <NotificationsPage />
      </SidebarProvider>,
      {
        signIn: true,
        fixtures: { mode: 'accounts' },
        entries: (fx) => (invitedBy(fx, 'sharer', 'editor', '团队'), ['/notifications']),
        delay: (_method, url) => (hold && url.startsWith('/api/notifications') ? Infinity : 0),
      },
    )
    const rows = () => document.querySelectorAll('main [data-slot="notification"]').length
    await settle(() => rows() === 1, 'the row')
    hold = true
    const before = m.requests.length
    await click(document.querySelector('[data-filter="unread"]'))
    await settle(() => m!.requests.slice(before).some((r) => r.url.includes('unread')), 'the question')
    expect(rows()).toBe(1)
    expect(document.querySelector('main [aria-busy="true"]')).not.toBeNull()
    expect(document.querySelector('main [data-slot="skeleton"]')).toBeNull()
  })
})

describe('a strip of tabs', () => {
  function Strip({ on }: { on: number }) {
    const ref = useRef<HTMLDivElement>(null)
    useScrollCurrentIntoView(ref)
    return (
      <div ref={ref}>
        {[0, 1, 2].map((i) => (
          <a key={i} aria-current={i === on ? 'page' : undefined}>
            {i}
          </a>
        ))}
      </div>
    )
  }

  it('has the current tab in view at once, and goes to another one that is chosen; at once with less motion', async () => {
    exitGhostSwitch.off = false
    let less = false
    vi.spyOn(window, 'matchMedia').mockImplementation(
      (q: string) => ({ matches: less && q.includes('reduced-motion'), media: q }) as MediaQueryList,
    )
    const animate = Object.getOwnPropertyDescriptor(Element.prototype, 'animate')
    Object.assign(Element.prototype, { animate: () => ({}) })
    vi.spyOn(Element.prototype, 'getClientRects').mockReturnValue([{}] as unknown as DOMRectList)
    const seen: unknown[] = []
    Element.prototype.scrollTo = function (this: Element, o?: unknown) {
      seen.push([this.querySelector('[aria-current]')?.textContent, (o as ScrollToOptions).behavior])
    } as typeof Element.prototype.scrollTo
    const host = document.body.appendChild(document.createElement('div'))
    const root = createRoot(host)
    await act(async () => root.render(<Strip on={0} />))
    await act(async () => root.render(<Strip on={2} />))
    less = true
    await act(async () => root.render(<Strip on={1} />))
    expect(seen).toEqual([
      ['0', 'auto'],
      ['2', 'smooth'],
      ['1', 'auto'],
    ])
    await act(async () => root.unmount())
    host.remove()
    if (animate) Object.defineProperty(Element.prototype, 'animate', animate)
    else delete (Element.prototype as { animate?: unknown }).animate
  })
})
