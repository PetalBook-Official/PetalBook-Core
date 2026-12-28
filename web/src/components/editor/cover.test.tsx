// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, useRef } from 'react'
import { createRoot } from 'react-dom/client'
import { useParams } from 'react-router'
import type { Editor } from '@tiptap/core'
import { sharedSpace } from '@/api/fixtures/data/model'
import { EditorHost } from '@/components/editor/EditorHost'
import { FileOpsProvider } from '@/components/files/FileOps'
import { HeaderChanges } from '@/components/history/HeaderChanges'
import { QuickCaptureProvider } from '@/components/layout/QuickCapture'
import { SidebarProvider } from '@/components/ui/sidebar'
import { diffHeader } from '@/diff'
import PageEditor from '@/pages/PageEditor'
import { UPLOAD_ORIGINAL_KEY } from '@/lib/uploadPrefs'
import { click as menuClick } from '@/components/editor/pageTestKit'
import { byLabel, click, installDomShims, mount, settle, type FxMounted } from '@/testing/harness'
import { t } from '@/i18n'
import { onButton } from '@/i18n/menuWords'
import { expectCompactHit } from '@/testing/touch'

// The page's cover: the banner over the page, its dialog, and the menu's items. Setting it is a save of the header
// alone, like the icon: nothing typed is part of it, and nothing typed is lost or shown again because of it.

const prepared = vi.hoisted(() => ({ calls: [] as string[] }))
vi.mock('@/lib/imageCompress', async (original) => {
  const real = await original<typeof import('@/lib/imageCompress')>()
  return {
    ...real,
    // What the editor's uploads go through: here it only says it was asked, and renames the file as a recompressed one.
    prepareImage: async (file: Blob & { name: string }) => {
      prepared.calls.push(file.name)
      return { blob: file, name: real.withExtension(file.name, 'webp'), compressed: true }
    },
  }
})

const realMatchMedia = window.matchMedia
let phone = false
beforeAll(() => {
  installDomShims()
  if (!Range.prototype.getClientRects) {
    Range.prototype.getClientRects = () => [] as unknown as DOMRectList
    Range.prototype.getBoundingClientRect = () => new DOMRect()
  }
  document.elementFromPoint ??= () => null
})
beforeEach(() => {
  localStorage.clear()
  prepared.calls = []
  phone = false
  window.matchMedia = ((query: string) => ({
    matches: phone && query.includes('max-width: 767px'),
    media: query,
    addEventListener() {},
    removeEventListener() {},
    addListener() {},
    removeListener() {},
    dispatchEvent: () => false,
    onchange: null,
  })) as typeof window.matchMedia
})

let m: FxMounted | undefined
afterEach(async () => {
  await m?.unmount()
  m = undefined
  window.matchMedia = realMatchMedia
})

const shell = (el: React.ReactNode) => (
  <SidebarProvider>
    <QuickCaptureProvider>
      <FileOpsProvider>{el}</FileOpsProvider>
    </QuickCaptureProvider>
  </SidebarProvider>
)

let space = ''
let pageId = ''
type Owner = (method: string, path: string, body?: unknown) => { status: number; body: any }
let owner: Owner

// A peek as a listing has it, for the banner's height there.
function PeekHost() {
  const { space: s = '', id = '' } = useParams()
  const frameRef = useRef<HTMLDivElement>(null)
  return (
    <div ref={frameRef} tabIndex={-1}>
      <EditorHost
        space={s}
        id={id}
        frame={{ kind: 'peek', frameRef, onClose: () => {}, onExpand: () => {}, onOpenPage: () => {} }}
      />
    </div>
  )
}

async function openPage(
  opts: {
    body?: string
    meta?: Record<string, unknown>
    role?: 'editor' | 'viewer'
    peek?: boolean
    // A draft on the server, with these keys in its header besides the file's.
    draftMeta?: Record<string, unknown>
  } = {},
) {
  m = await mount(null, {
    signIn: true,
    fixtures: { mode: 'accounts' },
    entries: (fx) => {
      space = sharedSpace(fx.data, opts.role ?? 'editor').info.id
      owner = fx.on(space) as Owner
      const created = owner('POST', '/pages', {
        folder: 'Notes',
        meta: { title: '有封面的页', ...opts.meta },
        body: opts.body ?? '正文\n',
      }).body
      pageId = created.id
      if (opts.draftMeta)
        owner('PUT', `/pages/${pageId}/draft`, {
          baseRev: created.rev,
          prev: '',
          meta: { ...created.meta, ...opts.draftMeta },
          body: created.body,
        })
      return [opts.peek ? `/s/${space}/peek/${pageId}` : `/s/${space}/p/${pageId}`]
    },
    routes: [
      { path: '/s/:space/p/:id', element: shell(<PageEditor />) },
      { path: '/s/:space/peek/:id', element: shell(<PeekHost />) },
    ],
  })
  await settle(() => document.querySelector('.pb-prose') !== null, 'the editor')
}

const banner = () => document.querySelector<HTMLElement>('[data-slot="cover-banner"]')
const bannerImg = () => banner()?.querySelector('img') ?? null
const addCover = () => document.querySelector<HTMLButtonElement>('[data-slot="add-cover"]')
const dialog = () => document.querySelector<HTMLElement>('[data-slot="cover-dialog"]')
const buttonNamed = (root: ParentNode, text: string) =>
  [...root.querySelectorAll('button')].find((b) => b.textContent?.trim() === text) ?? null
const fileOf = () => owner('GET', `/pages/${pageId}`).body as { meta: Record<string, unknown>; body: string }
const saves = () => m!.requests.filter((r) => r.method === 'PUT' && r.url.split('?')[0].endsWith(`/pages/${pageId}`))
const editorOf = () => (document.querySelector('.pb-prose') as unknown as { editor: Editor }).editor

async function chooseFile(file: File) {
  const input = document.querySelector<HTMLInputElement>('[data-slot="cover-upload-input"]')!
  Object.defineProperty(input, 'files', { value: [file], configurable: true })
  await act(async () => void input.dispatchEvent(new Event('change', { bubbles: true })))
}
const png = (name = '海边.png', size?: number) => {
  const f = new File([new Uint8Array([137, 80, 78, 71])], name, { type: 'image/png' })
  if (size !== undefined) Object.defineProperty(f, 'size', { value: size })
  return f
}

describe('adding a cover', () => {
  it('by upload: the picture is prepared, uploaded, and saved as the cover; the banner shows it', async () => {
    await openPage()
    expect(banner()).toBeNull()
    await click(addCover())
    await settle(() => dialog() !== null, 'the dialog')
    await chooseFile(png())
    await settle(() => banner() !== null, 'the banner')
    expect(prepared.calls).toEqual(['海边.png'])
    const upload = m!.requests.find((r) => r.method === 'POST' && r.url.includes(`/pages/${pageId}/assets`))!
    expect(decodeURIComponent(upload.url)).toContain('name=海边.webp')
    // Written as the upload answered: from the root of the space, under the page, the name with its digits.
    const cover = fileOf().meta.cover as string
    expect(cover).toMatch(new RegExp(`^/assets/${pageId}/海边-[0-9a-f]{8}\\.webp$`))
    expect(bannerImg()!.getAttribute('src')).toBe(
      `/api/spaces/${space}/files/assets/${pageId}/${encodeURIComponent(cover.split('/').at(-1)!)}`,
    )
    expect(bannerImg()!.getAttribute('alt')).toBe('')
    await settle(() => dialog() === null, 'the dialog closed')
    // The header was saved alone: the body is the file's, as it was.
    expect(saves()).toHaveLength(1)
    expect(fileOf().body).toBe('正文\n')
  })

  it('by upload with "upload originals" on: the file goes as it is', async () => {
    localStorage.setItem(UPLOAD_ORIGINAL_KEY, '1')
    await openPage()
    await click(addCover())
    await settle(() => dialog() !== null, 'the dialog')
    await chooseFile(png('原图.png'))
    await settle(
      () => new RegExp(`^/assets/${pageId}/原图-[0-9a-f]{8}\\.png$`).test(String(fileOf().meta.cover)),
      'the cover',
    )
    expect(prepared.calls).toEqual([])
  })

  it('a file over the limit, or not a picture, is refused in the dialog before anything is sent', async () => {
    await openPage()
    await click(addCover())
    await settle(() => dialog() !== null, 'the dialog')
    // The limit is known once the server's meta has answered.
    await settle(() => m!.qc.getQueryData(['meta']) !== undefined, 'the limit')
    await chooseFile(png('大图.png', 11 << 20))
    await settle(() => dialog()?.querySelector('[role="alert"]') != null, 'the refusal')
    expect(dialog()!.querySelector('[role="alert"]')!.textContent).toContain('大图.png')
    await chooseFile(new File(['x'], '说明.txt', { type: 'text/plain' }))
    await settle(
      () => dialog()!.querySelector('[role="alert"]')!.textContent === t.cover.notImage('说明.txt'),
      'not a picture',
    )
    expect(m!.requests.some((r) => r.url.includes('/assets'))).toBe(false)
    expect(saves()).toHaveLength(0)
  })

  it('a failed upload is told in the dialog with the failure text, and nothing is saved', async () => {
    await openPage()
    m!.fx.fail('POST', `/api/spaces/${space}/pages/${pageId}/assets`, 413, { code: 'too_large' })
    await click(addCover())
    await settle(() => dialog() !== null, 'the dialog')
    await chooseFile(png())
    await settle(() => dialog()?.querySelector('[role="alert"]') != null, 'the failure')
    expect(dialog()!.querySelector('[role="alert"]')!.textContent).toContain('海边.png')
    expect(saves()).toHaveLength(0)
    expect(banner()).toBeNull()
  })

  it('by picking a picture already in the page; pictures from elsewhere are not offered', async () => {
    await openPage({ body: '![海](/assets/01A/sea.png)\n\n![远处](https://example.com/far.png)\n\n![湖](lake.jpg)\n' })
    await click(addCover())
    await settle(() => dialog() !== null, 'the dialog')
    const tiles = [...dialog()!.querySelectorAll<HTMLButtonElement>('button[aria-pressed]')]
    expect(tiles.map((b) => b.getAttribute('aria-label'))).toEqual([t.cover.use('海'), t.cover.use('湖')])
    expect(tiles[1].querySelector('img')!.getAttribute('loading')).toBe('lazy')
    await click(tiles[1])
    await settle(() => fileOf().meta.cover === '/Notes/lake.jpg', 'the cover')
    await settle(() => bannerImg()?.getAttribute('src') === `/api/spaces/${space}/files/Notes/lake.jpg`, 'the banner')
  })

  it('a page with no pictures says so', async () => {
    await openPage()
    await click(addCover())
    await settle(() => dialog() !== null, 'the dialog')
    expect(dialog()!.textContent).toContain(t.cover.noImages)
  })

  it('is a sheet on a phone', async () => {
    phone = true
    await openPage()
    await click(addCover())
    await settle(() => dialog() !== null, 'the dialog')
    expect(dialog()!.closest('[data-layer="dialog"][data-sheet]')).not.toBeNull()
  })
})

describe('changing and removing it', () => {
  const sea = '/assets/01A/sea.png'

  it("the page's icon stands on the title's line, before it, at the title's size; no icon leaves the title alone", async () => {
    await openPage({ meta: { icon: '🌸', cover: sea } })
    const icon = document.querySelector<HTMLElement>('[data-slot="page-icon"]')!
    const title = document.querySelector('textarea.pb-title')!
    // One row: the icon and the title share a parent, the icon first.
    expect(title.closest('.flex')!.contains(icon)).toBe(true)
    expect(icon.compareDocumentPosition(title) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(icon.querySelector<HTMLElement>('[data-icon="🌸"]')!.style.fontSize).toBe('1.75rem')
    // The quiet "add an icon" button is not shown beside a page that has one.
    expect(buttonNamed(document.body, onButton(t.icons.menu))?.dataset.slot ?? 'page-icon').toBe('page-icon')
  })

  it('the banner: decorative, full width, inside the keyboard scroller, Change and Remove 44 px to touch', async () => {
    await openPage({ meta: { cover: sea }, body: '![湖](lake.jpg)\n' })
    const b = banner()!
    expect(bannerImg()!.getAttribute('alt')).toBe('')
    expect(bannerImg()!.getAttribute('src')).toBe(`/api/spaces/${space}/files/assets/01A/sea.png`)
    expect(b.className).toContain('w-full')
    expect(b.className).toContain('h-40')
    expect(b.className).toContain('@2xl/main:h-52')
    expect(b.className).toContain('@5xl/main:h-60')
    expect(b.closest('[data-keyboard-scroller]')).not.toBeNull()
    // Before the title, not in the standard column of the text.
    expect(b.closest('.max-w-\\[39rem\\]')).toBeNull()
    expect(
      b.compareDocumentPosition(document.querySelector('textarea.pb-title')!) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy()
    const change = buttonNamed(b, onButton(t.cover.change))!
    expectCompactHit(change)
    expect(change.parentElement!.className).toContain('pointer-coarse:opacity-100')
    // Shown on hover by the same rule as the header's quiet buttons, which a screen without hover media still follows.
    expect(change.parentElement!.className).toContain('[.group\\/cover:hover_&]:opacity-100')
    // A page that has a cover offers no "Add cover".
    expect(addCover()).toBeNull()
    await click(change)
    await settle(() => dialog() !== null, 'the dialog')
    expect(dialog()!.textContent).toContain(t.cover.fromPage)
  })

  it('Remove takes it off the header alone, and the banner goes', async () => {
    await openPage({ meta: { cover: sea } })
    await click(buttonNamed(banner()!, t.cover.remove))
    await settle(() => banner() === null, 'the banner gone')
    expect('cover' in fileOf().meta).toBe(false)
    expect(fileOf().meta.title).toBe('有封面的页')
    expect(addCover()).not.toBeNull()
  })

  it('the dialog removes it too', async () => {
    await openPage({ meta: { cover: sea } })
    await click(buttonNamed(banner()!, onButton(t.cover.change)))
    await settle(() => dialog() !== null, 'the dialog')
    await click(buttonNamed(document, t.cover.removeCover))
    await settle(() => banner() === null, 'the banner gone')
    expect('cover' in fileOf().meta).toBe(false)
  })

  it('a picture that cannot be shown leaves the strip at its height, says so, and can still be changed', async () => {
    await openPage({ meta: { cover: sea } })
    const classes = banner()!.className
    await act(async () => void bannerImg()!.dispatchEvent(new Event('error')))
    await settle(() => bannerImg()!.hidden === true, 'why it cannot be shown')
    expect(banner()!.className).toBe(classes)
    expect(banner()!.textContent).toContain(t.cover.unavailable)
    expect(buttonNamed(banner()!, onButton(t.cover.change))).not.toBeNull()
  })

  it('a cover from elsewhere, written by hand, shows on the banner as written', async () => {
    await openPage({ meta: { cover: 'https://example.com/sky.jpg' } })
    expect(bannerImg()!.getAttribute('src')).toBe('https://example.com/sky.jpg')
  })

  it('a reader sees the banner and no control', async () => {
    await openPage({ meta: { cover: sea }, role: 'viewer' })
    expect(bannerImg()).not.toBeNull()
    expect(banner()!.querySelectorAll('button')).toHaveLength(0)
    expect(addCover()).toBeNull()
  })

  it('in a peek the banner is lower, against the panel', async () => {
    await openPage({ meta: { cover: sea }, peek: true })
    const b = banner()!
    expect(b.className).toContain('h-40')
    expect(b.className).toContain('@xl/main:h-48')
    expect(b.className).not.toContain('@2xl/main:h-52')
    expect(b.closest('[data-keyboard-scroller]')).not.toBeNull()
  })
})

describe('the page menu', () => {
  const menuLabels = () =>
    [...document.querySelectorAll('[data-slot="action-menu"] [role="option"]')].map((o) => o.textContent?.trim())
  const openMenu = async () => {
    await menuClick(byLabel(t.editor.more)!)
    await settle(() => document.querySelector('[data-slot="action-menu"]') !== null, 'the menu')
  }

  it('offers "Add cover" on a page without one, and opens the dialog', async () => {
    await openPage()
    await openMenu()
    expect(menuLabels()).toContain(t.cover.add)
    expect(menuLabels()).not.toContain(t.cover.removeCover)
    const item = [...document.querySelectorAll<HTMLElement>('[role="option"]')].find(
      (o) => o.textContent?.trim() === t.cover.add,
    )!
    await click(item)
    await settle(() => dialog() !== null, 'the dialog')
  })

  it('offers Change and Remove on a page with one; Remove saves at once', async () => {
    await openPage({ meta: { cover: '/assets/01A/sea.png' } })
    await openMenu()
    expect(menuLabels()).toContain(t.cover.change)
    const remove = [...document.querySelectorAll<HTMLElement>('[role="option"]')].find(
      (o) => o.textContent?.trim() === t.cover.removeCover,
    )!
    await click(remove)
    await settle(() => banner() === null, 'the banner gone')
    expect('cover' in fileOf().meta).toBe(false)
  })

  it('is found by its words in either language', async () => {
    await openPage()
    await openMenu()
    const field = document.querySelector<HTMLInputElement>('[data-slot="action-menu"] input')!
    for (const q of ['banner', '头图']) {
      await act(async () => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(field, q)
        field.dispatchEvent(new Event('input', { bubbles: true }))
      })
      expect(menuLabels()).toEqual([t.cover.add])
    }
  })

  it('has no cover items for a reader', async () => {
    await openPage({ meta: { cover: '/assets/01A/sea.png' }, role: 'viewer' })
    await openMenu()
    expect(menuLabels()).not.toContain(t.cover.change)
    expect(menuLabels()).not.toContain(t.cover.removeCover)
    expect(menuLabels()).not.toContain(t.cover.add)
  })
})

describe('typing while the cover is set', () => {
  it('keeps the text and the caret, asks nothing, and the next save writes both', async () => {
    await openPage({ body: '![湖](lake.jpg)\n\n开头\n' })
    const editor = editorOf()
    await act(async () => {
      editor.commands.focus('end')
      editor.commands.insertContent('，正在写的')
    })
    const caret = editor.state.selection.from
    await click(addCover())
    await settle(() => dialog() !== null, 'the dialog')
    await click(dialog()!.querySelector<HTMLButtonElement>('button[aria-pressed]'))
    await settle(() => banner() !== null && fileOf().meta.cover === '/Notes/lake.jpg', 'the cover')
    // The cover was saved on its own: the file's body is not what is being typed.
    expect(fileOf().body).not.toContain('正在写的')
    expect(editorOf()).toBe(editor)
    expect(editor.getText()).toContain('开头，正在写的')
    expect(editor.state.selection.from).toBe(caret)
    await act(async () => {
      editor.commands.insertContent('，又写了')
    })
    await act(async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 's', metaKey: true, bubbles: true, cancelable: true }))
    })
    await settle(() => fileOf().body.includes('正在写的，又写了'), 'the text in the file')
    expect(fileOf().meta.cover).toBe('/Notes/lake.jpg')
    expect(document.body.textContent).not.toContain(t.conflict.title)
  })

  it('with a draft already stored on the server: no conflict, and the draft moves onto the new file', async () => {
    await openPage({ body: '![湖](lake.jpg)\n\n开头\n' })
    const editor = editorOf()
    await act(async () => {
      editor.commands.focus('end')
      editor.commands.insertContent('，已经存成草稿的')
    })
    const drafts = () => m!.requests.filter((r) => r.method === 'PUT' && r.url.split('?')[0].endsWith('/draft'))
    await settle(() => drafts().length === 1, 'the draft stored', 200)
    await settle(() => m!.fx.data.spaces.some((s) => s.drafts[pageId] !== undefined), 'the draft on the server')
    await click(addCover())
    await settle(() => dialog() !== null, 'the dialog')
    await click(dialog()!.querySelector<HTMLButtonElement>('button[aria-pressed]'))
    await settle(() => banner() !== null && fileOf().meta.cover === '/Notes/lake.jpg', 'the cover')
    // The draft on the old file is stored again on the new one, with the cover.
    await settle(() => drafts().length === 2, 'the draft stored again', 200)
    expect(document.body.textContent).not.toContain(t.conflict.title)
    expect(editor.getText()).toContain('开头，已经存成草稿的')
    await act(async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 's', metaKey: true, bubbles: true, cancelable: true }))
    })
    await settle(() => fileOf().body.includes('已经存成草稿的'), 'the text in the file')
    expect(fileOf().meta.cover).toBe('/Notes/lake.jpg')
    expect(document.body.textContent).not.toContain(t.conflict.title)
  })

  it('on a page opened on a draft with a header key of its own: the cover is still in what is saved', async () => {
    // The header being edited holds keys of its own (the draft's), so the cover is copied into them: only the
    // announced keys are, whatever they are.
    await openPage({ body: '![湖](lake.jpg)\n\n开头\n', draftMeta: { mood: '晴' } })
    const editor = editorOf()
    await click(addCover())
    await settle(() => dialog() !== null, 'the dialog')
    await click(dialog()!.querySelector<HTMLButtonElement>('button[aria-pressed]'))
    await settle(() => banner() !== null && fileOf().meta.cover === '/Notes/lake.jpg', 'the cover')
    await act(async () => {
      editor.commands.focus('end')
      editor.commands.insertContent('，草稿上写的')
    })
    await act(async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 's', metaKey: true, bubbles: true, cancelable: true }))
    })
    await settle(() => fileOf().body.includes('草稿上写的'), 'the text in the file')
    expect(fileOf().meta).toMatchObject({ cover: '/Notes/lake.jpg', mood: '晴' })
    expect(document.body.textContent).not.toContain(t.conflict.title)
  })

  it('in a peek the same', async () => {
    await openPage({ body: '![湖](lake.jpg)\n\n开头\n', peek: true })
    const editor = editorOf()
    await act(async () => {
      editor.commands.focus('end')
      editor.commands.insertContent('，侧栏里写的')
    })
    await click(addCover())
    await settle(() => dialog() !== null, 'the dialog')
    await click(dialog()!.querySelector<HTMLButtonElement>('button[aria-pressed]'))
    await settle(() => banner() !== null && fileOf().meta.cover === '/Notes/lake.jpg', 'the cover')
    expect(editor.getText()).toContain('开头，侧栏里写的')
    await act(async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 's', metaKey: true, bubbles: true, cancelable: true }))
    })
    await settle(() => fileOf().body.includes('侧栏里写的'), 'the text in the file')
    expect(fileOf().meta.cover).toBe('/Notes/lake.jpg')
    expect(document.body.textContent).not.toContain(t.conflict.title)
  })
})

describe('history', () => {
  it('names the key "Cover" in the changes of the header', async () => {
    const host = document.createElement('div')
    document.body.appendChild(host)
    const root = createRoot(host)
    await act(async () =>
      root.render(<HeaderChanges changes={diffHeader({ title: '甲' }, { title: '甲', cover: '/assets/a.png' })} />),
    )
    expect(host.querySelector('dt')!.textContent).toBe(t.history.coverKey)
    await act(async () => root.unmount())
    host.remove()
  })
})
