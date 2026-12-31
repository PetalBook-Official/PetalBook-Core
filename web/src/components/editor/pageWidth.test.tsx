// @vitest-environment jsdom
import { act } from 'react'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { sharedSpace } from '@/api/fixtures/data/model'
import { FileOpsProvider } from '@/components/files/FileOps'
import { editorColumn, editorToolbarColumn, sourceColumn } from '@/components/layout/frames'
import { QuickCaptureProvider } from '@/components/layout/QuickCapture'
import { createRoot } from 'react-dom/client'
import { diffHeader } from '@/diff'
import { HeaderChanges } from '@/components/history/HeaderChanges'
import { PreferencesPanel } from '@/components/settings/PreferencesPanel'
import { SidebarProvider } from '@/components/ui/sidebar'
import PageEditor from '@/pages/PageEditor'
import { PAGE_WIDTH_PREF, PAGE_WIDTHS, setDefaultWidth, type PageWidth } from '@/lib/pageWidth'
import { byLabel, click, installDomShims, mount, settle, type, type FxMounted } from '@/testing/harness'
import { en } from '@/i18n/en-US'
import { zhCN } from '@/i18n/zh-CN'
import { t } from '@/i18n'
import { expectCompactHit } from '@/testing/touch'

// A page's width: its own, in its header, or the person's default; the column of the title, the strip of tools and the
// text follows it from the first paint, and the page's menu changes it by a save of the header alone.

beforeAll(() => {
  installDomShims()
  if (!Range.prototype.getClientRects) {
    Range.prototype.getClientRects = () => [] as unknown as DOMRectList
    Range.prototype.getBoundingClientRect = () => new DOMRect()
  }
  document.elementFromPoint ??= () => null
})
beforeEach(() => localStorage.clear())

let m: FxMounted | undefined
afterEach(async () => {
  await m?.unmount()
  m = undefined
  vi.restoreAllMocks()
})

const shell = (el: React.ReactNode) => (
  <SidebarProvider>
    <QuickCaptureProvider>
      <FileOpsProvider>{el}</FileOpsProvider>
    </QuickCaptureProvider>
  </SidebarProvider>
)

type Owner = (method: string, path: string, body?: unknown) => { status: number; body: any }
let space = ''
let pageId = ''
let owner: Owner

async function openPage(opts: { meta?: Record<string, unknown>; role?: 'editor' | 'viewer'; mode?: string } = {}) {
  if (opts.mode) localStorage.setItem('pb.editor.mode', opts.mode)
  m = await mount(null, {
    signIn: true,
    fixtures: { mode: 'accounts' },
    entries: (fx) => {
      space = sharedSpace(fx.data, opts.role ?? 'editor').info.id
      owner = fx.on(space) as Owner
      const created = owner('POST', '/pages', {
        folder: 'Notes',
        meta: { title: '宽度', ...opts.meta },
        body: '正文\n',
      }).body
      pageId = created.id
      return [`/s/${space}/p/${pageId}`]
    },
    routes: [{ path: '/s/:space/p/:id', element: shell(<PageEditor />) }],
  })
  await settle(
    () =>
      document.querySelector('.pb-prose') !== null &&
      (!opts.mode || opts.mode === 'rich' || document.querySelector('.cm-content') !== null),
    'the editor',
  )
}

const q = <T extends Element = HTMLElement>(sel: string) => document.querySelector<T>(sel)
const column = () => q('.group\\/title')!
const toolbar = () =>
  [...document.querySelectorAll('.border-b.backdrop-blur > div')].find((d) => tokens(d).includes('px-(--bar-side)'))!
const fileOf = () => owner('GET', `/pages/${pageId}`).body as { meta: Record<string, unknown>; body: string }
const saves = () => m!.requests.filter((r) => r.method === 'PUT' && r.url.split('?')[0].endsWith(`/pages/${pageId}`))
const words = (c: string) => c.split(/\s+/).filter(Boolean)
const tokens = (el: Element) => words(el.getAttribute('class') ?? '')
const isColumn = (el: Element, w: PageWidth) => {
  const have = tokens(el)
  const want = words(editorColumn(w)).filter((c) => c.startsWith('max-w') || c.startsWith('max-md:max-w'))
  const others = PAGE_WIDTHS.filter((x) => x !== w).flatMap((x) =>
    words(editorColumn(x)).filter((c) => (c.startsWith('max-w') || c.startsWith('max-md:max-w')) && !want.includes(c)),
  )
  return want.every((c) => have.includes(c)) && others.every((c) => !have.includes(c))
}
const menuOption = (label: string) =>
  [...document.querySelectorAll<HTMLElement>('[data-slot="action-menu"] [role="option"]')].find((o) =>
    o.textContent?.includes(label),
  )
const openMenu = async () => {
  await click(byLabel(t.editor.more)!)
  await settle(() => q('[data-slot="action-menu"] input[role="combobox"]') !== null, 'the menu')
}
const dialog = () => q('[data-slot="page-width-dialog"]')
const choice = (label: string) =>
  [...dialog()!.querySelectorAll<HTMLElement>('[role="radio"]')].find((b) => b.textContent?.trim() === label)!
async function chooseFromMenu(label: string) {
  await openMenu()
  await click(menuOption(t.pageWidth.menu)!)
  await settle(() => dialog() !== null, 'the width dialog')
  await click(choice(label))
  await settle(() => dialog() === null, 'the dialog closed')
}

describe('the column follows the width', () => {
  for (const w of PAGE_WIDTHS)
    it(`a page that names ${w}: the title and the text stand in that column, the tools span the pane`, async () => {
      await openPage({ meta: { page_width: w } })
      expect(isColumn(column(), w)).toBe(true)
      // The strip of tools is the width of the pane at every choice (the page's width is the text's), so the
      // toolbar has room for its groups.
      expect(tokens(toolbar())).toEqual(words(editorToolbarColumn(w)))
      expect(tokens(toolbar()).some((c) => c.startsWith('max-w'))).toBe(false)
      expect(tokens(column())).toEqual(expect.arrayContaining(words(editorColumn(w))))
    })

  it('standard is the column it has always had; a phone has the same width at every choice', () => {
    expect(editorColumn('standard')).toContain('max-w-[39rem]')
    expect(editorColumn('wide')).toContain('max-w-[52rem]')
    expect(editorColumn('full')).toContain('max-w-none')
    expect(editorColumn('standard')).toContain('max-md:max-w-none')
    expect(editorColumn('wide')).toContain('max-md:max-w-none')
  })

  it('a page with no width takes the person’s default, and the default changes under an open page', async () => {
    await openPage()
    expect(isColumn(column(), 'standard')).toBe(true)
    await act(async () => void setDefaultWidth('wide'))
    expect(isColumn(column(), 'wide')).toBe(true)
    expect(tokens(toolbar()).some((c) => c.startsWith('max-w'))).toBe(false)
    await act(async () => void setDefaultWidth('full'))
    expect(isColumn(column(), 'full')).toBe(true)
  })

  it('is right at the first paint, from the preference, with nothing to wait for', async () => {
    localStorage.setItem(PAGE_WIDTH_PREF, JSON.stringify('wide'))
    await openPage()
    expect(isColumn(column(), 'wide')).toBe(true)
  })

  it('the page’s own width wins over the default, standard included', async () => {
    localStorage.setItem(PAGE_WIDTH_PREF, JSON.stringify('full'))
    await openPage({ meta: { page_width: 'standard' } })
    expect(isColumn(column(), 'standard')).toBe(true)
  })

  it('a header written by hand with something else is no width: the default applies', async () => {
    localStorage.setItem(PAGE_WIDTH_PREF, JSON.stringify('wide'))
    await openPage({ meta: { page_width: 'huge' } })
    expect(isColumn(column(), 'wide')).toBe(true)
  })

  it('a reader sees the width the page names', async () => {
    await openPage({ meta: { page_width: 'full' }, role: 'viewer' })
    expect(isColumn(column(), 'full')).toBe(true)
  })
})

describe('the source view follows the width', () => {
  for (const w of PAGE_WIDTHS)
    it(`takes the ${w} column`, async () => {
      await openPage({ meta: { page_width: w }, mode: 'source' })
      const holder = q('.cm-content')!.closest(`[class*="--pb-source-max"]`)!
      expect(tokens(holder)).toContain(sourceColumn(w))
    })
  it('and the two side by side share the pane, the editor side in the width', async () => {
    // jsdom has no media query for the split: stand in for a wide screen.
    const real = window.matchMedia
    window.matchMedia = ((query: string) => ({
      matches: query.includes('min-width: 768px'),
      media: query,
      addEventListener() {},
      removeEventListener() {},
      addListener() {},
      removeListener() {},
      dispatchEvent: () => false,
      onchange: null,
    })) as typeof window.matchMedia
    try {
      await openPage({ meta: { page_width: 'wide' }, mode: 'split' })
      expect(tokens(q('.cm-content')!.closest(`[class*="--pb-source-max"]`)!)).toContain(sourceColumn('wide'))
      expect(isColumn(column(), 'wide')).toBe(true)
    } finally {
      window.matchMedia = real
    }
  })
})

describe('the page’s menu', () => {
  it('has a Page width item, in the page group, that says the width the page has now', async () => {
    await openPage()
    await openMenu()
    const item = menuOption(t.pageWidth.menu)!
    expect(item).toBeDefined()
    expect(item.textContent).toContain(t.pageWidth.standard)
    // It is found by its label and its keywords, in either language.
    expect(en.pageWidth.menu).toBe('Page width…')
    expect(zhCN.pageWidth.menu).toBe('页面宽度…')
    expect(zhCN.pageMenu.keywords.width).not.toBe('')
    expect(en.pageMenu.keywords.width).not.toBe('')
  })

  it('says the default’s width when the page names none, and its own when it does', async () => {
    localStorage.setItem(PAGE_WIDTH_PREF, JSON.stringify('wide'))
    await openPage()
    await openMenu()
    expect(menuOption(t.pageWidth.menu)!.textContent).toContain(t.pageWidth.wide)
  })

  it('opens the choices: my default, standard, wide and full, the one in force marked', async () => {
    await openPage({ meta: { page_width: 'wide' } })
    await openMenu()
    await click(menuOption(t.pageWidth.menu)!)
    await settle(() => dialog() !== null, 'the width dialog')
    const radios = [...dialog()!.querySelectorAll<HTMLElement>('[role="radio"]')]
    expect(radios.map((r) => r.textContent?.trim())).toEqual([
      t.pageWidth.useDefault,
      t.pageWidth.standard,
      t.pageWidth.wide,
      t.pageWidth.full,
    ])
    expect(radios.map((r) => r.getAttribute('aria-checked'))).toEqual(['false', 'false', 'true', 'false'])
    expect(dialog()!.querySelector('[data-slot="page-width-now"]')!.textContent).toBe(
      t.pageWidth.current(t.pageWidth.wide, true),
    )
  })

  it('wide: a save of the header alone, the column changes, and the body stays', async () => {
    await openPage()
    expect('page_width' in fileOf().meta).toBe(false)
    await chooseFromMenu(t.pageWidth.wide)
    await settle(() => isColumn(column(), 'wide'), 'the wide column')
    expect(fileOf().meta.page_width).toBe('wide')
    expect(fileOf().meta.title).toBe('宽度')
    expect(fileOf().body).toBe('正文\n')
    expect(saves()).toHaveLength(1)
    // The menu shows it now.
    await openMenu()
    expect(menuOption(t.pageWidth.menu)!.textContent).toContain(t.pageWidth.wide)
  })

  it('full, then standard (written, so it wins over a wide default), then my default (taken away)', async () => {
    localStorage.setItem(PAGE_WIDTH_PREF, JSON.stringify('wide'))
    await openPage()
    await chooseFromMenu(t.pageWidth.full)
    await settle(() => isColumn(column(), 'full'), 'the full column')
    expect(fileOf().meta.page_width).toBe('full')
    await chooseFromMenu(t.pageWidth.standard)
    await settle(() => isColumn(column(), 'standard'), 'the standard column')
    expect(fileOf().meta.page_width).toBe('standard')
    await chooseFromMenu(t.pageWidth.useDefault)
    await settle(() => isColumn(column(), 'wide'), 'the default column')
    expect('page_width' in fileOf().meta).toBe(false)
    expect(saves()).toHaveLength(3)
  })

  it('what is typed is not part of the save, and stays', async () => {
    await openPage()
    const editor = (q('.pb-prose') as unknown as { editor: import('@tiptap/core').Editor }).editor
    await act(async () => void editor.commands.insertContent('新打的字'))
    await chooseFromMenu(t.pageWidth.wide)
    await settle(() => isColumn(column(), 'wide'), 'the wide column')
    expect(fileOf().body).toBe('正文\n')
    expect(editor.getText()).toContain('新打的字')
  })

  it('a reader has no item for it', async () => {
    await openPage({ role: 'viewer' })
    await openMenu()
    expect(menuOption(t.pageWidth.menu)).toBeUndefined()
  })

  it('the choices are 44px to touch', async () => {
    await openPage()
    await openMenu()
    await click(menuOption(t.pageWidth.menu)!)
    await settle(() => dialog() !== null, 'the width dialog')
    for (const r of dialog()!.querySelectorAll<HTMLElement>('[role="radio"]')) expectCompactHit(r)
  })
})

describe('the personal default, in the settings', () => {
  it('is a choice among the three, standard at first, kept as the preference the editor reads', async () => {
    m = await mount(<PreferencesPanel />, { fixtures: true })
    const select = q<HTMLSelectElement>('#pref-page-width')!
    expect(select.value).toBe('standard')
    expect([...select.options].map((o) => o.value)).toEqual([...PAGE_WIDTHS])
    expect([...select.options].map((o) => o.textContent)).toEqual([
      t.pageWidth.standard,
      t.pageWidth.wide,
      t.pageWidth.full,
    ])
    await type(select, 'wide')
    expect(localStorage.getItem(PAGE_WIDTH_PREF)).toBe(JSON.stringify('wide'))
    await type(select, 'full')
    expect(localStorage.getItem(PAGE_WIDTH_PREF)).toBe(JSON.stringify('full'))
    await type(select, 'standard')
    expect(localStorage.getItem(PAGE_WIDTH_PREF)).toBeNull()
  })

  it('shows what is kept', async () => {
    localStorage.setItem(PAGE_WIDTH_PREF, JSON.stringify('full'))
    m = await mount(<PreferencesPanel />, { fixtures: true })
    expect(q<HTMLSelectElement>('#pref-page-width')!.value).toBe('full')
  })
})

describe('history', () => {
  it('names the key and its values in the changes of the header, in both languages', async () => {
    const host = document.createElement('div')
    document.body.appendChild(host)
    const root = createRoot(host)
    await act(async () =>
      root.render(
        <HeaderChanges
          changes={diffHeader({ title: '甲', page_width: 'wide' }, { title: '甲', page_width: 'full' })}
        />,
      ),
    )
    expect(host.querySelector('dt')!.textContent).toBe(t.history.pageWidthKey)
    expect(host.querySelector('dd')!.textContent).toContain(t.pageWidth.wide)
    expect(host.querySelector('dd')!.textContent).toContain(t.pageWidth.full)
    expect(host.querySelector('dd')!.textContent).not.toContain('page_width')
    expect(en.history.pageWidthKey).toBe('Page width')
    expect(zhCN.history.pageWidthKey).toBe('页面宽度')
    // Taken away, it reads as the default.
    await act(async () => root.render(<HeaderChanges changes={diffHeader({ page_width: 'wide' }, {})} />))
    expect(host.querySelector('dd')!.textContent).toContain(t.pageWidth.wide)
    await act(async () => root.unmount())
    host.remove()
  })
})
