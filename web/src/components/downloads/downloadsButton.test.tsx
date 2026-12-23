// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { exitGhostSwitch } from '@/components/ui/exitGhost'
import { TopBar } from '@/components/layout/TopBar'
import { t } from '@/i18n'
import { en } from '@/i18n/en-US'
import { zhCN } from '@/i18n/zh-CN'
import { installFakeShell, type FakeShell } from '@/testing/fakeShell'
import { DownloadsButton } from './DownloadsButton'
import { installDomShims } from '@/testing/harness'

vi.mock('@/components/notifications/NotificationBell', () => ({ NotificationBell: () => <i data-testid="bell" /> }))
vi.mock('@/components/layout/SidebarToggle', () => ({ SidebarToggle: () => null }))

const names = t.nav.downloads
const CALLS = ['downloads.state', 'downloads.show']
const EVENTS = ['downloads.changed']

let fake: FakeShell | null = null
let host: HTMLElement | null = null
let root: Root | null = null
afterEach(() => {
  act(() => root?.unmount())
  host?.remove()
  fake?.remove()
  fake = host = root = null
  exitGhostSwitch.off = true
})

function shell(options: Parameters<typeof installFakeShell>[0] = {}) {
  fake = installFakeShell({ calls: CALLS, events: EVENTS, ...options })
  return fake
}

async function mount(node = <DownloadsButton />) {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
  await act(async () => root!.render(<MemoryRouter>{node}</MemoryRouter>))
}

const icon = () => host!.querySelector<HTMLButtonElement>('button[data-slot="downloads"]')
const send = (state: string, progress: number | null = null) =>
  act(async () => fake!.emit('downloads.changed', { state, progress }))
const ring = () => host!.querySelector('[data-slot="downloads-ring"]')

// At once: a describe below keeps the media queries it finds, and puts them back.
installDomShims()

describe('the download icon', () => {
  it('has a name of one form for every state, in both languages', () => {
    const all = (n: typeof en.nav.downloads) => [n.percent(45), n.running, n.paused, n.attention, n.done, n.idle]
    expect(all(en.nav.downloads)).toEqual([
      'Downloads, 45%',
      'Downloads, in progress',
      'Downloads, paused',
      'Downloads, needs attention',
      'Downloads, complete',
      'Downloads',
    ])
    expect(all(zhCN.nav.downloads)).toEqual([
      '下载，45%',
      '下载，进行中',
      '下载，已暂停',
      '下载，需要处理',
      '下载，已完成',
      '下载',
    ])
  })

  it('is not there in a browser, nor in a shell that does not list what it needs', async () => {
    await mount()
    expect(host!.innerHTML).toBe('')
    for (const lacking of [
      { calls: ['downloads.state'] },
      { events: [] },
      { calls: [], events: [] },
    ] satisfies Parameters<typeof installFakeShell>[0][]) {
      act(() => root!.unmount())
      fake?.remove()
      shell({ answers: { 'downloads.state': { state: 'active', progress: 0.5 } }, ...lacking })
      root = createRoot(host!)
      await act(async () => root!.render(<DownloadsButton />))
      expect(host!.innerHTML).toBe('')
      expect(fake!.calls).toEqual([])
    }
  })

  it('asks for the state once, and takes no room while there is nothing', async () => {
    shell({ answers: { 'downloads.state': { state: 'none', progress: null } } })
    await mount()
    expect(fake!.calls).toEqual([{ name: 'downloads.state', payload: {} }])
    expect(host!.innerHTML).toBe('')
  })

  it('shows what the shell answered, and follows its events', async () => {
    shell({ answers: { 'downloads.state': { state: 'active', progress: 0.456 } } })
    await mount()
    expect(icon()!.getAttribute('aria-label')).toBe(names.percent(45))
    expect(ring()!.getAttribute('stroke-dashoffset')).toBe('54.4')
    await send('active')
    expect(icon()!.getAttribute('aria-label')).toBe(names.running)
    expect(ring()!.getAttribute('data-indeterminate')).toBe('true')
    await send('paused', 0.3)
    expect(icon()!.getAttribute('aria-label')).toBe(names.paused)
    // Two solid bars, not their outlines.
    expect(host!.querySelector('[data-mark="paused"]')!.getAttribute('fill')).toBe('currentColor')
    await send('attention', 0.3)
    expect(icon()!.getAttribute('aria-label')).toBe(names.attention)
    expect(host!.querySelector('[data-mark="attention"]')).not.toBeNull()
    await send('done', 1)
    expect(icon()!.getAttribute('aria-label')).toBe(names.done)
    expect(host!.querySelector('[data-mark="done"]')).not.toBeNull()
    await send('none')
    expect(icon()).toBeNull()
  })

  it('stays as a plain arrow while the list has something and nothing is left to say', async () => {
    shell({ answers: { 'downloads.state': { state: 'idle', progress: null } } })
    await mount()
    expect(icon()!.getAttribute('aria-label')).toBe(names.idle)
    expect(icon()!.getAttribute('title')).toBe(names.idle)
    expect(ring()).toBeNull()
    expect(host!.querySelector('[data-mark]')).toBeNull()
    expect(icon()!.querySelectorAll('svg')).toHaveLength(1)
    // Its color is the button's own, as its neighbors'.
    expect(icon()!.innerHTML).not.toMatch(/(text|stroke)-(brand|success|destructive)/)
    await send('none')
    expect(icon()).toBeNull()
  })

  it('takes the ring and the badge out of sight once everything has been looked at', async () => {
    shell()
    await mount()
    await send('done', 1)
    const under = () => host!.querySelector('[data-slot="downloads-under-way"]')!
    expect(under().className).not.toContain('opacity-0')
    await send('idle')
    expect(icon()!.getAttribute('aria-label')).toBe(names.idle)
    // Both are still drawn as they were, to fade: a full ring and a tick, and nothing of it left to see.
    expect(under().className).toContain('opacity-0')
    expect(under().className).toContain('transition-opacity duration-base')
    expect(under().className).toContain('motion-reduce:transition-none')
    expect(ring()!.getAttribute('stroke-dashoffset')).toBe('0')
    expect(under().querySelector('[data-mark="done"]')).not.toBeNull()
    const old = ring()
    await send('active', 0.1)
    expect(under().className).not.toContain('opacity-0')
    expect(under().querySelector('[data-mark]')).toBeNull()
    // A new ring, which does not run back from the full one.
    expect(ring()).not.toBe(old)
    expect(ring()!.getAttribute('stroke-dashoffset')).toBe('90')
  })

  it('works without downloads.state, and ignores what is not a state', async () => {
    shell({ calls: ['downloads.show'] })
    await mount()
    expect(icon()).toBeNull()
    await send('active', 7)
    expect(icon()!.getAttribute('aria-label')).toBe(names.percent(100))
    await act(async () => fake!.emit('downloads.changed', { state: 'files', progress: 'a' }))
    await act(async () => fake!.emit('downloads.changed', null))
    expect(icon()!.getAttribute('aria-label')).toBe(names.percent(100))
  })

  it('does not let a late answer undo a newer event', async () => {
    let answer: (v: unknown) => void = () => {}
    shell({ answers: { 'downloads.state': new Promise((done) => (answer = done)) } })
    await mount()
    await send('paused')
    await act(async () => answer({ state: 'none', progress: null }))
    expect(icon()!.getAttribute('aria-label')).toBe(names.paused)
  })

  it('is there at once on the next page, with no second question', async () => {
    shell({ answers: { 'downloads.state': { state: 'done', progress: null } } })
    await mount()
    act(() => root!.unmount())
    root = createRoot(host!)
    act(() => root!.render(<DownloadsButton />))
    expect(icon()).not.toBeNull()
    expect(fake!.calls).toHaveLength(1)
  })

  it('passes its rectangle and nothing more, on every press', async () => {
    shell()
    await mount()
    await send('active', 0.5)
    icon()!.getBoundingClientRect = () => new DOMRect(900.4, 9.6, 36, 36)
    await act(async () => icon()!.click())
    await act(async () => icon()!.click())
    const show = { name: 'downloads.show', payload: { x: 900, y: 10, width: 36, height: 36 } }
    expect(fake!.calls.filter((c) => c.name === 'downloads.show')).toEqual([show, show])
  })

  it('says nothing when the shell refuses', async () => {
    shell({ reject: true })
    const errors = vi.spyOn(console, 'error')
    await mount()
    await send('active', 0.5)
    await act(async () => icon()!.click())
    expect(errors).not.toHaveBeenCalled()
    errors.mockRestore()
  })

  describe('with motion', () => {
    let reduced = false
    const media = window.matchMedia
    const animate = vi.fn<(frames: Keyframe[], how: KeyframeAnimationOptions) => Animation>()
    // The motions of the room alone, not of what fades inside it.
    const rooms = () => animate.mock.calls.filter(([frames]) => 'width' in frames[0]!)
    beforeEach(() => {
      reduced = false
      animate.mockReset()
      animate.mockImplementation(() => ({ cancel() {}, onfinish: null }) as unknown as Animation)
      Element.prototype.animate = animate as unknown as typeof Element.prototype.animate
      window.matchMedia = ((q: string) => ({
        matches: reduced && q.includes('reduced-motion'),
        addEventListener() {},
        removeEventListener() {},
      })) as unknown as typeof window.matchMedia
      exitGhostSwitch.off = false
    })
    afterEach(() => {
      window.matchMedia = media
      delete (Element.prototype as { animate?: unknown }).animate
      vi.restoreAllMocks()
    })

    it('comes and goes in 200 ms, the room with it, and at once with less motion', async () => {
      vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(36)
      shell()
      await mount()
      await send('active', 0.1)
      expect(rooms()).toHaveLength(1)
      // Both ends are lengths: a browser does not run a width to `auto`, it jumps.
      expect(rooms()[0]![0]).toMatchObject([
        { width: '0px', opacity: '0' },
        { width: '36px', opacity: '1' },
      ])
      expect(rooms()[0]![1].duration).toBe(200)
      const opened = animate.mock.results[0]!.value as Animation
      await act(async () => opened.onfinish!(new Event('finish') as AnimationPlaybackEvent))
      await send('active', 0.2)
      expect(animate).toHaveBeenCalledTimes(1)
      await send('none')
      expect(rooms()).toHaveLength(2)
      expect(rooms()[1]![0]).toMatchObject([{ width: '36px' }, { width: '0px' }])
      expect(rooms()[1]![1].duration).toBe(200)
      // While it goes it is for the eye alone, and the end of the motion takes it out.
      const leaving = host!.querySelector('[data-slot="downloads-room"]')!
      expect(leaving.hasAttribute('inert')).toBe(true)
      expect(leaving.getAttribute('aria-hidden')).toBe('true')
      const m = animate.mock.results.at(-1)!.value as Animation
      await act(async () => m.onfinish!(new Event('finish') as AnimationPlaybackEvent))
      expect(host!.innerHTML).toBe('')
      reduced = true
      await send('paused')
      await send('none')
      expect(rooms()).toHaveLength(2)
      expect(host!.innerHTML).toBe('')
    })

    it('goes on from where it is when it is turned round halfway', async () => {
      shell()
      await mount()
      await send('active', 0.1)
      // Halfway, as the browser would say it, for as long as the motion is not canceled.
      const el = host!.querySelector<HTMLElement>('[data-slot="downloads-room"]')!
      Object.assign(el.style, { width: '20px', marginRight: '-3px', opacity: '0.5' })
      const m = animate.mock.results[0]!.value as Animation
      m.cancel = () => void Object.assign(el.style, { width: '', marginRight: '', opacity: '' })
      await send('none')
      expect(rooms()[1]![0][0]).toEqual({ width: '20px', marginRight: '-3px', opacity: '0.5' })
      // The end of a motion that was cut short takes nothing out.
      await send('paused')
      const cut = animate.mock.results[1]!.value as Animation
      await act(async () => cut.onfinish?.(new Event('finish') as AnimationPlaybackEvent))
      expect(icon()).not.toBeNull()
    })

    it('closes no gap where nothing stands beside it', async () => {
      shell()
      await mount()
      host!.style.columnGap = '6px'
      await send('active', 0.1)
      expect(rooms()[0]![0][0]).toMatchObject({ marginRight: '0px' })
      act(() => root!.render(<></>))
      act(() =>
        root!.render(
          <>
            <DownloadsButton />
            <i />
          </>,
        ),
      )
      await send('none')
      expect(rooms()[1]![0][1]).toMatchObject({ marginRight: '-6px' })
    })

    it('fades from done to the plain arrow, where it stands', async () => {
      shell()
      await mount()
      await send('done', 1)
      animate.mockClear()
      await send('idle')
      expect(animate.mock.calls.map(([f, how]) => [f[0], how.duration])).toEqual([[{ opacity: 0 }, 150]])
      expect(rooms()).toHaveLength(0)
    })

    it('fades from a ring that turns to one that fills, which starts as far as it is', async () => {
      shell()
      await mount()
      await send('active')
      const turning = ring()
      animate.mockClear()
      await send('active', 0.4)
      expect(animate.mock.calls.map(([f, how]) => [f[0], how.duration])).toEqual([[{ opacity: 0 }, 150]])
      // Another element: it neither stops short in its turn nor grows out of the piece that turned.
      expect(ring()).not.toBe(turning)
      const filling = ring()
      await send('active', 0.5)
      expect(ring()).toBe(filling)
      expect(animate).toHaveBeenCalledTimes(1)
    })
  })

  it('listens once however many bars come and go, and lets go of a shell that was replaced', async () => {
    const count = (f: FakeShell) => {
      const s = (window as unknown as { petalbookShell: { on: (n: string, h: () => void) => () => void } })
        .petalbookShell
      const seen = { on: 0, off: 0 }
      const { on } = s
      s.on = (n, h) => {
        seen.on++
        const off = on(n, h)
        return () => (seen.off++, off())
      }
      return Object.assign(seen, { fake: f })
    }
    const first = count(shell())
    await mount(
      <>
        <DownloadsButton />
        <DownloadsButton />
      </>,
    )
    await act(async () => root!.render(<></>))
    await act(async () => root!.render(<DownloadsButton />))
    expect(first).toMatchObject({ on: 1, off: 0 })
    await act(async () => root!.render(<></>))
    const second = count(shell())
    await act(async () => root!.render(<DownloadsButton />))
    expect(first).toMatchObject({ on: 1, off: 1 })
    expect(second).toMatchObject({ on: 1, off: 0 })
  })

  it('stands in the top bar just before the bell, outside the folding', async () => {
    shell()
    await mount(<TopBar>title</TopBar>)
    await send('active', 0.5)
    const room = host!.querySelector('[data-slot="downloads-room"]')!
    expect(room.nextElementSibling?.getAttribute('data-testid')).toBe('bell')
    expect(room.outerHTML).not.toMatch(/fold-\d/)
  })

  it('is not in the head of a side panel', async () => {
    shell()
    await mount(<TopBar variant="panel">title</TopBar>)
    await send('active', 0.5)
    expect(icon()).toBeNull()
  })
})
