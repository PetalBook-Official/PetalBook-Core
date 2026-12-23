// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { exitGhostSwitch } from '@/components/ui/exitGhost'
import { TopBar } from '@/components/layout/TopBar'
import { t } from '@/i18n'
import { en } from '@/i18n/en-US'
import { zhCN } from '@/i18n/zh-CN'
import { installFakeShell, type FakeShell } from '@/testing/fakeShell'
import { DownloadsButton } from './DownloadsButton'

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
  await act(async () => root!.render(node))
}

const icon = () => host!.querySelector<HTMLButtonElement>('button[data-slot="downloads"]')
const send = (state: string, progress: number | null = null) =>
  act(async () => fake!.emit('downloads.changed', { state, progress }))
const ring = () => host!.querySelector('[data-slot="downloads-ring"]')

describe('the download icon', () => {
  it('has a name of one form for every state, in both languages', () => {
    const all = (n: typeof en.nav.downloads) => [n.percent(45), n.running, n.paused, n.attention, n.done]
    expect(all(en.nav.downloads)).toEqual([
      'Downloads, 45%',
      'Downloads, in progress',
      'Downloads, paused',
      'Downloads, needs attention',
      'Downloads, complete',
    ])
    expect(all(zhCN.nav.downloads)).toEqual([
      '下载，45%',
      '下载，进行中',
      '下载，已暂停',
      '下载，需要处理',
      '下载，已完成',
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
    expect(host!.querySelector('[data-mark="paused"]')).not.toBeNull()
    await send('attention', 0.3)
    expect(icon()!.getAttribute('aria-label')).toBe(names.attention)
    expect(host!.querySelector('[data-mark="attention"]')).not.toBeNull()
    await send('done', 1)
    expect(icon()!.getAttribute('aria-label')).toBe(names.done)
    expect(host!.querySelector('[data-mark="done"]')).not.toBeNull()
    await send('none')
    expect(icon()).toBeNull()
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

  it('comes and goes in 200 ms, the room with it, and at once with less motion', async () => {
    const animate = vi.fn<(frames: Keyframe[], how: KeyframeAnimationOptions) => Animation>(() => {
      return { cancel() {}, finished: Promise.resolve(), onfinish: null } as unknown as Animation
    })
    Element.prototype.animate = animate as unknown as typeof Element.prototype.animate
    let reduced = false
    const media = window.matchMedia
    window.matchMedia = ((q: string) => ({
      matches: reduced && q.includes('reduced-motion'),
      addEventListener() {},
      removeEventListener() {},
    })) as unknown as typeof window.matchMedia
    exitGhostSwitch.off = false
    shell()
    await mount()
    await send('active', 0.1)
    expect(animate).toHaveBeenCalledTimes(1)
    expect(animate.mock.calls[0]![0][0]).toMatchObject({ width: '0px', opacity: '0' })
    expect(animate.mock.calls[0]![1].duration).toBe(200)
    await send('active', 0.2)
    expect(animate).toHaveBeenCalledTimes(1)
    await send('none')
    expect(animate).toHaveBeenCalledTimes(2)
    expect(animate.mock.calls[1]![1].duration).toBe(200)
    // While it goes it is for the eye alone, and the end of the motion takes it out.
    const leaving = host!.querySelector('[data-slot="downloads-room"]')!
    expect(leaving.hasAttribute('inert')).toBe(true)
    expect(leaving.getAttribute('aria-hidden')).toBe('true')
    const m = animate.mock.results[1]!.value as Animation
    await act(async () => m.onfinish!(new Event('finish') as AnimationPlaybackEvent))
    expect(host!.innerHTML).toBe('')
    reduced = true
    await send('paused')
    await send('none')
    expect(animate).toHaveBeenCalledTimes(2)
    expect(host!.innerHTML).toBe('')
    window.matchMedia = media
    delete (Element.prototype as { animate?: unknown }).animate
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
