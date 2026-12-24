// @vitest-environment jsdom
import { Editor } from '@tiptap/core'
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { StaticBody } from '@/components/reading/StaticBody'
import { createPageExtensions } from '@/components/editor/pageExtensions'
import { docToMarkdown, markdownToDoc } from '@/markdown'
import { t } from '@/i18n'
import { connection } from '@/api/exchange'
import { printReady } from './printReady'
import { pictureName } from './brokenPicture'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

// A picture that cannot be fetched is a box that says why, with a way to try again; nothing of it is the page's.

let answer: () => Promise<Response>
const status = (code: number, headers?: HeadersInit) => async () => new Response(null, { status: code, headers })
const asked = vi.fn()
const done: (() => unknown)[] = []
let online = true
beforeEach(() => {
  online = true
  answer = status(404)
  // Every test starts with a connection that is well.
  connection.heard(null, 1)
  asked.mockReset()
  vi.stubGlobal('fetch', (url: string, init: RequestInit) => {
    // The ping is left unanswered: each test says itself when the connection is well again.
    if (init.method !== 'HEAD') return new Promise(() => undefined)
    asked(url, init.method)
    return answer()
  })
  vi.spyOn(navigator, 'onLine', 'get').mockImplementation(() => online)
})
afterEach(async () => {
  vi.useRealTimers()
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
  ])('says which case it is after a %i, with the name of the file', async (code, words) => {
    answer = status(code)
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

  // The sources set again: each is one try.
  const counted = () => {
    const set = vi.spyOn(img(), 'setAttribute')
    return () => set.mock.calls.filter(([n]) => n === 'src').length
  }
  const nothing = () => Promise.reject(new TypeError('offline'))
  const later = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms))
  // The same as `fire`, while the timers are the test's.
  const fail = async () => {
    await act(async () => void img().dispatchEvent(new Event('error')))
    await later(0)
  }

  it('tries again when a short drop is over, though the connection was never given up', async () => {
    answer = nothing
    await draw(PAGE)
    const tries = counted()
    await fire('error')
    expect(connection.state()).toBe('doubt')
    await act(async () => connection.heard(null, 1))
    expect(tries()).toBe(1)
  })

  it('does not go round when only this file gets no answer', async () => {
    answer = nothing
    await draw(PAGE)
    const tries = counted()
    for (let i = 0; i < 8; i++) {
      await fire('error')
      await act(async () => connection.heard(null, 1))
    }
    expect(tries()).toBe(3)
    // The system's word that it is back is news, and so is a press.
    await fire('error')
    await act(async () => void window.dispatchEvent(new Event('online')))
    expect(tries()).toBe(4)
  })

  it.each([502, 503, 504])('tries again by itself after a %i, a few times, further apart', async (code) => {
    answer = status(code, { 'Retry-After': '2' })
    await draw(PAGE)
    vi.useFakeTimers()
    const tries = counted()
    await fail()
    expect(connection.state()).toBe('good')
    await later(4_000)
    expect(tries()).toBe(0)
    await later(1_000)
    expect(tries()).toBe(1)
    await fail()
    await later(15_000)
    expect(tries()).toBe(2)
    await fail()
    await later(45_000)
    expect(tries()).toBe(3)
    await fail()
    await later(600_000)
    expect(tries()).toBe(3)
  })

  it('waits as long as the server asks, up to a minute', async () => {
    answer = status(503, { 'Retry-After': '3600' })
    await draw(PAGE)
    vi.useFakeTimers()
    const tries = counted()
    await fail()
    await later(59_000)
    expect(tries()).toBe(0)
    await later(1_000)
    expect(tries()).toBe(1)
  })

  it('leaves no timer behind once the picture is there', async () => {
    answer = status(503)
    await draw(PAGE)
    vi.useFakeTimers()
    const tries = counted()
    await fail()
    await act(async () => void img().dispatchEvent(new Event('load')))
    await later(600_000)
    expect(tries()).toBe(0)
  })

  it('asks once more, quietly, for a picture that the server says is there', async () => {
    answer = status(200, { 'Content-Type': 'image/png' })
    await draw(PAGE)
    const tries = counted()
    await fire('error')
    expect(tries()).toBe(1)
    expect(box()!.textContent).not.toContain(t.files.broken.unshowable)
    // It fails again: the file is the reason.
    await fire('error')
    expect(tries()).toBe(1)
    expect(box()!.textContent).toContain(t.files.broken.unshowable)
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

describe('printing', () => {
  it('waits for the words of a picture that cannot be shown', async () => {
    let say: (r: Response) => void = () => undefined
    answer = () => new Promise((r) => (say = r))
    await reading(PAGE)
    // As in a browser: a picture that failed is over with.
    let over = false
    Object.defineProperty(img(), 'complete', { get: () => over })
    let ready = false
    // (A wait long enough that only the words can end it.)
    const waited = printReady(document.body, 60_000).then(() => (ready = true))
    over = true
    await fire('error')
    await act(() => new Promise((r) => setTimeout(r, 120)))
    expect(ready).toBe(false)
    await act(async () => say(new Response(null, { status: 404 })))
    await act(() => waited)
    expect(box()!.textContent).toContain(t.files.broken.missing)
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
