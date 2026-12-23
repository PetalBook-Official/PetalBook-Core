// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { MemoryRouter } from 'react-router'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { TopBar } from '@/components/layout/TopBar'
import { FOLD_MAX } from '@/components/layout/topBarFold'
import { SidebarProvider } from '@/components/ui/sidebar'
import { installFakeShell, type FakeShell } from '@/testing/fakeShell'

vi.mock('@/components/notifications/NotificationBell', () => ({ NotificationBell: () => <i data-testid="bell" /> }))

let fake: FakeShell | null = null
let root: Root | null = null
let host: HTMLElement | null = null
afterEach(() => {
  act(() => root?.unmount())
  host?.remove()
  fake?.remove()
  fake = root = host = null
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

async function mount(open: boolean, width: number) {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  vi.stubGlobal('innerWidth', width)
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: width < 768 && query.includes('max-width'),
    addEventListener() {},
    removeEventListener() {},
  }))
  // Nothing ever fits: the bar folds as far as it can.
  vi.spyOn(Element.prototype, 'scrollWidth', 'get').mockReturnValue(1000)
  fake = installFakeShell({ calls: ['downloads.show'], events: ['downloads.changed'] })
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
  await act(async () =>
    root!.render(
      <MemoryRouter>
        <SidebarProvider defaultOpen={open}>
          <TopBar actions={<button type="button">action</button>}>title</TopBar>
        </SidebarProvider>
      </MemoryRouter>,
    ),
  )
  await act(async () => fake!.emit('downloads.changed', { state: 'idle', progress: null }))
}

describe('the place of the download icon', () => {
  it.each([
    ['with the sidebar open', true, 1280, false],
    ['with the sidebar shut', false, 1280, true],
    ['on a phone 320 px wide', false, 320, true],
  ])('is in the bar itself %s', async (_, open, width, toggle) => {
    await mount(open, width)
    const bar = host!.querySelector('header')!
    expect(bar.dataset.fold).toBe(String(FOLD_MAX))
    expect(bar.querySelector('[data-slot="sidebar-trigger"]') !== null).toBe(toggle)
    const icon = bar.querySelector('button[data-slot="downloads"]')!
    expect(icon).not.toBeNull()
    expect(icon.closest('[role="menu"]')).toBeNull()
    // No step of the folding hides it or what it stands in.
    for (let el: Element = icon; el !== bar; el = el.parentElement!)
      expect(el.getAttribute('class') ?? '').not.toMatch(/(^| )(@|fold-\d:|max-)[^ ]*hidden/)
  })
})
