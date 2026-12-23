// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { MemoryRouter, Route, Routes, useNavigate, type NavigateFunction } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { exitGhostSwitch } from '@/components/ui/exitGhost'
import { installDomShims } from '@/testing/harness'
import { setWidth } from '@/testing/phoneApp'
import { TopBar } from './TopBar'

// Each page draws a bar of its own: what stands in both goes from where it was to where it is, and nothing jumps.

vi.mock('@/components/notifications/NotificationBell', () => ({ NotificationBell: () => null }))
vi.mock('./SidebarToggle', () => ({ SidebarToggle: () => null }))

installDomShims()

let root: Root
let host: HTMLElement
let go: NavigateFunction
let still = false
const moved: { what: string; frames: Keyframe[] }[] = []
const real = { media: window.matchMedia, rect: Element.prototype.getBoundingClientRect }
// jsdom lays nothing out: a list's name is in the middle, a document's beside Back.
const at = (el: Element) => {
  const bar = el.closest('header')
  if (el === bar) return 0
  const slot = (el as HTMLElement).dataset.slot
  if (slot === 'bar-back') return 12
  if (slot === 'bar-name') return bar!.hasAttribute('data-centered') ? 150 : 56
  return 0
}

beforeEach(async () => {
  moved.length = 0
  still = false
  setWidth(390)
  const media = window.matchMedia
  window.matchMedia = ((q: string) =>
    q.includes('reduced-motion') ? { ...media(q), matches: still } : media(q)) as typeof window.matchMedia
  Element.prototype.getBoundingClientRect = function (this: Element) {
    return new DOMRect(at(this), 0, 0, 0)
  }
  Element.prototype.animate = function (this: HTMLElement, frames: Keyframe[]) {
    moved.push({ what: this.dataset.slot ?? '', frames })
    return { cancel() {}, playState: 'finished' } as unknown as Animation
  } as typeof Element.prototype.animate
  exitGhostSwitch.off = false
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
  function Pages() {
    go = useNavigate()
    return (
      <Routes>
        <Route path="/s/a/recent" element={<TopBar key="list">Recent</TopBar>} />
        <Route path="/s/a/p/1" element={<TopBar key="page">Page</TopBar>} />
        <Route path="/s/a/p/2" element={<p>no bar</p>} />
        {/* One bar kept over both, as a page that changes under it. */}
        <Route path="/s/a/f" element={<TopBar key="kept">Folder</TopBar>} />
        <Route path="/s/a/p/3" element={<TopBar key="kept">Folder</TopBar>} />
      </Routes>
    )
  }
  await act(async () =>
    root.render(
      <MemoryRouter initialEntries={['/s/a/recent']}>
        <Pages />
      </MemoryRouter>,
    ),
  )
})
afterEach(async () => {
  await act(async () => root.unmount())
  host.remove()
  exitGhostSwitch.off = true
  window.matchMedia = real.media
  Element.prototype.getBoundingClientRect = real.rect
  delete (Element.prototype as { animate?: unknown }).animate
  vi.unstubAllGlobals()
})

const to = (path: string) => act(async () => void (await go(path)))
const of = (what: string) => moved.filter((m) => m.what === what).map((m) => m.frames[0])

describe('from one page’s bar to the next', () => {
  it('takes the name from where it was, and brings Back in', async () => {
    moved.length = 0
    await to('/s/a/p/1')
    expect(of('bar-name')).toContainEqual({ translate: '94px 0' })
    expect(of('bar-back')).toContainEqual({ opacity: 0, translate: '-8px 0' })
  })

  it('takes it back to the middle', async () => {
    await to('/s/a/p/1')
    moved.length = 0
    await to('/s/a/recent')
    expect(of('bar-name')).toContainEqual({ translate: '-94px 0' })
  })

  it('does not start from a place left long ago', async () => {
    let now = 1000
    const clock = vi.spyOn(performance, 'now').mockImplementation(() => now)
    await to('/s/a/p/2')
    now += 101
    moved.length = 0
    await to('/s/a/p/1')
    expect(of('bar-name')).toEqual([])
    clock.mockRestore()
  })

  it('moves inside a bar that stays, as its page changes', async () => {
    await to('/s/a/f')
    moved.length = 0
    await to('/s/a/p/3')
    expect(of('bar-name')).toContainEqual({ translate: '94px 0' })
  })

  // The name goes 44 px on as the button comes in before it.
  const intoTheBar = async () => {
    moved.length = 0
    const rect = Element.prototype.getBoundingClientRect
    Element.prototype.getBoundingClientRect = function (this: Element) {
      const r = rect.call(this)
      return new DOMRect((this as HTMLElement).dataset.slot === 'bar-name' ? r.x + 44 : r.x, 0, 0, 0)
    }
    await act(async () => void host.querySelector('header')!.prepend(document.createElement('i')))
    return of('bar-name')
  }

  it('moves as something comes into the bar, such as the sidebar’s button', async () => {
    expect(await intoTheBar()).toContainEqual({ translate: '-44px 0' })
  })

  it('moves nothing for a mouse on a wide screen', async () => {
    await act(async () => setWidth(1024, false))
    expect(await intoTheBar()).toEqual([])
  })

  it('moves nothing for less motion', async () => {
    still = true
    moved.length = 0
    await to('/s/a/p/1')
    expect(of('bar-name').concat(of('bar-back'))).toEqual([])
  })
})
