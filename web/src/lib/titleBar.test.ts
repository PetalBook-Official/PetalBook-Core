// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { installFakeShell, type FakeShell } from '@/testing/fakeShell'
import { addTitleBanner, addTitleRow, installTitleBar, titleBarState } from './titleBar'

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
    off()
    expect(titleBarState().banner).toBe(false)
    expect(sent().at(-1)).toMatchObject({ color: '#ffffff' })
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
