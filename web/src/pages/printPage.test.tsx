// @vitest-environment jsdom
// Node's own module: the web app has no Node typings, and the test runs in Node.
// @ts-expect-error TS2591
import { readFileSync } from 'node:fs'
import { ours } from '@/testing/ours'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { markSignedIn } from '@/api/client'
import { fixtureFetch } from '@/api/fixtures/fetch'
import { MOCK_ADMIN } from '@/api/fixtures/data/people'
import { sharedSpace, type FixtureData } from '@/api/fixtures/data/model'
import { createFixtureServer } from '@/api/fixtures/server'
import { forceLight, installPrintLight, pendingDrawing, printReady } from '@/lib/printReady'
import { t } from '@/i18n'
import { tso } from '@/i18n/sendOut'
import { addPage } from '@/testing/adminScene'
import { installFakeShell } from '@/testing/fakeShell'
import { APP_PAGES, pageAt } from '@/testing/pageAddress'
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

interface Open {
  // Start on the page in the editor, and go to the print view from there (the cache then holds the page).
  from?: 'editor'
  // Changes the space before the app starts.
  scene?: (space: ReturnType<typeof sharedSpace>) => void
  // Changes the server's data before the app starts.
  data?: (d: FixtureData) => void
  // The print address of a page that does not exist.
  missing?: boolean
  // The view does not draw the page: not to be waited for.
  withheld?: boolean
  // The read of the page fails with this status (true: 500).
  failRead?: boolean | number
  // A read that is answered only when this says.
  late?: (url: string) => Promise<void> | undefined
}
async function openPrint(options: Open = {}) {
  let id = ''
  let space = ''
  const fx = createFixtureServer({
    now: () => Date.now(),
    mode: 'accounts',
    data: (d) => {
      const s = sharedSpace(d, 'viewer')
      space = s.info.id
      id = addPage(s, '打印的页面', BODY, { tags: ['甲', 'beta'], subtitle: '副标题' })
      options.scene?.(s)
      options.data?.(d)
    },
  })
  globalThis.fetch = fixtureFetch(fx)
  const login = await globalThis.fetch('/api/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ identifier: MOCK_ADMIN.username, password: MOCK_ADMIN.password }),
  })
  expect(login.status).toBe(200)
  if (options.failRead) {
    const real = globalThis.fetch
    const status = options.failRead === true ? 500 : options.failRead
    globalThis.fetch = ((input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.pathname : input.url
      if (url.includes(`/pages/${id}`) && (init?.method ?? 'GET') === 'GET')
        return Promise.resolve(
          ours(JSON.stringify({ error: 'x', message: 'no' }), {
            status,
            headers: { 'Content-Type': 'application/json' },
          }),
        )
      return real(input, init)
    }) as typeof fetch
  }
  if (options.late) {
    const real = globalThis.fetch
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.pathname : input.url
      await options.late!(url)
      return real(input, init)
    }) as typeof fetch
  }
  const target = `/s/${space}/p/${options.missing ? 'nope' : id}/print`
  window.history.pushState({}, '', options.from === 'editor' ? `/s/${space}/p/${id}` : target)
  const { default: App } = await import('@/App')
  host = document.createElement('div')
  document.body.appendChild(host)
  root = createRoot(host)
  await act(async () => root!.render(<App />))
  if (options.from === 'editor') {
    await settle(
      () => document.querySelector('.pb-prose')?.textContent?.includes('English text') ?? false,
      'the editor',
    )
    return { space, id, fx, target }
  }
  if (!options.missing && !options.failRead && !options.withheld)
    await settle(() => document.querySelector('[data-slot="print-view"] .pb-prose table') !== null, 'the print view')
  return { space, id, fx, target }
}
// Goes to an address inside the app, as a link does.
async function goTo(address: string) {
  await act(async () => {
    window.history.pushState({ idx: 1 }, '', address)
    window.dispatchEvent(new PopStateEvent('popstate', { state: { idx: 1 } }))
  })
}
const q = (sel: string) => document.querySelector<HTMLElement>(sel)

describe('the print view', () => {
  it('has nothing of what a reader is not shown', async () => {
    gate.ready = () => new Promise(() => {})
    vi.spyOn(window, 'print').mockImplementation(() => {})
    await openPrint({
      scene: (s) => {
        const page = s.pages.find((p) => p.meta.title === '打印的页面')!
        page.body = `[//]: # (内部备注)\n\n${page.body}\n甲 [](https://hidden.example) 乙\n\n> [r]: secret.md\n`
      },
    })
    const { innerHTML } = q('[data-slot="print-sheet"] .pb-prose')!
    expect(innerHTML).toContain('甲')
    expect(innerHTML).not.toMatch(/内部备注|hidden\.example|secret/)
  })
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
    for (const sel of ['[data-slot="sidebar"]', 'header[data-fold]', '[role="toolbar"]', 'textarea'])
      expect(q(sel), sel).toBeNull()
    // The bar is there for the screen.
    expect(q('[data-slot="print-bar"]')!.textContent).toContain(t.exporting.printAction)
    expect(document.title).toBe('打印的页面')
  })

  it('puts no stand-in for a title on paper where the page has none', async () => {
    gate.ready = () => new Promise(() => {})
    vi.spyOn(window, 'print').mockImplementation(() => {})
    await openPrint({
      scene: (s) => {
        const page = s.pages.find((p) => p.meta.title === '打印的页面')!
        page.meta = { ...page.meta, title: '', subtitle: '', tags: [] }
      },
    })
    const sheet = q('[data-slot="print-sheet"]')!
    expect(sheet.querySelector('h1')).toBeNull()
    expect(sheet.textContent).not.toContain(t.editor.untitled)
    // The file a "Save as PDF" proposes still has a name.
    expect(document.title).toBe(t.editor.untitled)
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

  // A page whose type has a field, and the types not yet answered.
  async function openWithLateTypes() {
    let answer!: () => void
    const late = new Promise<void>((r) => (answer = r))
    const opened = await openPrint({
      withheld: true,
      scene: (s) => {
        s.types.push({ name: 'book', title: '书', rev: 'r1', fields: [{ key: 'author', title: '作者', kind: 'text' }] })
        const page = s.pages.find((p) => p.meta.title === '打印的页面')!
        page.meta = { ...page.meta, type: 'book', author: '鲁迅' }
      },
      late: (url) => (url.includes('/types') ? late : undefined),
    })
    await settle(() => q('[data-slot="print-view"] .pb-prose table') !== null, 'the print view')
    return { ...opened, answer: () => act(async () => answer()) }
  }

  it('does not print before the fields of the page type are there', async () => {
    const print = vi.spyOn(window, 'print').mockImplementation(() => {})
    const { answer } = await openWithLateTypes()
    await act(async () => void (await new Promise((r) => setTimeout(r, 300))))
    expect(print).not.toHaveBeenCalled()
    await answer()
    await settle(() => print.mock.calls.length === 1, 'the print call')
    expect(q('[data-slot="print-properties"]')!.textContent).toContain('鲁迅')
  })

  it('takes no press of its button meanwhile', async () => {
    const print = vi.spyOn(window, 'print').mockImplementation(() => {})
    const { answer } = await openWithLateTypes()
    await click(q('[data-slot="print-bar"] button:last-of-type'))
    expect(print).not.toHaveBeenCalled()
    await answer()
    await settle(() => print.mock.calls.length === 1, 'the print call')
    await click(q('[data-slot="print-bar"] button:last-of-type'))
    expect(print).toHaveBeenCalledTimes(2)
  })

  it('goes back one step when the app has history, else to the page in place', async () => {
    gate.ready = () => new Promise(() => {})
    vi.spyOn(window, 'print').mockImplementation(() => {})
    const { space, id } = await openPrint()
    await click(q('[data-slot="print-bar"] button'))
    await settle(() => window.location.pathname === `/s/${space}/p/${id}`, 'the page')
  })

  it('goes back one step when it was opened from the page', async () => {
    gate.ready = () => new Promise(() => {})
    vi.spyOn(window, 'print').mockImplementation(() => {})
    const { space, id, target } = await openPrint({ from: 'editor' })
    await goTo(target)
    await settle(() => q('[data-slot="print-bar"]') !== null, 'the print view')
    const back = vi.spyOn(window.history, 'go')
    await click(q('[data-slot="print-bar"] button'))
    expect(back).toHaveBeenCalledWith(-1)
    expect(space).toBeTruthy()
    expect(id).toBeTruthy()
  })

  it('in an installed web app on iOS says to open it in Safari, and does not print by itself', async () => {
    ;(navigator as { standalone?: boolean }).standalone = true
    gate.ready = () => Promise.resolve()
    const print = vi.spyOn(window, 'print').mockImplementation(() => {})
    await openPrint()
    expect(q('[data-slot="print-unavailable"]')!.textContent).toContain(t.exporting.unavailable)
    const write = vi.fn(() => Promise.resolve())
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: write }, configurable: true })
    await click(q('[data-slot="print-copy-link"]'))
    expect(write).toHaveBeenCalledWith(window.location.href)
    await act(async () => void (await new Promise((r) => setTimeout(r, 50))))
    expect(print).not.toHaveBeenCalled()
  })

  it('in a phone app that does not print, says what to do in the app instead', async () => {
    const shell = installFakeShell({ platform: 'android', calls: [] })
    try {
      gate.ready = () => Promise.resolve()
      const print = vi.spyOn(window, 'print').mockImplementation(() => {})
      await openPrint()
      expect(q('[data-slot="print-unavailable"]')!.textContent).toContain(t.exporting.unavailableInApp)
      expect(q('[data-slot="print-tools"]')!.textContent).not.toContain(t.exporting.printAction)
      await act(async () => void (await new Promise((r) => setTimeout(r, 50))))
      expect(print).not.toHaveBeenCalled()
    } finally {
      shell.remove()
    }
  })

  it('where nothing may be exported, says so in place of the page, and neither prints nor offers to', async () => {
    const print = vi.spyOn(window, 'print').mockImplementation(() => {})
    await openPrint({ withheld: true, scene: (s) => void (s.info.canExport = false) })
    await settle(() => !!q('[data-slot="print-forbidden"]'), 'the sentence')
    expect(q('[data-slot="print-forbidden"]')!.textContent).toBe(tso.noExport)
    expect(q('[data-slot="print-sheet"]')).toBeNull()
    expect(document.body.textContent).not.toContain('English text')
    expect(document.body.textContent).not.toContain(t.exporting.printAction)
    await act(async () => void (await new Promise((r) => setTimeout(r, 100))))
    expect(print).not.toHaveBeenCalled()
  })

  // The system's print key, and a shell's own print, draw what is on screen with the print styles (index.css).
  it("gives paper only the sentence, from any page of such a space: the system's print key too", async () => {
    await openPrint({ from: 'editor', scene: (s) => void (s.info.canExport = false) })
    await settle(() => 'noCopies' in document.documentElement.dataset, 'marked')
    expect(document.querySelector('body > [data-slot="no-copies-print"]')!.textContent).toBe(tso.noExport)
    const css = readFileSync('src/index.css', 'utf8') as string
    expect(css).toMatch(/html\[data-no-copies\] body > \* \{\s*display: none !important;/)
  })

  it('leaves paper alone where copies may be made', async () => {
    await openPrint({ from: 'editor' })
    expect(document.documentElement.dataset.noCopies).toBeUndefined()
  })

  it('in a phone app that prints, asks the shell once the page is ready', async () => {
    const shell = installFakeShell({ platform: 'ios', calls: ['page.print'] })
    try {
      gate.ready = () => Promise.resolve()
      const print = vi.spyOn(window, 'print').mockImplementation(() => {})
      await openPrint()
      await settle(() => shell.calls.length === 1, 'the call')
      expect(shell.calls).toEqual([{ name: 'page.print', payload: {} }])
      expect(print).not.toHaveBeenCalled()
    } finally {
      shell.remove()
    }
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

// (Only the engine's address: jsdom cannot move within one of an app's own scheme; lib/publicAddresses.test has it.)
describe.each(APP_PAGES.filter((a) => a.startsWith('http')))('the print view of an app, at %s', (app) => {
  let back: (() => void) | undefined
  beforeEach(() => void (back = pageAt(app)))
  // After the outer clean-up has read and left the page's address.
  afterEach(() => back?.())

  async function copyIn(publicUrl: string) {
    ;(navigator as { standalone?: boolean }).standalone = true
    gate.ready = () => Promise.resolve()
    vi.spyOn(window, 'print').mockImplementation(() => {})
    const write = vi.fn<(text: string) => Promise<void>>(() => Promise.resolve())
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: write }, configurable: true })
    const opened = await openPrint({ data: (d) => void (d.auth.publicUrl = publicUrl) })
    return { write, ...opened }
  }

  it("copies the page's address on the server", async () => {
    const { write, target } = await copyIn('https://notes.example.com')
    await settle(() => q('[data-slot="print-copy-link"]') !== null, 'the button')
    await click(q('[data-slot="print-copy-link"]'))
    expect(write).toHaveBeenCalledWith(`https://notes.example.com${target}`)
  })

  it('offers no link where there is no public address', async () => {
    await copyIn('')
    await act(async () => void (await new Promise((r) => setTimeout(r, 50))))
    expect(q('[data-slot="print-unavailable"]')).not.toBeNull()
    expect(q('[data-slot="print-copy-link"]')).toBeNull()
  })
})

describe('the print view reads the page afresh', () => {
  it('prints what the page says now, not the copy the editor left in the cache', async () => {
    gate.ready = () => new Promise(() => {})
    vi.spyOn(window, 'print').mockImplementation(() => {})
    const { space, id, fx, target } = await openPrint({ from: 'editor' })
    const here = `/s/${space}/p/${id}`
    // Print, back to the editor (the page stays in the cache) ...
    await goTo(target)
    await settle(() => document.querySelector('[data-slot="print-view"] .pb-prose table') !== null, 'the print view')
    await goTo(here)
    await settle(
      () => document.querySelector('[data-slot="print-view"]') === null && !!document.querySelector('.pb-prose'),
      'the editor',
    )
    // ... text that reached the server meanwhile (typed, saved) ...
    const page = fx.data.spaces.find((x) => x.info.id === space)!.pages.find((p) => p.meta.id === id)!
    page.body += '\n\n新增的一段 NEWTEXT\n'
    // ... and print again: the new text is there.
    await goTo(target)
    await settle(() => document.querySelector('[data-slot="print-view"] .pb-prose table') !== null, 'the print view')
    await settle(
      () => document.querySelector('[data-slot="print-sheet"]')?.textContent?.includes('NEWTEXT') ?? false,
      'the new text',
    )
  })

  it('says so when a stale draft is left out and the saved version is printed', async () => {
    gate.ready = () => new Promise(() => {})
    vi.spyOn(window, 'print').mockImplementation(() => {})
    await openPrint({
      scene: (s) => {
        const p = s.pages[0]!
        // A draft on another base than the file now has: stale.
        s.drafts[p.meta.id as string] = {
          version: 'v1',
          baseRev: 'an-older-rev',
          meta: p.meta,
          body: '旧草稿 OLDDRAFT',
          updated: Date.now(),
          first: Date.now(),
        }
      },
    })
    expect(q('[data-slot="print-sheet"]')!.textContent).not.toContain('OLDDRAFT')
    expect(q('[data-slot="print-saved"]')!.textContent).toBe(t.exporting.savedVersion)
  })
})

describe('when the page cannot be shown', () => {
  it('a page that is not there is the not-found page, with a way out', async () => {
    await openPrint({ missing: true })
    await settle(
      () => document.body.textContent!.includes(t.editor.notFound) || document.body.textContent!.includes(t.notFound),
      'not found',
    )
    expect(document.querySelector('[data-slot="print-view"]')).toBeNull()
    expect(document.querySelector('a[href^="/s/"]')).not.toBeNull()
  })

  it('a failed read offers Retry and a way back to the page', async () => {
    const { space, id } = await openPrint({ failRead: true })
    await settle(() => q('[data-slot="print-error"]') !== null, 'the error')
    const box = q('[data-slot="print-error"]')!
    expect(box.querySelector('a')!.getAttribute('href')).toBe(`/s/${space}/p/${id}`)
    expect(box.textContent).toContain(t.list.retry)
  })

  it('a refusal has no Retry, and goes back to the space', async () => {
    const { space } = await openPrint({ failRead: 403 })
    await settle(() => q('[data-slot="print-error"]') !== null, 'the error')
    const box = q('[data-slot="print-error"]')!
    expect(box.querySelector('a')!.getAttribute('href')).toBe(`/s/${space}/`)
    expect(box.textContent).not.toContain(t.list.retry)
  })
})

describe('the print route is behind the space gate', () => {
  it('a space that was switched off shows its notice and not the page', async () => {
    gate.ready = () => new Promise(() => {})
    await openPrint({ scene: (s) => void (s.info.disabled = true), missing: true })
    await settle(() => document.body.textContent!.includes(t.spaces.disabledTitle), 'the notice')
    expect(document.querySelector('[data-slot="print-view"]')).toBeNull()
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

  it('does not wait for a diagram that has no text', () => {
    const box = document.createElement('div')
    box.innerHTML = `<div class="pb-diagram"><p class="pb-diagram-note">${t.code.diagramEmpty}</p></div>`
    expect(pendingDrawing(box)).toBe(false)
    box.innerHTML = `<div class="pb-diagram"><p class="pb-diagram-note">${t.code.diagramRendering}</p></div>`
    expect(pendingDrawing(box)).toBe(true)
  })

  it('sees a formula that is still loading and a diagram that is still drawing', () => {
    const box = document.createElement('div')
    box.innerHTML = `<div class="pb-diagram"><p class="pb-diagram-note">${t.code.diagramRendering}</p></div>`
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
  })

  it('sets the color scheme to light too (the theme writes it inline on <html>) and puts back what was there', () => {
    const root = document.documentElement
    root.classList.add('dark')
    root.style.colorScheme = 'dark'
    const back = forceLight()
    expect(root.style.colorScheme).toBe('light')
    expect(root.classList.contains('dark')).toBe(false)
    back()
    expect(root.style.colorScheme).toBe('dark')
    expect(root.classList.contains('dark')).toBe(true)
    root.classList.remove('dark')
    root.style.colorScheme = 'light'
    const again = forceLight()
    again()
    // A page that was light stays light: nothing adds the dark class.
    expect(root.classList.contains('dark')).toBe(false)
    expect(root.style.colorScheme).toBe('light')
    root.style.colorScheme = ''
  })

  it('does the same for a Ctrl/Cmd+P print, whatever the order of the events', () => {
    const root = document.documentElement
    const off = installPrintLight()
    root.classList.add('dark')
    root.style.colorScheme = 'dark'
    window.dispatchEvent(new Event('beforeprint'))
    expect(root.style.colorScheme).toBe('light')
    window.dispatchEvent(new Event('afterprint'))
    expect(root.style.colorScheme).toBe('dark')
    expect(root.classList.contains('dark')).toBe(true)
    off()
    root.classList.remove('dark')
    root.style.colorScheme = ''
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

  it('gives a table the width of its text: no cap on a cell, so a long-text column keeps its room', () => {
    expect(block).not.toMatch(/max-width: 14em/)
    expect(block).toMatch(/\.pb-prose td\s*{[^}]*max-width: none;[^}]*min-width: 4em;[^}]*overflow-wrap: anywhere;/)
    expect(block).toMatch(/\.pb-prose table\s*{[^}]*table-layout: auto;[^}]*width: 100%;/)
  })

  it('sets the margin, the light colors, the cover and the breaks', () => {
    expect(block).toMatch(/@page\s*{\s*margin: 18mm;/)
    expect(block).toContain('color-scheme: light !important')
    expect(block).toMatch(/max-height: 5cm/)
    expect(block).toMatch(/break-inside: avoid/)
    expect(block).toMatch(/break-after: avoid/)
    expect(block).toContain('a[href^="http"]::after')
    expect(block).toMatch(/max-width: none !important/)
  })
})
