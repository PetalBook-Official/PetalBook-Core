// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { MemoryRouter } from 'react-router'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { TopBar } from '@/components/layout/TopBar'
import { FOLD_MAX } from '@/components/layout/topBarFold'
import { SidebarProvider } from '@/components/ui/sidebar'
import { exitGhostSwitch } from '@/components/ui/exitGhost'
import { installFakeShell, type FakeShell } from '@/testing/fakeShell'

// Below 768 px the bell draws nothing.
const bell = vi.hoisted(() => ({ on: true }))
vi.mock('@/components/notifications/NotificationBell', () => ({
  NotificationBell: () => (bell.on ? <i data-testid="bell" /> : null),
}))

let fake: FakeShell | null = null
let root: Root | null = null
let host: HTMLElement | null = null
afterEach(() => {
  act(() => root?.unmount())
  host?.remove()
  fake?.remove()
  fake = root = host = null
  bell.on = true
  exitGhostSwitch.off = true
  delete (Element.prototype as { animate?: unknown }).animate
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

// A group with nothing in it is not laid out (bars.css), and nothing measures in it.
describe('the first download on a phone, where the icon has its group to itself', () => {
  const group = () => host!.querySelector<HTMLElement>('header [data-slot="bar-group"]')!
  const tell = (state: string) => act(async () => fake!.emit('downloads.changed', { state, progress: null }))
  let played: { el: Element; frames: Keyframe[]; canceled: boolean; finish: () => void }[] = []
  const phone = async () => {
    played = []
    bell.on = false
    exitGhostSwitch.off = false
    vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockImplementation(function (this: HTMLElement) {
      return this.closest('[data-slot="bar-group"]')?.getAttribute('data-n') === '0' ? 0 : 44
    })
    Object.assign(Element.prototype, {
      animate(this: Element, frames: Keyframe[]) {
        const m = { onfinish: null as null | (() => void), canceled: false }
        const entry = { el: this, frames, canceled: false, finish: () => m.onfinish?.() }
        played.push(entry)
        return Object.assign(m, { cancel: () => void (entry.canceled = true) })
      },
    })
    await mount(false, 375)
  }

  it('has its group shown at once, and the group comes with it', async () => {
    await phone()
    expect(group().dataset.n).toBe('1')
    const come = played.filter((p) => p.el === group())
    expect(come).toHaveLength(1)
    expect(come[0].frames[0]).toMatchObject({ width: '0px', opacity: '0' })
    expect(come[0].frames[1]).toMatchObject({ width: '44px', opacity: '1' })
  })

  it('goes with its group, of which nothing is left', async () => {
    await phone()
    await tell('none')
    const gone = played.at(-1)!
    expect(gone.el).toBe(group())
    expect(gone.frames[1]).toMatchObject({ width: '0px', opacity: '0' })
    await act(async () => gone.finish())
    expect(group().dataset.n).toBe('0')
    expect(group().childElementCount).toBe(0)
    // What held it shut is let go: the next one to stand there is seen.
    expect(gone.canceled).toBe(true)
  })
})
