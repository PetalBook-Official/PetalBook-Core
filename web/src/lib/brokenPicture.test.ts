// @vitest-environment jsdom
import { Editor } from '@tiptap/core'
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { StaticBody } from '@/components/reading/StaticBody'
import { createPageExtensions } from '@/components/editor/pageExtensions'
import { docToMarkdown, markdownToDoc } from '@/markdown'
import { t } from '@/i18n'
import { pictureName } from './brokenPicture'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

// A picture that cannot be fetched is a box that says why, with a way to try again; nothing of it is the page's.

let answer: () => Promise<{ status: number; ok: boolean }>
const asked = vi.fn()
const done: (() => unknown)[] = []
let online = true
beforeEach(() => {
  online = true
  answer = async () => ({ status: 404, ok: false })
  asked.mockReset()
  vi.stubGlobal('fetch', (url: string, init: RequestInit) => {
    asked(url, init.method)
    return answer()
  })
  vi.spyOn(navigator, 'onLine', 'get').mockImplementation(() => online)
})
afterEach(async () => {
  for (const d of done.splice(0)) await act(async () => void d())
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  document.body.innerHTML = ''
})

const tick = () => act(() => new Promise((r) => setTimeout(r, 0)))
const img = () => document.querySelector<HTMLImageElement>('img:not(.ProseMirror-separator)')!
const box = () => document.querySelector<HTMLElement>('[data-slot="broken-picture"]')
const retry = () => box()!.querySelector('button')!
const fire = async (type: string) => {
  await act(async () => void img().dispatchEvent(new Event(type)))
  await tick()
}

async function reading(markdown: string) {
  const host = document.body.appendChild(document.createElement('div'))
  const root = createRoot(host)
  done.push(() => root.unmount())
  await act(async () => root.render(createElement(StaticBody, { markdown, space: 's', folder: 'f' })))
}

function editing(markdown: string) {
  const element = document.body.appendChild(document.createElement('div'))
  const editor = new Editor({
    element,
    extensions: createPageExtensions({
      space: 's',
      pageId: 'p',
      getFolder: () => 'f',
      getMaxUpload: () => undefined,
      upload: () => Promise.reject(new Error('no')),
      getOriginal: () => false,
      notify: () => undefined,
    }),
    content: markdownToDoc(markdown),
  })
  done.push(() => editor.destroy())
  return editor
}

const PAGE = '![花](/assets/01X/photo-3f9a1c2b.png)\n'

describe.each([
  ['the reading view', reading],
  ['the editor', editing],
])('in %s', (_, draw) => {
  it.each([
    [404, () => t.files.broken.missing],
    [403, () => t.files.broken.forbidden],
    [401, () => t.files.broken.forbidden],
    [503, () => t.files.broken.offline],
    [200, () => t.files.broken.unshowable],
  ])('says which case it is after a %i, with the name of the file', async (status, words) => {
    answer = async () => ({ status, ok: status === 200 })
    await draw(PAGE)
    expect(box()).toBeNull()
    await fire('error')
    expect(box()!.textContent).toContain(words())
    expect(box()!.textContent).toContain('photo.png')
    expect(retry().textContent).toBe(t.files.broken.retry)
    expect(asked).toHaveBeenCalledWith('/api/spaces/s/files/assets/01X/photo-3f9a1c2b.png', 'HEAD')
  })

  it('says it is not connected when nothing answers, and tries again once the connection is back', async () => {
    answer = () => Promise.reject(new TypeError('offline'))
    await draw(PAGE)
    await fire('error')
    expect(box()!.textContent).toContain(t.files.broken.offline)
    const set = vi.spyOn(img(), 'setAttribute')
    const tries = () => set.mock.calls.filter(([n]) => n === 'src').length
    window.dispatchEvent(new Event('online'))
    window.dispatchEvent(new Event('online'))
    expect(tries()).toBe(1)
    // It fails again: it waits for the next time, and does not go round.
    await fire('error')
    await tick()
    expect(tries()).toBe(1)
    window.dispatchEvent(new Event('online'))
    expect(tries()).toBe(2)
    await fire('load')
    expect(box()).toBeNull()
    window.dispatchEvent(new Event('online'))
    expect(tries()).toBe(2)
  })

  it('does not try by itself what the connection does not explain', async () => {
    await draw(PAGE)
    await fire('error')
    const set = vi.spyOn(img(), 'setAttribute')
    window.dispatchEvent(new Event('online'))
    expect(set).not.toHaveBeenCalled()
    await act(async () => retry().click())
    expect(set).toHaveBeenCalledWith('src', '/api/spaces/s/files/assets/01X/photo-3f9a1c2b.png')
    await fire('load')
    expect(box()).toBeNull()
  })

  it('does not ask another site', async () => {
    await draw('![x](https://pictures.example/a.png)\n')
    await fire('error')
    expect(box()!.textContent).toContain(t.files.broken.unshowable)
    expect(asked).not.toHaveBeenCalled()
  })

  it('is the size of the picture where that is known', async () => {
    await draw(PAGE)
    img().setAttribute('width', '320')
    img().setAttribute('height', '200')
    await fire('error')
    expect(box()!.style.width).toBe('320px')
    expect(box()!.style.aspectRatio).toBe('320 / 200')
  })
})

describe('the page', () => {
  it('has nothing of the box in it, and the picture is selected and removed as before', async () => {
    const editor = editing(`前\n\n${PAGE}\n后\n`)
    const before = docToMarkdown(editor.getJSON())
    await fire('error')
    expect(box()).not.toBeNull()
    expect(docToMarkdown(editor.getJSON())).toBe(before)
    expect(editor.getText()).not.toContain(t.files.broken.retry)
    let at = -1
    editor.state.doc.descendants((n, pos) => void (n.type.name === 'image' && (at = pos)))
    editor.commands.setNodeSelection(at)
    expect(box()!.closest('.ProseMirror-selectednode')).not.toBeNull()
    editor.commands.deleteSelection()
    expect(box()).toBeNull()
    expect(docToMarkdown(editor.getJSON())).not.toContain('photo')
  })
})

describe('the name of a file', () => {
  it('is the one it was given', () => {
    expect(pictureName('/api/spaces/s/files/assets/01X/photo-3f9a1c2b.png')).toBe('photo.png')
    expect(pictureName('/api/spaces/s/files/a/%E8%8A%B1.jpg?x=1')).toBe('花.jpg')
    expect(pictureName('https://pictures.example/b/sea.webp')).toBe('sea.webp')
    expect(pictureName('https://pictures.example/render?id=1')).toBe('')
    expect(pictureName('data:image/png;base64,AAAA')).toBe('')
  })
})
