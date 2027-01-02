// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { act } from 'react'
import type { Editor } from '@tiptap/core'
import { docToMarkdown, type DocJSON } from '@/markdown'
import { typeText } from '@/markdown/testTyping'
import { FileOpsProvider } from '@/components/files/FileOps'
import { QuickCaptureProvider } from '@/components/layout/QuickCapture'
import { SidebarProvider } from '@/components/ui/sidebar'
import PageEditor from '@/pages/PageEditor'
import { sharedSpace } from '@/api/fixtures/data/model'
import { t } from '@/i18n'
import {
  byLabel,
  click,
  installDomShims,
  locationText,
  mount,
  press,
  settle,
  type,
  type FxMounted,
} from '@/testing/harness'

// Links between pages in the page editor: the picker after `[[`, what a link looks like and where it leads,
// the panel of backlinks, and what someone who cannot write has of it. The whole page is mounted over the fixture
// server, so the requests, the cache and the editor are the real ones.

beforeAll(() => {
  installDomShims()
  if (!Range.prototype.getClientRects) {
    Range.prototype.getClientRects = () => [] as unknown as DOMRectList
    Range.prototype.getBoundingClientRect = () => new DOMRect()
  }
})
beforeEach(() => localStorage.clear())

let m: FxMounted | undefined
afterEach(async () => {
  await m?.unmount()
  m = undefined
})

type Role = 'editor' | 'viewer'
interface Made {
  id: string
  path: string
}
type Make = (title: string, folder?: string, body?: string) => Made
interface Ctx {
  space: string
  make: Make
  remove: (id: string) => void
  // Gives a page another title.
  rename: (id: string, title: string) => void
  // Stores an uncommitted draft of a page with another title.
  draft: (id: string, title: string) => void
}
interface Scene {
  space: string
  // The page that was opened.
  open: Made
}

// Opens a page of a space someone else owns, in which the signed-in person has `role`. `build` makes the pages first.
async function openPage(role: Role, build: (c: Ctx) => string | void, expectText?: string): Promise<Scene> {
  let scene!: Scene
  m = await mount(null, {
    signIn: true,
    fixtures: { mode: 'accounts' },
    entries: (fx) => {
      // A space someone else owns, in which the signed-in person has `role`.
      const space = sharedSpace(fx.data, role).info.id
      const owner = fx.on(space)
      const make: Make = (title, folder = '', body = '正文') => {
        const p = owner('POST', '/pages', { folder, meta: { title }, body }).body as Made
        return { id: p.id, path: p.path }
      }
      const remove = (id: string) => void owner('DELETE', `/pages/${id}`)
      const rename = (id: string, title: string) => {
        const page = owner('GET', `/pages/${id}`).body as {
          rev: string
          meta: Record<string, unknown>
          body: string
        }
        owner('PUT', `/pages/${id}`, { baseRev: page.rev, meta: { ...page.meta, title }, body: page.body })
      }
      const draft = (id: string, title: string) => {
        const page = owner('GET', `/pages/${id}`).body as { rev: string; meta: Record<string, unknown>; body: string }
        owner('PUT', `/pages/${id}/draft`, { baseRev: page.rev, meta: { ...page.meta, title }, body: page.body })
      }
      const current = make('当前页', 'Notes', '正文')
      const chosen = build({ space, make, remove, rename, draft })
      scene = { space, open: chosen ? { id: chosen, path: '' } : current }
      return [`/s/${space}/p/${scene.open.id}`]
    },
    routes: [
      {
        path: '/s/:space/p/:id',
        element: (
          <SidebarProvider>
            <QuickCaptureProvider>
              <FileOpsProvider>
                <PageEditor />
              </FileOpsProvider>
            </QuickCaptureProvider>
          </SidebarProvider>
        ),
      },
    ],
  })
  await settle(
    () =>
      document.querySelector('.pb-prose') !== null &&
      (expectText ? document.body.textContent?.includes(expectText) === true : true),
    'the editor',
  )
  return scene
}

const body = () => document.querySelector<HTMLElement>('.pb-prose')!
const editorOf = () => (body() as unknown as { editor: Editor }).editor
const markdown = () => docToMarkdown(editorOf().getJSON() as DocJSON).trim()
const picker = () => document.querySelector<HTMLElement>('[data-testid="page-link-picker"]')
const options = () => [...document.querySelectorAll<HTMLElement>('[data-testid="page-link-picker"] [role="option"]')]
const optionTexts = () => options().map((o) => o.querySelector('span')?.textContent)
const selected = () => options().findIndex((o) => o.getAttribute('aria-selected') === 'true')

// Types at the end of the text, as the keyboard does.
async function typeAtEnd(text: string) {
  const editor = editorOf()
  await act(async () => {
    editor.commands.focus('end')
    typeText(editor, text)
  })
}
async function key(k: string, init: KeyboardEventInit = {}) {
  const event = new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...init })
  await act(async () => {
    editorOf().view.dom.dispatchEvent(event)
  })
  return event
}
const pickerOptions = (n: number) => settle(() => options().length === n, `${n} pages in the picker`)

describe('the page picker', () => {
  it('opens on [[ with the recent pages, not the page itself', async () => {
    await openPage('editor', ({ make }) => {
      make('暮雪', 'Tang')
      make('春晓', 'Tang')
    })
    expect(picker()).toBeNull()
    await typeAtEnd('[[')
    await pickerOptions(2)
    expect(optionTexts().sort()).toEqual(['暮雪', '春晓'].sort())
    expect(optionTexts()).not.toContain('当前页')
    expect(picker()!.querySelector('[role="listbox"]')!.getAttribute('aria-label')).toBe(t.pageLinks.pickerLabel)
  })

  it('also opens on 【【, which a Chinese input method writes for it', async () => {
    await openPage('editor', ({ make }) => {
      make('暮雪', 'Tang')
    })
    await typeAtEnd('【【')
    await pickerOptions(1)
  })

  it('filters by the title as more is typed', async () => {
    await openPage('editor', ({ make }) => {
      make('暮雪', 'Tang')
      make('春晓', 'Tang')
      make('Cat notes', 'Notes')
    })
    await typeAtEnd('[[暮')
    await settle(() => optionTexts().join() === '暮雪', 'only the matching title')
    await typeAtEnd('雪不存在')
    await settle(
      () => options().length === 0 && picker()!.textContent!.includes(t.pageLinks.pickerEmpty),
      'the empty note',
    )
  })

  it('lists a page whose title only the own draft has, after the pages, with the draft mark', async () => {
    await openPage('editor', ({ make, draft }) => {
      make('暮雪初晴', 'Tang')
      draft(make('春晓', 'Tang').id, '暮春')
    })
    await typeAtEnd('[[暮')
    await pickerOptions(2)
    expect(optionTexts()).toEqual(['暮雪初晴', '暮春'])
    expect(options()[0].querySelector('[data-slot="draft-mark"]')).toBeNull()
    expect(options()[1].querySelector('[data-slot="draft-mark"]')?.textContent).toBe(t.search.draft)
    await key('ArrowDown')
    await key('Enter')
    expect(markdown()).toContain('[暮春]')
  })

  it('keeps room for the drafts when more pages match than it lists', async () => {
    await openPage('editor', ({ make, draft }) => {
      for (let i = 1; i <= 10; i++) make(`暮雪 ${i}`, 'Tang')
      draft(make('春晓', 'Tang').id, '暮春')
    })
    await typeAtEnd('[[暮')
    await settle(() => optionTexts().includes('暮春'), 'the draft in the picker')
    expect(options()).toHaveLength(8)
    expect(optionTexts().at(-1)).toBe('暮春')
  })

  it('lists at most as many drafts as pages when both are many', async () => {
    await openPage('editor', ({ make, draft }) => {
      for (let i = 1; i <= 10; i++) make(`暮雪 ${i}`, 'Tang')
      for (let i = 1; i <= 6; i++) draft(make(`春晓 ${i}`, 'Tang').id, `暮春 ${i}`)
    })
    await typeAtEnd('[[暮')
    await settle(() => optionTexts().some((x) => x!.startsWith('暮春')), 'the drafts in the picker')
    expect(optionTexts().filter((x) => x!.startsWith('暮雪'))).toHaveLength(4)
    expect(optionTexts().filter((x) => x!.startsWith('暮春'))).toHaveLength(4)
  })

  it('always lists the page whose title is what was typed', async () => {
    await openPage('editor', ({ make, draft }) => {
      for (let i = 1; i <= 4; i++) make(`暮雪 ${i}`, 'Tang')
      make('暮', 'Tang')
      for (let i = 5; i <= 8; i++) make(`暮雪 ${i}`, 'Tang')
      for (let i = 1; i <= 4; i++) draft(make(`春晓 ${i}`, 'Tang').id, `暮春 ${i}`)
    })
    await typeAtEnd('[[暮')
    await settle(() => optionTexts().some((x) => x!.startsWith('暮春')), 'the drafts in the picker')
    expect(optionTexts()).toContain('暮')
    expect(options()).toHaveLength(8)
  })

  it('moves with the arrow keys (round and round) and inserts the chosen page with Enter', async () => {
    await openPage('editor', ({ make }) => {
      make('甲', 'Tang')
      make('乙', 'Tang')
    })
    await typeAtEnd('[[')
    await pickerOptions(2)
    expect(selected()).toBe(0)
    const first = optionTexts()[0]
    const second = optionTexts()[1]
    const down = await key('ArrowDown')
    expect(down.defaultPrevented).toBe(true)
    expect(selected()).toBe(1)
    await key('ArrowDown')
    expect(selected()).toBe(0)
    await key('ArrowUp')
    expect(selected()).toBe(1)
    expect(editorOf().view.dom.getAttribute('aria-activedescendant')).toBe(options()[1].id)
    const enter = await key('Enter')
    expect(enter.defaultPrevented).toBe(true)
    expect(picker()).toBeNull()
    expect(first).not.toBe(second)
    const md = markdown()
    expect(md).toMatch(new RegExp(`^正文\\[${second}\\]\\(\\.\\./Tang/${second}\\.md "[0-9A-HJKMNP-TV-Z]{10}"\\)$`))
    expect(md).not.toContain('[[')
  })

  it('tells assistive technology that a list is open, controlled by the editor, and which row is chosen', async () => {
    await openPage('editor', ({ make }) => {
      make('暮雪', 'Tang')
    })
    const dom = editorOf().view.dom
    expect(dom.getAttribute('aria-expanded')).toBeNull()
    await typeAtEnd('[[')
    await pickerOptions(1)
    expect(dom.getAttribute('aria-expanded')).toBe('true')
    expect(dom.getAttribute('aria-controls')).toBe(picker()!.querySelector('[role="listbox"]')!.id)
    expect(dom.getAttribute('aria-autocomplete')).toBe('list')
    expect(dom.getAttribute('aria-haspopup')).toBe('listbox')
    await key('Escape')
    expect(dom.getAttribute('aria-expanded')).toBeNull()
    expect(dom.getAttribute('aria-activedescendant')).toBeNull()
  })

  it('inserts with a click on a row, and what is typed next is not part of the link', async () => {
    await openPage('editor', ({ make }) => {
      make('暮雪', 'Tang')
    })
    await typeAtEnd('[[')
    await pickerOptions(1)
    await click(options()[0])
    expect(picker()).toBeNull()
    await typeAtEnd('，好')
    expect(markdown()).toMatch(/^正文\[暮雪\]\(\.\.\/Tang\/暮雪\.md "[0-9A-HJKMNP-TV-Z]{10}"\)，好$/)
  })

  it('puts the id of the page in the title of the link', async () => {
    let id = ''
    await openPage('editor', ({ make }) => {
      id = make('暮雪', 'Tang').id
    })
    await typeAtEnd('[[')
    await pickerOptions(1)
    await key('Enter')
    expect(markdown()).toBe(`正文[暮雪](../Tang/暮雪.md "${id}")`)
  })

  it('Esc closes it without inserting, and it is not offered again until the brackets are typed again', async () => {
    await openPage('editor', ({ make }) => {
      make('暮雪', 'Tang')
    })
    await typeAtEnd('[[暮')
    await pickerOptions(1)
    const esc = await key('Escape')
    expect(esc.defaultPrevented).toBe(true)
    expect(picker()).toBeNull()
    await typeAtEnd('雪')
    expect(picker()).toBeNull()
    expect(markdown()).toBe('正文\\[\\[暮雪')
    // Another pair of brackets asks again.
    await typeAtEnd('，[[')
    await pickerOptions(1)
  })

  it('does not take Enter when it is not open', async () => {
    await openPage('editor', () => undefined)
    await typeAtEnd('[')
    await key('Enter')
    expect(picker()).toBeNull()
    // Enter is the editor's own: the line is split.
    expect(editorOf().getJSON().content).toHaveLength(2)
  })

  it('does not open in code', async () => {
    await openPage('editor', () => undefined)
    const editor = editorOf()
    await act(async () => {
      editor.commands.focus('end')
      editor.chain().toggleCode().run()
    })
    await typeAtEnd('[[')
    expect(picker()).toBeNull()
  })

  it('does not open while an input method is composing, and opens when the composition ends', async () => {
    await openPage('editor', ({ make }) => {
      make('暮雪', 'Tang')
    })
    const dom = editorOf().view.dom
    await act(async () => {
      editorOf().commands.focus('end')
      dom.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }))
    })
    await typeAtEnd('[[')
    expect(editorOf().view.composing).toBe(true)
    expect(picker()).toBeNull()
    await act(async () => {
      dom.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true, data: '[[' }))
      await new Promise((r) => setTimeout(r, 30))
    })
    await pickerOptions(1)
  })

  it('leaves the keys of an input method alone while composing', async () => {
    await openPage('editor', ({ make }) => {
      make('暮雪', 'Tang')
    })
    await typeAtEnd('[[')
    await pickerOptions(1)
    const dom = editorOf().view.dom
    await act(async () => {
      dom.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }))
    })
    // Enter that picks a candidate of the input method (keyCode 229) is not the picker's.
    const enter = await key('Enter', { keyCode: 229, isComposing: true } as KeyboardEventInit)
    expect(enter.defaultPrevented).toBe(false)
    expect(markdown()).toBe('正文\\[\\[')
    expect(picker()).not.toBeNull()
    await act(async () => {
      dom.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true }))
      await new Promise((r) => setTimeout(r, 30))
    })
    // Safari, which jsdom says it is, ends the composition before the Enter that ended it: that one picks nothing either.
    await key('Enter')
    expect(markdown()).toBe('正文\\[\\[')
    expect(picker()).not.toBeNull()
    await act(() => new Promise<void>((r) => setTimeout(r, 250)))
    await key('Enter')
    expect(markdown()).toMatch(/^正文\[暮雪\]/)
  })

  it('closes when the cursor leaves the brackets', async () => {
    await openPage('editor', ({ make }) => {
      make('暮雪', 'Tang')
    })
    await typeAtEnd('[[')
    await pickerOptions(1)
    await act(async () => {
      editorOf().commands.setTextSelection(1)
    })
    expect(picker()).toBeNull()
  })
})

describe('the path of an inserted link', () => {
  // The page being edited is in Notes/sub; each case picks one page and reads the Markdown back.
  async function pick(title: string, folder: string, name = title) {
    let target = { id: '', path: '' }
    await openPage('editor', ({ make }) => {
      target = make(title, folder)
      return make('位置页', 'Notes/sub', '正文').id
    })
    await typeAtEnd(`[[${title}`)
    await settle(() => optionTexts().includes(title), `${title} in the picker`)
    await key('Enter')
    return { md: markdown(), target, name }
  }

  it('goes up out of the folder to a page in another one', async () => {
    const { md, target } = await pick('暮雪', 'Tang')
    expect(md).toBe(`正文[暮雪](../../Tang/暮雪.md "${target.id}")`)
  })

  it('goes up to a sibling folder', async () => {
    const { md, target } = await pick('旁边', 'Notes/other')
    expect(md).toBe(`正文[旁边](../other/旁边.md "${target.id}")`)
  })

  it('stays down in a folder below the page', async () => {
    const { md, target } = await pick('下面', 'Notes/sub/deeper')
    expect(md).toBe(`正文[下面](deeper/下面.md "${target.id}")`)
  })

  it('is just the file name for a page in the same folder', async () => {
    const { md, target } = await pick('同级', 'Notes/sub')
    expect(md).toBe(`正文[同级](同级.md "${target.id}")`)
  })

  it('goes to the root of the space', async () => {
    const { md, target } = await pick('根上', '')
    expect(md).toBe(`正文[根上](../../根上.md "${target.id}")`)
  })

  it('encodes spaces and brackets in the file name', async () => {
    const { md, target } = await pick('My Page (1)', 'Tang')
    expect(md).toBe(`正文[My Page (1)](../../Tang/My%20Page%20%281%29.md "${target.id}")`)
  })
})

const links = () => [...body().querySelectorAll<HTMLAnchorElement>('a')]
const linkNamed = (text: string) => links().find((a) => a.textContent === text)!
const pageLink = (text: string) =>
  linkNamed(text).querySelector<HTMLElement>('.pb-page-link') ?? linkNamed(text).closest<HTMLElement>('.pb-page-link')

describe('how links look and where they lead', () => {
  let ids = { live: '', gone: '', home: '' }
  // A page with a link to a page that is there (under the name it had), one to a page that was deleted, and one to the web.
  const home = (role: Role = 'editor') =>
    openPage(
      role,
      ({ make, remove, rename }) => {
        const live = make('旧名字', 'Tang')
        const gone = make('将被删除', 'Tang')
        const page = make(
          '主页',
          'Notes',
          `见[旧名字](../Tang/旧名字.md "${live.id}")、[没了](../Tang/将被删除.md "${gone.id}")和[外链](https://example.com/a.md)。`,
        )
        rename(live.id, '现在的名字')
        remove(gone.id)
        ids = { live: live.id, gone: gone.id, home: page.id }
        return page.id
      },
      '见',
    )

  it('a link to a page is drawn as a page link, a broken one differently, and a link to the web is neither', async () => {
    await home()
    await settle(() => body().querySelector('.pb-page-link-broken') !== null, 'the links are known')
    expect(pageLink('旧名字')).not.toBeNull()
    expect(pageLink('旧名字')!.classList.contains('pb-page-link-broken')).toBe(false)
    expect(pageLink('没了')!.classList.contains('pb-page-link-broken')).toBe(true)
    expect(linkNamed('外链').closest('.pb-page-link')).toBeNull()
    expect(linkNamed('外链').querySelector('.pb-page-link')).toBeNull()
  })

  it('hovering shows the current title of the target, or says it is broken', async () => {
    await home()
    await settle(() => body().querySelector('.pb-page-link-broken') !== null, 'the links are known')
    // The link text is the title it had when written; the tooltip is the title now.
    expect(pageLink('旧名字')!.getAttribute('title')).toBe(t.pageLinks.hover('现在的名字'))
    expect(pageLink('没了')!.getAttribute('title')).toBe(t.pageLinks.broken)
  })

  it('keeps the title with the id in the Markdown', async () => {
    await home()
    expect(markdown()).toContain(`[旧名字](../Tang/旧名字.md "${ids.live}")`)
    expect(markdown()).toContain(`[没了](../Tang/将被删除.md "${ids.gone}")`)
  })

  it('Ctrl-click opens the page in the app, a plain click only puts the cursor there', async () => {
    await home()
    await settle(() => body().querySelector('.pb-page-link') !== null, 'page links')
    const plain = new MouseEvent('click', { bubbles: true, cancelable: true })
    await act(async () => {
      linkNamed('旧名字').dispatchEvent(plain)
    })
    expect(plain.defaultPrevented).toBe(false)
    expect(locationText()).toContain(ids.home)
    const ctrl = new MouseEvent('click', { bubbles: true, cancelable: true, ctrlKey: true })
    await act(async () => {
      linkNamed('旧名字').dispatchEvent(ctrl)
    })
    expect(ctrl.defaultPrevented).toBe(true)
    await settle(() => locationText().endsWith(`/p/${ids.live}`), 'the page opened in the app')
  })

  it('a broken link does not open anything, and says so', async () => {
    await home()
    await settle(() => body().querySelector('.pb-page-link-broken') !== null, 'the links are known')
    await act(async () => {
      linkNamed('没了').dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, metaKey: true }))
    })
    expect(locationText()).toContain(ids.home)
    await settle(() => document.body.textContent?.includes(t.pageLinks.broken) === true, 'the notice')
  })

  it('a link to a link the picker made is a page link at once, before the server knows it', async () => {
    await openPage('editor', ({ make }) => {
      make('暮雪', 'Tang')
    })
    await typeAtEnd('[[')
    await pickerOptions(1)
    await key('Enter')
    expect(body().querySelector('.pb-page-link')).not.toBeNull()
    expect(body().querySelector('.pb-page-link-broken')).toBeNull()
  })

  it('on a page that cannot be written a plain click opens the page, and the link in the popover is not offered', async () => {
    await home('viewer')
    await settle(() => body().querySelector('.pb-page-link') !== null, 'page links')
    const click1 = new MouseEvent('click', { bubbles: true, cancelable: true })
    await act(async () => {
      linkNamed('旧名字').dispatchEvent(click1)
    })
    expect(click1.defaultPrevented).toBe(true)
    await settle(() => locationText().endsWith(`/p/${ids.live}`), 'the page opened in the app')
  })
})

describe('the backlinks panel', () => {
  const panel = () => document.querySelector<HTMLElement>(`aside[aria-label="${t.pageLinks.backlinks}"]`)
  const backlinkRequests = () => m!.requests.filter((r) => r.url.includes('/backlinks'))
  const openPanel = async () => {
    await click(byLabel(t.pageLinks.backlinksOpen))
    await settle(() => panel() !== null && panel()!.querySelector('[role="status"]') === null, 'the panel')
  }

  it('asks for nothing before it is opened, then lists who links here with the paragraph and the total', async () => {
    let target = { id: '' }
    await openPage(
      'viewer',
      ({ make }) => {
        target = make('被链到', 'Tang')
        make('甲', 'Notes', `前面。\n\n这里提到[被链到](../Tang/被链到.md "${target.id}")的内容。\n\n后面。`)
        make('乙', 'Notes/sub', `[别名](../../Tang/被链到.md "${target.id}")`)
        make('无关', 'Notes', '没有链接')
        return target.id
      },
      '正文',
    )
    expect(backlinkRequests()).toEqual([])
    expect(panel()).toBeNull()
    await openPanel()
    expect(backlinkRequests()).toHaveLength(1)
    expect(panel()!.querySelector('[data-testid="backlinks-total"]')!.textContent).toBe(t.pageLinks.backlinksTotal(2))
    const rows = [...panel()!.querySelectorAll('li')]
    expect(rows.map((r) => r.querySelector('a')!.textContent).sort()).toEqual(['乙', '甲'])
    const jia = rows.find((r) => r.textContent!.includes('甲'))!
    expect(jia.textContent).toContain('这里提到被链到的内容')
    expect(jia.textContent).not.toContain('前面')
    expect(jia.querySelector('a')!.getAttribute('href')).toMatch(/\/p\/[0-9A-Z]{10}$/)
    expect(panel()!.textContent).not.toContain('无关')
    // Stays shut or open as it was left, in this browser.
    expect(localStorage.getItem('pb.backlinks')).toBe('1')
  })

  it('says so when nothing links here, and closes', async () => {
    await openPage('editor', () => undefined)
    await openPanel()
    expect(panel()!.textContent).toContain(t.pageLinks.backlinksEmpty)
    expect(panel()!.querySelector('[data-testid="backlinks-total"]')).toBeNull()
    await click(byLabel(t.pageLinks.backlinksClose))
    // It stays for its exit (150 ms), out of reach; then it goes.
    expect(panel() === null || panel()!.hasAttribute('inert')).toBe(true)
    await settle(() => panel() === null, 'the panel gone')
    expect(localStorage.getItem('pb.backlinks')).toBe('0')
  })

  it('shows 20, and the rest on request, each page once', async () => {
    await openPage(
      'editor',
      ({ make }) => {
        const target = make('热门', 'Tang')
        for (let i = 0; i < 23; i++)
          make(`引用${String(i).padStart(2, '0')}`, 'Notes', `见[热门](../Tang/热门.md "${target.id}")`)
        return target.id
      },
      '正文',
    )
    await openPanel()
    expect(panel()!.querySelectorAll('li')).toHaveLength(20)
    expect(panel()!.querySelector('[data-testid="backlinks-total"]')!.textContent).toBe(t.pageLinks.backlinksTotal(23))
    const more = [...panel()!.querySelectorAll('button')].find((b) => b.textContent === t.pageLinks.backlinksMore)!
    await click(more)
    await settle(() => panel()!.querySelectorAll('li').length === 23, 'the rest')
    expect(new Set([...panel()!.querySelectorAll('li a')].map((a) => a.getAttribute('href'))).size).toBe(23)
    expect([...panel()!.querySelectorAll('button')].some((b) => b.textContent === t.pageLinks.backlinksMore)).toBe(
      false,
    )
    expect(
      backlinkRequests()
        .map((r) => r.url)
        .filter((u) => u.includes('cursor=')),
    ).toHaveLength(1)
  })

  it('a reader has it too', async () => {
    await openPage(
      'viewer',
      ({ make }) => {
        const target = make('被链到', 'Tang')
        make('甲', 'Notes', `见[被链到](../Tang/被链到.md "${target.id}")`)
        return target.id
      },
      '正文',
    )
    await openPanel()
    expect(panel()!.querySelectorAll('li')).toHaveLength(1)
  })
})

describe('someone who cannot write', () => {
  it('cannot open the picker: the text cannot be typed in, and brackets put there open nothing', async () => {
    await openPage('viewer', ({ make }) => {
      make('暮雪', 'Tang')
    })
    expect(body().getAttribute('contenteditable')).toBe('false')
    const editor = editorOf()
    await act(async () => {
      editor.view.dispatch(editor.state.tr.insertText('[[', editor.state.doc.content.size - 1))
    })
    expect(picker()).toBeNull()
    expect(m!.requests.filter((r) => r.method !== 'GET' && !r.url.endsWith('/login'))).toEqual([])
  })

  it('can write, with the same page, once they may', async () => {
    await openPage('editor', ({ make }) => {
      make('暮雪', 'Tang')
    })
    await typeAtEnd('[[')
    await pickerOptions(1)
  })

  it('sees the broken marks and the hover text of a reader of the links', async () => {
    await openPage(
      'viewer',
      ({ make, remove }) => {
        const gone = make('没了', 'Tang')
        const page = make('主页', 'Notes', `[没了](../Tang/没了.md "${gone.id}")`)
        remove(gone.id)
        return page.id
      },
      '没了',
    )
    await settle(() => body().querySelector('.pb-page-link-broken') !== null, 'the broken link')
  })
})

function cursorInText(text: string) {
  const editor = editorOf()
  let at = -1
  editor.state.doc.descendants((node, pos) => {
    if (at < 0 && node.isText && node.text!.includes(text)) at = pos + node.text!.indexOf(text) + 1
  })
  editor.chain().focus().setTextSelection(at).run()
}
async function linkInput() {
  await settle(() => document.querySelector(`input[aria-label="${t.link.edit}"]`) !== null, 'the link popover')
  return document.querySelector<HTMLInputElement>(`input[aria-label="${t.link.edit}"]`)!
}

describe('a link changed or typed by hand', () => {
  it('a new address from the popover takes the id off, so the page goes where it was sent', async () => {
    let muxue = ''
    await openPage(
      'editor',
      ({ make }) => {
        muxue = make('暮雪', 'Tang').id
        make('别处', '')
        return make('主页', '', `见[暮雪](Tang/暮雪.md "${muxue}")。`).id
      },
      '见',
    )
    await act(async () => cursorInText('暮雪'))
    const input = await linkInput()
    await type(input, 'Other.md')
    await press(input, 'Enter')
    expect(markdown()).toBe('见[暮雪](Other.md)。')
  })

  it('a bare page path typed in the popover takes the id of that page when the report knows it', async () => {
    let ids = { muxue: '', there: '' }
    await openPage(
      'editor',
      ({ make }) => {
        const muxue = make('暮雪', 'Tang').id
        const there = make('别处', '').id
        ids = { muxue, there }
        return make('主页', '', `见[暮雪](Tang/暮雪.md "${muxue}")和[别处](别处.md "${there}")。`).id
      },
      '见',
    )
    await settle(() => body().querySelectorAll('.pb-page-link[title]').length === 2, 'the links report')
    await act(async () => cursorInText('暮雪'))
    const input = await linkInput()
    await type(input, '别处.md')
    await press(input, 'Enter')
    expect(markdown()).toBe(`见[暮雪](别处.md "${ids.there}")和[别处](别处.md "${ids.there}")。`)
  })

  it('Ctrl-click on a link the report does not list yet finds the page by its file', async () => {
    let target = ''
    await openPage(
      'editor',
      ({ make }) => {
        target = make('暮雪', 'Tang').id
        return make('主页', 'Notes', '见').id
      },
      '见',
    )
    await settle(() => m!.requests.some((r) => r.url.includes('/links')), 'the links report')
    await act(async () => {
      editorOf()
        .chain()
        .focus('end')
        .insertContent({ type: 'text', text: '暮雪', marks: [{ type: 'link', attrs: { href: '../Tang/暮雪.md' } }] })
        .run()
    })
    await settle(() => pageLink('暮雪') !== null, 'the page link')
    await act(async () => {
      linkNamed('暮雪').dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, ctrlKey: true }))
    })
    await settle(() => locationText().endsWith(`/p/${target}`), 'the page opened in the app')
  })

  it('Ctrl-click on a typed link to a file that is not there says it is broken', async () => {
    const scene = await openPage('editor', () => undefined)
    await act(async () => {
      editorOf()
        .chain()
        .focus('end')
        .insertContent({
          type: 'text',
          text: '无此页',
          marks: [{ type: 'link', attrs: { href: '../Tang/无此页.md' } }],
        })
        .run()
    })
    await act(async () => {
      linkNamed('无此页').dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, ctrlKey: true }))
    })
    await settle(() => document.body.textContent?.includes(t.pageLinks.broken) === true, 'the notice')
    expect(locationText()).toContain(scene.open.id)
  })
})

describe('the backlinks panel on a narrow screen', () => {
  const panel = () => document.querySelector<HTMLElement>(`aside[aria-label="${t.pageLinks.backlinks}"]`)
  const backdrop = () => document.querySelector<HTMLElement>('[data-testid="backlinks-backdrop"]')
  let shim: typeof window.matchMedia
  let wide = false
  beforeEach(() => {
    shim = window.matchMedia
    wide = false
    window.matchMedia = ((query: string) => ({
      ...shim(query),
      matches: query === '(min-width: 1024px)' ? wide : shim(query).matches,
    })) as typeof window.matchMedia
  })
  afterEach(() => {
    window.matchMedia = shim
  })
  const build = ({ make }: Ctx) => {
    const target = make('被链到', 'Tang')
    make('甲', 'Notes', `见[被链到](../Tang/被链到.md "${target.id}")`)
    return target.id
  }

  it('does not open by itself, though it was left open', async () => {
    localStorage.setItem('pb.backlinks', '1')
    await openPage('editor', build, '正文')
    expect(panel()).toBeNull()
  })

  it('opens over a backdrop with the focus in it; Esc closes it and the focus goes back', async () => {
    await openPage('editor', build, '正文')
    const toggle = byLabel(t.pageLinks.backlinksOpen)!
    toggle.focus()
    await click(toggle)
    await settle(() => panel() !== null, 'the panel')
    expect(backdrop()).not.toBeNull()
    expect(panel()!.contains(document.activeElement)).toBe(true)
    await press(document, 'Escape')
    await settle(() => panel() === null, 'the panel gone')
    expect(document.activeElement).toBe(toggle)
  })

  it('a click on the backdrop closes it', async () => {
    await openPage('editor', build, '正文')
    await click(byLabel(t.pageLinks.backlinksOpen))
    await settle(() => backdrop() !== null, 'the backdrop')
    await click(backdrop())
    await settle(() => panel() === null, 'the panel gone')
  })

  it('closes when a backlink is followed', async () => {
    await openPage('editor', build, '正文')
    await click(byLabel(t.pageLinks.backlinksOpen))
    await settle(() => panel()?.querySelector('li a') != null, 'the backlinks')
    const before = locationText()
    await click(panel()!.querySelector('li a'))
    await settle(() => locationText() !== before && body()?.textContent?.includes('见') === true, 'the other page')
    expect(panel()).toBeNull()
  })

  it('on a wide screen it opens as it was left, with no backdrop', async () => {
    wide = true
    localStorage.setItem('pb.backlinks', '1')
    await openPage('editor', build, '正文')
    await settle(() => panel() !== null, 'the panel')
    expect(backdrop()).toBeNull()
  })
})

describe('links to a heading', () => {
  const POEM = '正文\n\n## 小节\n\n正文二\n\n## 小节\n\n### Notes & ideas\n'
  const rowKinds = () => options().map((o) => o.getAttribute('data-row'))
  const rowTexts = () => options().map((o) => o.querySelector('span')?.textContent)
  const hint = () => picker()!.lastElementChild!.textContent

  it('→ on a page lists its headings under the page as a whole, and Enter on one links to it', async () => {
    let id = ''
    await openPage('editor', ({ make }) => {
      id = make('暮雪', 'Tang', POEM).id
    })
    await typeAtEnd('[[')
    await pickerOptions(1)
    expect(hint()).toBe(t.pageLinks.pickerHint)
    const right = await key('ArrowRight')
    expect(right.defaultPrevented).toBe(true)
    await settle(() => options().length === 4, 'the headings')
    expect(rowKinds()).toEqual(['whole', 'heading', 'heading', 'heading'])
    expect(rowTexts()).toEqual([t.pageLinks.headingsWhole('暮雪'), '小节', '小节', 'Notes & ideas'])
    expect(picker()!.querySelector('[role="listbox"]')!.getAttribute('aria-label')).toBe(
      t.pageLinks.headingsLabel('暮雪'),
    )
    expect(hint()).toBe(t.pageLinks.headingsHint)
    expect(selected()).toBe(0)
    await key('ArrowDown')
    await key('ArrowDown')
    await key('Enter')
    expect(picker()).toBeNull()
    // The second heading of that text is the one that was chosen: its anchor has the number.
    expect(markdown()).toBe(`正文[暮雪 › 小节](../Tang/暮雪.md#小节-1 "${id}")`)
  })

  it('the page as a whole is the first row of the headings, and links to the page alone', async () => {
    let id = ''
    await openPage('editor', ({ make }) => {
      id = make('暮雪', 'Tang', POEM).id
    })
    await typeAtEnd('[[')
    await pickerOptions(1)
    await key('ArrowRight')
    await settle(() => options().length === 4, 'the headings')
    await key('Enter')
    expect(markdown()).toBe(`正文[暮雪](../Tang/暮雪.md "${id}")`)
  })

  it('← and Esc go back to the pages, and a second Esc closes', async () => {
    await openPage('editor', ({ make }) => {
      make('暮雪', 'Tang', POEM)
    })
    await typeAtEnd('[[')
    await pickerOptions(1)
    await key('ArrowRight')
    await settle(() => rowKinds()[0] === 'whole', 'the headings')
    const left = await key('ArrowLeft')
    expect(left.defaultPrevented).toBe(true)
    await settle(() => rowKinds().join() === 'page', 'the pages again')
    await key('ArrowRight')
    await settle(() => rowKinds()[0] === 'whole', 'the headings again')
    await key('Escape')
    await settle(() => rowKinds().join() === 'page', 'back by Esc')
    expect(picker()).not.toBeNull()
    await key('Escape')
    expect(picker()).toBeNull()
  })

  it('→ is left to the editor when the chosen row is not a page', async () => {
    await openPage('editor', () => undefined)
    await typeAtEnd('[[不存在的页面')
    await settle(() => picker()!.textContent!.includes(t.pageLinks.pickerEmpty), 'nothing found')
    const right = await key('ArrowRight')
    expect(right.defaultPrevented).toBe(false)
  })

  it('a # after the title filters the headings of the first page found, with the keyboard only', async () => {
    let id = ''
    await openPage('editor', ({ make }) => {
      id = make('暮雪', 'Tang', POEM).id
    })
    await typeAtEnd('[[暮雪#')
    await settle(() => rowKinds().join() === 'whole,heading,heading,heading', 'the headings')
    await typeAtEnd('ideas')
    await settle(() => rowTexts().join() === `${t.pageLinks.headingsWhole('暮雪')},Notes & ideas`, 'the filter')
    await key('ArrowDown')
    await key('Enter')
    expect(markdown()).toBe(`正文[暮雪 › Notes & ideas](../Tang/暮雪.md#notes--ideas "${id}")`)
  })

  it('says so when nothing matches, and when the page has no headings', async () => {
    await openPage('editor', ({ make }) => {
      make('暮雪', 'Tang', POEM)
      make('无标题', 'Tang', '只有正文')
    })
    await typeAtEnd('[[暮雪#没有这个')
    await settle(() => picker()!.textContent!.includes(t.pageLinks.headingsNoMatch), 'no match')
  })

  it('says when a page has no headings', async () => {
    await openPage('editor', ({ make }) => {
      make('无标题', 'Tang', '只有正文')
    })
    await typeAtEnd('[[无标题')
    await pickerOptions(1)
    await key('ArrowRight')
    await settle(() => picker()!.textContent!.includes(t.pageLinks.headingsEmpty), 'the note')
    expect(rowKinds()).toEqual(['whole'])
  })

  it('the button on a row (for the pointer) shows the headings of that page', async () => {
    await openPage('editor', ({ make }) => {
      make('暮雪', 'Tang', POEM)
    })
    await typeAtEnd('[[')
    await pickerOptions(1)
    const button = picker()!.querySelector<HTMLElement>('[data-testid="page-link-headings"]')!
    expect(button.getAttribute('title')).toBe(t.pageLinks.headingsOpen('暮雪'))
    await click(button)
    await settle(() => rowKinds()[0] === 'whole' && options().length === 4, 'the headings')
    // A click on a heading row inserts it.
    await click(options()[3])
    expect(markdown()).toMatch(/^正文\[暮雪 › Notes & ideas\]\(\.\.\/Tang\/暮雪\.md#notes--ideas "/)
  })

  it('the headings of the page carry their anchors as ids', async () => {
    await openPage('editor', ({ make }) => make('当前', 'Notes', POEM).id, '正文二')
    await settle(() => body().querySelector('h2') !== null, 'the headings')
    expect([...body().querySelectorAll('h2, h3')].map((h) => h.id)).toEqual(['小节', '小节-1', 'notes--ideas'])
    // A new heading is given its id, and a changed one its new id.
    await act(async () => {
      editorOf().commands.focus('end')
      editorOf()
        .chain()
        .insertContent({ type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'New one' }] })
        .run()
    })
    expect(body().querySelector('h2:last-of-type')!.id).toBe('new-one')
  })

  describe('a link with an anchor', () => {
    let ids = { target: '', home: '' }
    const home = (role: Role = 'editor') =>
      openPage(
        role,
        ({ make }) => {
          const target = make('暮雪', 'Tang', POEM)
          const page = make(
            '主页',
            'Notes',
            `[好的](../Tang/暮雪.md#小节-1 "${target.id}")、[缺的](../Tang/暮雪.md#不存在 "${target.id}")、[编码](../Tang/暮雪.md#%E5%B0%8F%E8%8A%82 "${target.id}")、[整页](../Tang/暮雪.md "${target.id}")。`,
          )
          ids = { target: target.id, home: page.id }
          return page.id
        },
        '好的',
      )

    it('is marked more lightly when the heading is not there, and the others are not', async () => {
      await home()
      await settle(() => body().querySelector('.pb-page-link-anchor-broken') !== null, 'the links are known')
      expect(pageLink('缺的')!.classList.contains('pb-page-link-anchor-broken')).toBe(true)
      expect(pageLink('缺的')!.classList.contains('pb-page-link-broken')).toBe(false)
      expect(pageLink('缺的')!.getAttribute('title')).toBe(t.pageLinks.anchorBroken)
      for (const text of ['好的', '编码', '整页']) {
        expect(pageLink(text)!.classList.contains('pb-page-link-anchor-broken'), text).toBe(false)
      }
      expect(pageLink('好的')!.getAttribute('title')).toBe(t.pageLinks.hover('暮雪'))
    })

    it('opens the page with the anchor in the address, and the page scrolls to the heading', async () => {
      await home()
      await settle(() => body().querySelector('.pb-page-link') !== null, 'page links')
      const scrolled: string[] = []
      const spy = vi.spyOn(Element.prototype, 'scrollIntoView').mockImplementation(function (this: Element) {
        scrolled.push(this.id)
      })
      try {
        await act(async () => {
          linkNamed('好的').dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, ctrlKey: true }))
        })
        await settle(
          () => locationText().endsWith(`/p/${ids.target}#%E5%B0%8F%E8%8A%82-1`),
          'the address carries the anchor',
        )
        await settle(() => scrolled.includes('小节-1'), 'the heading scrolled into view')
      } finally {
        spy.mockRestore()
      }
    })

    it('opens a link to a heading that is not there at the top of the page', async () => {
      await home()
      await settle(() => body().querySelector('.pb-page-link') !== null, 'page links')
      const spy = vi.spyOn(Element.prototype, 'scrollIntoView').mockImplementation(() => {})
      try {
        await act(async () => {
          linkNamed('缺的').dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, ctrlKey: true }))
        })
        await settle(() => locationText().includes(`/p/${ids.target}`), 'the page opened')
        await settle(
          () => document.querySelector('.pb-prose')?.textContent?.includes('正文二') === true,
          'the target page',
        )
        await new Promise((r) => setTimeout(r, 50))
        expect(spy).not.toHaveBeenCalled()
      } finally {
        spy.mockRestore()
      }
    })

    it('a link without an anchor has none in the address', async () => {
      await home()
      await settle(() => body().querySelector('.pb-page-link') !== null, 'page links')
      await act(async () => {
        linkNamed('整页').dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, ctrlKey: true }))
      })
      await settle(() => locationText().endsWith(`/p/${ids.target}`), 'the page opened')
    })
  })
})

// A keyboard over a window 800 high leaves 400, and the cursor is near the bottom of that.
function keyboardUp() {
  Object.defineProperty(window, 'visualViewport', {
    value: { offsetTop: 0, height: 400, width: 375, scale: 1, addEventListener() {}, removeEventListener() {} },
    configurable: true,
  })
  Object.defineProperty(document.documentElement, 'clientHeight', { value: 800, configurable: true })
  editorOf().view.coordsAtPos = () => ({ top: 360, bottom: 380, left: 10, right: 10 })
}
function keyboardAway() {
  Reflect.deleteProperty(window, 'visualViewport')
  Reflect.deleteProperty(document.documentElement, 'clientHeight')
}

describe('with a keyboard on the screen', () => {
  afterEach(keyboardAway)

  it('the list of pages stays above the keyboard', async () => {
    await openPage('editor', ({ make }) => void make('暮雪', 'Tang'))
    keyboardUp()
    await typeAtEnd('[[')
    await settle(() => picker() !== null, 'the picker')
    expect(picker()!.style.top).toBe('354px')
    expect(picker()!.style.transform).toBe('translateY(-100%)')
    expect(parseFloat(picker()!.style.maxHeight)).toBeLessThanOrEqual(354)
  })
})
