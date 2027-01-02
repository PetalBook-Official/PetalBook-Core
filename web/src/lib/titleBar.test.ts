// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { exitGhostSwitch } from '@/components/ui/exitGhost'
import { installFakeShell, type FakeShell } from '@/testing/fakeShell'
import { EASE, MS } from './motion'
import { addTitleBanner, addTitleGround, addTitleRow, installTitleBar, titleBarState } from './titleBar'

const root = document.documentElement
let fake: FakeShell | null = null
let uninstall: (() => void) | null = null
const flush = () => new Promise<void>((done) => setTimeout(done, 0))
const sent = () => fake!.calls.filter((c) => c.name === 'titlebar.set').map((c) => c.payload)

// jsdom has no canvas: a context that "paints" the color by looking it up.
const painted: Record<string, number[]> = {
  '#fff': [255, 255, 255],
  '#111': [17, 17, 17],
  '#777': [119, 119, 119],
  'rgb(109, 40, 217)': [109, 40, 217],
  'rgb(255, 255, 255)': [255, 255, 255],
}
beforeEach(() => {
  let fill = '#000000'
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation((() => ({
    set fillStyle(v: string) {
      fill = v
    },
    clearRect() {},
    fillRect() {},
    getImageData: () => ({ data: [...(painted[fill] ?? [1, 2, 3]), 255] }),
  })) as never)
  const style = document.createElement('style')
  style.textContent = 'html{--background:#fff;--foreground:#111;--muted-foreground:#777}'
  document.head.appendChild(style)
})
afterEach(() => {
  uninstall?.()
  uninstall = null
  fake?.remove()
  fake = null
  vi.restoreAllMocks()
  document.head.innerHTML = ''
  document.body.innerHTML = ''
  root.className = ''
})

const start = (options: Parameters<typeof installFakeShell>[0] = {}) => {
  fake = installFakeShell(options)
  uninstall = installTitleBar()
}
// The page has been painted.
const twoFrames = () => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done())))
const marks = () => [...root.attributes].map((a) => a.name).filter((n) => n.startsWith('data-titlebar'))

describe('the title bar', () => {
  it('does nothing in a browser', async () => {
    uninstall = installTitleBar()
    await flush()
    expect(marks()).toEqual([])
    expect(titleBarState().on).toBe(false)
  })

  it('does nothing in a shell whose window keeps its title bar', async () => {
    start({ calls: ['theme.set'] })
    await flush()
    expect(marks()).toEqual([])
    expect(sent()).toEqual([])
  })

  it('says at which sides the controls are, from the area', () => {
    start({ controls: 'right' })
    expect(titleBarState()).toMatchObject({ on: true, start: false, end: true })
    fake!.area('left')
    expect(marks()).toContain('data-titlebar-start')
    expect(marks()).not.toContain('data-titlebar-end')
    fake!.area('both')
    expect(titleBarState()).toMatchObject({ start: true, end: true })
    fake!.area('none')
    expect(titleBarState()).toMatchObject({ on: true, start: false, end: false })
  })

  it('looks again once the page has its new width', () => {
    // Windows tells of the new area first: of the wide one while the page still has the narrow width, and the area then
    // seems to reach past the window's edge.
    start({ controls: 'right' })
    const width = window.innerWidth
    try {
      vi.stubGlobal('innerWidth', width + 143)
      fake!.area('right', { innerWidth: width })
      expect(window.innerWidth).toBe(width + 143)
      window.dispatchEvent(new Event('resize'))
      expect(titleBarState()).toMatchObject({ start: false, end: true })
      expect(marks()).toContain('data-titlebar-end')
    } finally {
      vi.unstubAllGlobals()
    }
  })

  // What macOS tells at each step of a window that is pulled: its buttons where they usually are, of the new width while
  // the page still has the old one, and then where they really are.
  it('holds the room for the controls while the window is pulled', async () => {
    start({ controls: 'left' })
    await twoFrames()
    const area = (navigator as unknown as { windowControlsOverlay: EventTarget & { getTitlebarAreaRect: unknown } })
      .windowControlsOverlay
    const held = () => ['--held-l', '--held-r'].map((n) => root.style.getPropertyValue(n))
    const first = held()
    expect(first[1]).toBe('0px')
    const x = parseFloat(first[0]!)
    const say = (left: number, width: number) => {
      area.getTitlebarAreaRect = () => ({ x: left, width })
      area.dispatchEvent(new Event('geometrychange'))
    }
    for (let w = window.innerWidth; w > window.innerWidth - 50; w -= 10) {
      say(x - 9, w - x - 10)
      expect(held()).toEqual(first)
      expect(titleBarState()).toMatchObject({ start: true, end: false })
      say(x, w - x)
      expect(held()).toEqual(first)
    }
  })

  it('takes another room for the controls once it stays', async () => {
    start({ controls: 'left' })
    await twoFrames()
    const area = (navigator as unknown as { windowControlsOverlay: EventTarget & { getTitlebarAreaRect: unknown } })
      .windowControlsOverlay
    area.getTitlebarAreaRect = () => ({ x: 60, width: window.innerWidth - 60 })
    area.dispatchEvent(new Event('geometrychange'))
    expect(root.style.getPropertyValue('--held-l')).not.toBe('60px')
    await vi.waitFor(() => expect(root.style.getPropertyValue('--held-l')).toBe('60px'))
  })

  it('stops looking when it is taken down', () => {
    start({ controls: 'right' })
    uninstall!()
    uninstall = null
    window.dispatchEvent(new Event('resize'))
    expect(marks()).toEqual([])
  })

  it('sends the height of the row as the stylesheet has it', () => {
    document.head.querySelector('style')!.textContent += 'html{--top-row:3.25rem}'
    start()
    expect(sent().at(-1)).toMatchObject({ height: 51 })
  })

  it('sends the colors once per real change, and again after a zoom', async () => {
    start()
    expect(sent()).toEqual([{ height: 55, color: '#ffffff', symbolColor: '#111111' }])
    fake!.area('right')
    expect(sent()).toHaveLength(1)
    vi.stubGlobal('devicePixelRatio', 1.5)
    fake!.area('right')
    expect(sent()).toHaveLength(2)
    vi.unstubAllGlobals()
  })

  it('follows the theme, and is muted while the window is inactive', async () => {
    start()
    document.head.innerHTML = '<style>html{--background:#111;--foreground:#fff;--muted-foreground:#777}</style>'
    root.classList.add('dark')
    await flush()
    expect(sent().at(-1)).toEqual({ height: 55, color: '#111111', symbolColor: '#ffffff' })
    window.dispatchEvent(new Event('blur'))
    expect(root.hasAttribute('data-window-inactive')).toBe(true)
    expect(sent().at(-1)).toMatchObject({ symbolColor: '#777777' })
    window.dispatchEvent(new Event('focus'))
    expect(root.hasAttribute('data-window-inactive')).toBe(false)
  })

  it('takes app.focus over the page’s own blur', () => {
    start({ events: ['app.focus'] })
    window.dispatchEvent(new Event('blur'))
    expect(root.hasAttribute('data-window-inactive')).toBe(false)
    fake!.emit('app.focus', { focused: false })
    expect(root.hasAttribute('data-window-inactive')).toBe(true)
  })

  it('takes a banner’s colors while one is there', () => {
    start()
    const banner = document.createElement('div')
    banner.style.backgroundColor = 'rgb(109, 40, 217)'
    banner.style.color = 'rgb(255, 255, 255)'
    document.body.appendChild(banner)
    const off = addTitleBanner(banner)
    expect(titleBarState().banner).toBe(true)
    expect(sent().at(-1)).toEqual({ height: 55, color: '#6d28d9', symbolColor: '#ffffff' })
    expect(root.hasAttribute('data-titlebar-covered')).toBe(true)
    // The column of the page's scrollbar beside the banner is of its color too (titlebar.css).
    expect(root.style.getPropertyValue('--titlebar-ground')).toBe('#6d28d9')
    off()
    expect(titleBarState().banner).toBe(false)
    expect(root.hasAttribute('data-titlebar-covered')).toBe(false)
    expect(root.style.getPropertyValue('--titlebar-ground')).toBe('')
    expect(sent().at(-1)).toMatchObject({ color: '#ffffff' })
  })

  it('takes the colors of a colored row that is part of the page, under a banner’s', () => {
    start()
    const el = (color: string) => {
      const e = document.createElement('div')
      e.style.backgroundColor = color
      e.style.color = '#111'
      return document.body.appendChild(e)
    }
    const banner = addTitleBanner(el('rgb(109, 40, 217)'))
    const row = addTitleGround(el('rgb(255, 255, 255)'))
    expect(sent().at(-1)).toMatchObject({ color: '#6d28d9' })
    banner()
    expect(titleBarState().banner).toBe(false)
    expect(root.hasAttribute('data-titlebar-covered')).toBe(false)
    expect(root.style.getPropertyValue('--titlebar-ground')).toBe('#ffffff')
    row()
    expect(root.style.getPropertyValue('--titlebar-ground')).toBe('')
  })

  it('is bare only while no row is mounted, without a flash between two pages', async () => {
    start()
    await flush()
    expect(root.hasAttribute('data-titlebar-bare')).toBe(true)
    const first = addTitleRow()
    await flush()
    expect(root.hasAttribute('data-titlebar-bare')).toBe(false)
    first()
    expect(root.hasAttribute('data-titlebar-bare')).toBe(false)
    const second = addTitleRow()
    await flush()
    expect(root.hasAttribute('data-titlebar-bare')).toBe(false)
    second()
    await flush()
    expect(root.hasAttribute('data-titlebar-bare')).toBe(true)
  })
})

// Full screen: the controls go and come, and what stands beside them moves there.
describe('the room for the controls as they go and come', () => {
  let still = false
  const moves: {
    el: Element
    frames: Keyframe[]
    options: KeyframeAnimationOptions
    state: string
    anim: { currentTime?: number }
  }[] = []
  // Two frames: the page has been painted.
  const painted2 = () => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done())))
  // The button stands after the controls where there are any at the left.
  const button = () => {
    const row = document.createElement('div')
    row.setAttribute('data-titlebar-row', '')
    const b = row.appendChild(document.createElement('button'))
    b.setAttribute('aria-label', 'Back')
    b.getBoundingClientRect = () =>
      ({ x: root.hasAttribute('data-titlebar-start') ? 90 : 12, y: 8, width: 28, height: 28 }) as DOMRect
    document.body.appendChild(row)
    return b
  }
  beforeEach(() => {
    still = false
    moves.length = 0
    exitGhostSwitch.off = false
    window.matchMedia = ((query: string) => ({ matches: still && query.includes('reduce') })) as never
    Element.prototype.animate = function (this: Element, frames: unknown, options: unknown) {
      const move = {
        el: this,
        frames: frames as Keyframe[],
        options: options as KeyframeAnimationOptions,
        state: 'running',
        anim: {},
      }
      moves.push(move)
      const to = (state: string) => () => void (move.state = state)
      const anim = { pause: to('paused'), finish: to('finished'), cancel: to('idle') }
      move.anim = anim
      return anim as unknown as Animation
    }
  })
  afterEach(() => {
    exitGhostSwitch.off = true
    delete (Element.prototype as { animate?: unknown }).animate
  })

  it('moves what stood beside them, both ways, with the app’s curve', async () => {
    const b = button()
    start({ controls: 'left' })
    await painted2()
    fake!.area('none')
    expect(moves).toHaveLength(1)
    expect(moves[0]!.el).toBe(b)
    expect(moves[0]!.frames[0]).toEqual({ translate: '78px 0px' })
    expect(moves[0]!.options).toMatchObject({ duration: MS.base, easing: EASE.move })
    fake!.area('left')
    // From under the controls it does not slide.
    expect(moves[1]!.frames[0]).toEqual({ opacity: 0 })
  })

  // The system holds the page's clock while it takes the window to full screen: a motion that began with it would be over
  // at the first picture after.
  it('goes by the pictures that were drawn, not by the clock', async () => {
    button()
    start({ controls: 'left' })
    await painted2()
    const frames: FrameRequestCallback[] = []
    vi.stubGlobal('requestAnimationFrame', (f: FrameRequestCallback) => frames.push(f))
    try {
      fake!.area('none')
      const draw = (now: number) => frames.splice(0).forEach((f) => f(now))
      const at = () => moves[0]!.anim.currentTime as number
      expect(moves[0]!.state).toBe('paused')
      // It begins with the first picture, however late that is.
      draw(5000)
      expect(at()).toBe(0)
      draw(5016)
      expect(at()).toBe(16)
      // The page is held for half a second: that is one picture.
      draw(5516)
      expect(at()).toBeLessThan(60)
      expect(moves[0]!.state).toBe('paused')
      for (let now = 5532; now < 5532 + MS.base; now += 16) draw(now)
      expect(moves[0]!.state).toBe('finished')
      expect(frames).toEqual([])
    } finally {
      vi.unstubAllGlobals()
    }
  })

  // As they come back macOS says them where they usually are, and of a width the page does not have yet.
  // macOS takes half a second from the one to the other, and draws nothing in between.
  it('does not take a wrong room for a real one while the page is held', async () => {
    button()
    start({ controls: 'left' })
    await painted2()
    const held = () => root.style.getPropertyValue('--held-l')
    const first = held()
    fake!.area('none')
    const frames: FrameRequestCallback[] = []
    vi.stubGlobal('requestAnimationFrame', (f: FrameRequestCallback) => frames.push(f))
    vi.stubGlobal('cancelAnimationFrame', (n: number) => void (frames[n - 1] = () => {}))
    try {
      fake!.area('left')
      const area = (navigator as unknown as { windowControlsOverlay: EventTarget & { getTitlebarAreaRect: unknown } })
        .windowControlsOverlay
      area.getTitlebarAreaRect = () => ({ x: 71, width: window.innerWidth - 71 })
      area.dispatchEvent(new Event('geometrychange'))
      const draw = (now: number) => frames.splice(0).forEach((f) => f(now))
      draw(1000)
      draw(1530)
      draw(1546)
      expect(held()).toBe(first)
      for (let now = 1562; now < 1800; now += 16) draw(now)
      expect(held()).toBe('71px')
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('follows what is said as the controls come for the first time, until it is quiet', async () => {
    button()
    start({ controls: 'none' })
    await painted2()
    const held = () => ['--held-l', '--held-r'].map((n) => root.style.getPropertyValue(n))
    const area = (
      navigator as unknown as {
        windowControlsOverlay: EventTarget & { getTitlebarAreaRect: unknown; visible: boolean }
      }
    ).windowControlsOverlay
    const say = (x: number, width: number) => {
      area.visible = true
      area.getTitlebarAreaRect = () => ({ x, width })
      area.dispatchEvent(new Event('geometrychange'))
    }
    say(71, window.innerWidth - 300)
    say(80, window.innerWidth - 80)
    expect(held()).toEqual(['80px', '0px'])
    expect(titleBarState()).toMatchObject({ start: true, end: false })
    // Quiet for a while: from then on the room is held.
    for (let i = 0; i < 20; i++) await painted2()
    say(71, window.innerWidth - 80)
    expect(held()).toEqual(['80px', '0px'])
    uninstall!()
    uninstall = null
    expect(held()).toEqual(['', ''])
  })

  it('takes the room it knows as the controls come back, and the real one if that is another', async () => {
    const overlay = navigator as unknown as { windowControlsOverlay: unknown }
    button()
    start({ controls: 'left' })
    await painted2()
    const held = () => ['--held-l', '--held-r'].map((n) => root.style.getPropertyValue(n))
    const first = held()
    fake!.area('none')
    const area = overlay.windowControlsOverlay as EventTarget & { getTitlebarAreaRect: unknown; visible: boolean }
    area.visible = true
    area.getTitlebarAreaRect = () => ({ x: 71, width: window.innerWidth - 300 })
    area.dispatchEvent(new Event('geometrychange'))
    expect(held()).toEqual(first)
    expect(titleBarState()).toMatchObject({ start: true, end: false })
    area.getTitlebarAreaRect = () => ({ x: 64, width: window.innerWidth - 64 })
    area.dispatchEvent(new Event('geometrychange'))
    await vi.waitFor(() => expect(held()).toEqual(['64px', '0px']))
  })

  it('begins anew from where things are when it turns round before that', async () => {
    button()
    start({ controls: 'left' })
    await painted2()
    fake!.area('none')
    fake!.area('left')
    expect(moves.map((m) => m.state)).toEqual(['idle', 'paused'])
    await painted2()
    await painted2()
    expect(moves[0]!.state).toBe('idle')
    expect(moves[0]!.anim.currentTime).toBeUndefined()
    expect(moves[1]!.anim.currentTime).toBeGreaterThanOrEqual(0)
  })

  it('fades in what would come out from under the controls', async () => {
    const b = button()
    b.getBoundingClientRect = () =>
      (root.hasAttribute('data-titlebar-start')
        ? { x: 40, y: 64, width: 100, height: 28 }
        : { x: 40, y: 8, width: 100, height: 28 }) as DOMRect
    start({ controls: 'left' })
    await painted2()
    fake!.area('none')
    expect(moves[0]!.frames[0]).toEqual({ translate: '0px 56px' })
    fake!.area('left')
    expect(moves[1]!.frames[0]).toEqual({ opacity: 0 })
  })

  it('does not move at the first paint, on a change of size, or at the right side', async () => {
    button()
    start({ controls: 'right' })
    fake!.area('left')
    expect(moves).toEqual([])
    await painted2()
    window.dispatchEvent(new Event('resize'))
    fake!.area('left')
    fake!.area('both')
    expect(moves).toEqual([])
  })

  it('does not move for a person who asked for less motion', async () => {
    still = true
    button()
    start({ controls: 'left' })
    await painted2()
    fake!.area('none')
    expect(titleBarState().start).toBe(false)
    expect(moves).toEqual([])
  })
})
