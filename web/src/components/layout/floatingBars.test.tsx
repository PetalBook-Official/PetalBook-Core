// @vitest-environment jsdom
import { act, useState, type ReactNode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { hideFrom } from './topBarFold'
import { BarGroup, BarStrip } from './BarStrip'
import { TopBar } from './TopBar'
import { topBarButton } from './topBarStyles'
import { installDomShims } from '@/testing/harness'

vi.mock('@/components/notifications/NotificationBell', () => ({ NotificationBell: () => <i data-testid="bell" /> }))
vi.mock('@/components/downloads/DownloadsButton', () => ({ DownloadsButton: () => null }))
vi.mock('./SidebarToggle', () => ({ SidebarToggle: () => null }))
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

// What bars.css goes by, which no layout is needed for: how many a group shows, and whether something is under a bar.

installDomShims()

let host: HTMLElement
let root: Root
let scrollY = 0
beforeEach(() => {
  host = document.body.appendChild(document.createElement('div'))
  root = createRoot(host)
  scrollY = 0
  Object.defineProperty(window, 'scrollY', { get: () => scrollY, configurable: true })
})
afterEach(() => {
  act(() => root.unmount())
  host.remove()
  vi.restoreAllMocks()
})
const draw = (el: ReactNode) => root.render(<MemoryRouter>{el}</MemoryRouter>)
const q = (s: string) => host.querySelector<HTMLElement>(s)!
const scrolled = (s: string) => q(s).hasAttribute('data-scrolled')
const scrollWindow = (y: number) =>
  act(async () => {
    scrollY = y
    document.dispatchEvent(new Event('scroll'))
  })
const scrollBox = (el: HTMLElement, top: number) =>
  act(async () => {
    el.scrollTop = top
    el.dispatchEvent(new Event('scroll'))
  })

describe('a group of the bar', () => {
  it('says how many it shows, so that one alone is a circle', async () => {
    await act(async () =>
      draw(
        <TopBar
          actions={
            <BarGroup>
              <button className={topBarButton}>a</button>
              <button style={{ display: 'none' }}>folded away</button>
              <span style={{ position: 'fixed' }}>a guard of an open menu</span>
            </BarGroup>
          }
        />,
      ),
    )
    const [actions, bell] = host.querySelectorAll<HTMLElement>('[data-slot="bar-group"]')
    expect(actions!.dataset.n).toBe('1')
    expect(bell!.dataset.n).toBe('1')
    expect(hideFrom[1]).toBe('fold-1:hidden')
  })
})

describe('what is under a bar', () => {
  it('is said once the page is scrolled, and not where another bar stands under it', async () => {
    let cover: (on: boolean) => void = () => {}
    function Page() {
      const [on, setOn] = useState(false)
      cover = setOn
      return <TopBar under={on ? () => null : undefined} />
    }
    await act(async () => draw(<Page />))
    expect(scrolled('header')).toBe(false)
    await scrollWindow(40)
    expect(scrolled('header')).toBe(true)
    await act(async () => cover(true))
    expect(scrolled('header')).toBe(false)
    await act(async () => cover(false))
    await scrollWindow(0)
    expect(scrolled('header')).toBe(false)
  })

  it('is what scrolls in the editor’s own scroller while the page does not', async () => {
    await act(async () =>
      draw(
        <div>
          <TopBar />
          <div data-keyboard-scroller />
        </div>,
      ),
    )
    await scrollBox(q('[data-keyboard-scroller]'), 30)
    expect(scrolled('header')).toBe(true)
  })

  it('of a panel is what scrolls in the panel, whatever the page behind it does', async () => {
    await act(async () =>
      draw(
        <div>
          <TopBar variant="panel" />
          <div data-keyboard-scroller />
        </div>,
      ),
    )
    await scrollWindow(40)
    expect(scrolled('header')).toBe(false)
    await scrollBox(q('[data-keyboard-scroller]'), 30)
    expect(scrolled('header')).toBe(true)
  })

  it('of a strip in a pane is the pane', async () => {
    await act(async () =>
      draw(
        <div data-testid="pane">
          <BarStrip under={(bar) => ({ box: bar.parentElement, window: false })} />
        </div>,
      ),
    )
    await scrollBox(q('[data-testid="pane"]'), 5)
    expect(scrolled('.bar-strip')).toBe(true)
    await scrollBox(q('[data-testid="pane"]'), 0)
    expect(scrolled('.bar-strip')).toBe(false)
  })
})
