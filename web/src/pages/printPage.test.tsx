// @vitest-environment jsdom
// Node's own module: the web app has no Node typings, and the test runs in Node.
// @ts-expect-error TS2591
import { readFileSync } from 'node:fs'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { markSignedIn } from '@/api/client'
import { fixtureFetch } from '@/api/fixtures/fetch'
import { MOCK_ADMIN } from '@/api/fixtures/data/people'
import { sharedSpace } from '@/api/fixtures/data/model'
import { createFixtureServer } from '@/api/fixtures/server'
import { forceLight, installPrintLight, pendingDrawing, printReady } from '@/lib/printReady'
import { t } from '@/i18n'
import { addPage } from '@/testing/adminScene'
import { click, installDomShims, settle } from '@/testing/harness'

// The print view of a page, in the real route table: the page alone, printed once when it is drawn.

const gate = vi.hoisted(() => ({ ready: null as null | ((root: ParentNode, ms?: number) => Promise<void>) }))
vi.mock('@/lib/printReady', async (importOriginal) => {
  const real = await importOriginal<typeof import('@/lib/printReady')>()
  return { ...real, printReady: (root: ParentNode, ms?: number) => (gate.ready ?? real.printReady)(root, ms) }
})

beforeAll(installDomShims)

let host: HTMLElement | undefined
let root: Root | undefined
const realFetch = globalThis.fetch
const BODY =
  '正文 English text\n\n| 列 | Column |\n|---|---|\n| 一 | one |\n\n```go\nfmt.Println("hi")\n```\n\n[site](https://example.com)\n'

beforeEach(() => {
  localStorage.clear()
  gate.ready = null
})
afterEach(async () => {
  if (root) await act(async () => root!.unmount())
  host?.remove()
  document.body.innerHTML = ''
  document.documentElement.classList.remove('dark')
  globalThis.fetch = realFetch
  markSignedIn()
  root = host = undefined
  delete (navigator as { standalone?: boolean }).standalone
  vi.restoreAllMocks()
  vi.resetModules()
})

async function openPrint() {
  let id = ''
  let space = ''
  const fx = createFixtureServer({
    now: () => Date.now(),
    mode: 'accounts',
    data: (d) => {
      const s = sharedSpace(d, 'viewer')
      space = s.info.id
      id = addPage(s, '打印的页面', BODY, { tags: ['甲', 'beta'], subtitle: '副标题' })
    },
  })
  globalThis.fetch = fixtureFetch(fx)
  const login = await globalThis.fetch('/api/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ identifier: MOCK_ADMIN.username, password: MOCK_ADMIN.password }),
  })
  expect(login.status).toBe(200)
  window.history.pushState({}, '', `/s/${space}/p/${id}/print`)
  const { default: App } = await import('@/App')
  host = document.createElement('div')
  document.body.appendChild(host)
  root = createRoot(host)
  await act(async () => root!.render(<App />))
  await settle(() => document.querySelector('[data-slot="print-view"] .pb-prose table') !== null, 'the print view')
  return { space, id }
}
const q = (sel: string) => document.querySelector<HTMLElement>(sel)

describe('the print view', () => {
  it('shows the page alone: title, properties and body, with none of the app around it', async () => {
    gate.ready = () => new Promise(() => {})
    vi.spyOn(window, 'print').mockImplementation(() => {})
    await openPrint()
    const sheet = q('[data-slot="print-sheet"]')!
    expect(sheet.querySelector('h1')!.textContent).toBe('打印的页面')
    expect(sheet.textContent).toContain('副标题')
    expect(q('[data-slot="print-properties"]')!.textContent).toContain('甲, beta')
    expect(sheet.querySelector('.pb-prose')!.textContent).toContain('English text')
    expect(sheet.querySelector('.pb-prose')!.getAttribute('contenteditable')).toBe('false')
    // No sidebar, no top bar, no toolbar, no editing of the title.
    for (const sel of [
      '[data-slot="sidebar-wrapper"]',
      '[data-slot="sidebar"]',
      'header[data-fold]',
      '[role="toolbar"]',
      'textarea',
    ])
      expect(q(sel), sel).toBeNull()
    // The bar is there for the screen.
    expect(q('[data-slot="print-bar"]')!.textContent).toContain(t.exporting.printAction)
    expect(document.title).toBe('打印的页面')
  })

  it('prints once, after the page is ready, and not before', async () => {
    let done!: () => void
    gate.ready = () => new Promise<void>((r) => void (done = r))
    const print = vi.spyOn(window, 'print').mockImplementation(() => {})
    await openPrint()
    await act(async () => void (await new Promise((r) => setTimeout(r, 50))))
    expect(print).not.toHaveBeenCalled()
    await act(async () => done())
    await settle(() => print.mock.calls.length === 1, 'the print call')
    await act(async () => void (await new Promise((r) => setTimeout(r, 50))))
    expect(print).toHaveBeenCalledTimes(1)
    // The bar prints again by hand.
    await click(q('[data-slot="print-bar"] button:last-of-type'))
    expect(print).toHaveBeenCalledTimes(2)
  })

  it('goes back to the page, in place', async () => {
    gate.ready = () => new Promise(() => {})
    vi.spyOn(window, 'print').mockImplementation(() => {})
    const { space, id } = await openPrint()
    await click(q('[data-slot="print-bar"] button'))
    await settle(() => window.location.pathname === `/s/${space}/p/${id}`, 'the page')
  })

  it('in an installed web app on iOS says to open it in Safari, and does not print by itself', async () => {
    ;(navigator as { standalone?: boolean }).standalone = true
    gate.ready = () => Promise.resolve()
    const print = vi.spyOn(window, 'print').mockImplementation(() => {})
    await openPrint()
    expect(q('[data-slot="print-unavailable"]')!.textContent).toBe(t.exporting.unavailable)
    await act(async () => void (await new Promise((r) => setTimeout(r, 50))))
    expect(print).not.toHaveBeenCalled()
  })

  it('is light whatever the theme, and gives the theme back', async () => {
    localStorage.setItem('theme', 'dark')
    gate.ready = () => new Promise(() => {})
    vi.spyOn(window, 'print').mockImplementation(() => {})
    await openPrint()
    // (The theme provider put the class on at the start; the view took it off.)
    expect(document.documentElement.classList.contains('dark')).toBe(false)
    await act(async () => root!.unmount())
    root = undefined
    expect(document.documentElement.classList.contains('dark')).toBe(true)
  })
})

describe('what printing waits for', () => {
  it('stops waiting after the timeout, so a picture that never arrives does not keep the person from printing', async () => {
    const box = document.createElement('div')
    box.innerHTML = '<img src="/never.png"><span class="pb-math-fallback" data-state="loading">x</span>'
    const started = Date.now()
    await printReady(box, 80)
    expect(Date.now() - started).toBeGreaterThanOrEqual(70)
    expect(Date.now() - started).toBeLessThan(2000)
    expect(box.querySelector('img')!.loading).toBe('eager')
  })

  it('is ready at once for a page with nothing to wait for', async () => {
    const box = document.createElement('div')
    box.innerHTML = '<p>text</p>'
    const started = Date.now()
    await printReady(box, 5000)
    expect(Date.now() - started).toBeLessThan(1000)
  })

  it('sees a formula that is still loading and a diagram that is still drawing', () => {
    const box = document.createElement('div')
    box.innerHTML = '<div class="pb-diagram"><p class="pb-diagram-note">Rendering</p></div>'
    expect(pendingDrawing(box)).toBe(true)
    box.innerHTML = '<div class="pb-diagram"><img src="data:,"></div>'
    expect(pendingDrawing(box)).toBe(false)
    box.innerHTML = '<span class="pb-math-fallback" data-state="loading">x</span>'
    expect(pendingDrawing(box)).toBe(true)
  })
})

describe('light colors for paper', () => {
  it('takes the dark class off for the time of a print and puts it back', () => {
    const off = installPrintLight()
    document.documentElement.classList.add('dark')
    window.dispatchEvent(new Event('beforeprint'))
    expect(document.documentElement.classList.contains('dark')).toBe(false)
    window.dispatchEvent(new Event('afterprint'))
    expect(document.documentElement.classList.contains('dark')).toBe(true)
    off()
    document.documentElement.classList.remove('dark')
    expect(forceLight()).toBeTypeOf('function')
  })
})

describe('the print stylesheet', () => {
  const css = readFileSync('src/index.css', 'utf8') as string
  const start = css.indexOf('/* ==== Printing')
  const block = css.slice(css.indexOf('@media print', start))

  it('is one block at the end of the file', () => {
    expect(start).toBeGreaterThan(0)
    expect(css.match(/@media print/g)).toHaveLength(1)
    expect(css.trimEnd().endsWith('}')).toBe(true)
  })

  it('hides the app around the page and the controls of the page', () => {
    for (const sel of [
      '[data-slot="sidebar"]',
      '[data-slot="print-bar"]',
      'header[data-fold]',
      '[role="toolbar"]',
      '[role="dialog"]',
      '[data-sonner-toaster]',
    ])
      expect(block, sel).toContain(sel)
    expect(block).toMatch(/display: none !important/)
  })

  it('sets the margin, the light colors, the cover and the breaks', () => {
    expect(block).toMatch(/@page\s*{\s*margin: 18mm;/)
    expect(block).toContain('color-scheme: light')
    expect(block).toMatch(/max-height: 5cm/)
    expect(block).toMatch(/break-inside: avoid/)
    expect(block).toMatch(/break-after: avoid/)
    expect(block).toContain('a[href^="http"]::after')
    expect(block).toMatch(/max-width: none !important/)
  })
})
