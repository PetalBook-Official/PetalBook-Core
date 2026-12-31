// @vitest-environment jsdom
import { act, type ReactNode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { toast } from 'sonner'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { connection } from '@/api/exchange'
import { CoverBanner } from '@/components/editor/CoverBanner'
import { createPageExtensions } from '@/components/editor/pageExtensions'
import { StaticBody } from '@/components/reading/StaticBody'
import { tk } from '@/i18n/kept'
import { docToMarkdown, markdownToDoc } from '@/markdown'
import '@/components/editor/pageTestKit'
import { trackEditor } from '@/testing/editors'
import { installDomShims } from '@/testing/harness'
import { Editor } from '@tiptap/core'
import * as opened from './openedFiles'

// A page's pictures, its cover and its attachments while the server cannot be reached: those that were opened here before
// are shown, and with a connection always the server's (docs/design/apps.md §9.5).

installDomShims()

const AT = '/api/spaces/s/files/assets/P/photo.png'
const BODY = '![花](/assets/P/photo.png)\n'
let state: 'good' | 'doubt' | 'away'
let tell: (() => void)[] = []
let here: Set<string>
let revoked: string[]
let noted: string[]
// The pictures that are loaded beside the one that is shown.
let beside: HTMLImageElement[]
let root: Root | undefined
let host: HTMLElement

beforeEach(() => {
  state = 'good'
  tell = []
  here = new Set([AT])
  revoked = []
  noted = []
  beside = []
  vi.stubGlobal('Image', function () {
    const img = document.createElement('img')
    beside.push(img)
    return img
  })
  let made = 0
  URL.createObjectURL = () => `blob:${++made}`
  URL.revokeObjectURL = (url) => void revoked.push(url)
  vi.spyOn(connection, 'state').mockImplementation(() => state)
  vi.spyOn(connection, 'subscribe').mockImplementation((fn) => {
    tell.push(fn as () => void)
    return () => void (tell = tell.filter((f) => f !== fn))
  })
  vi.spyOn(connection, 'failedOne').mockImplementation(() => undefined)
  vi.spyOn(opened, 'mayBeHere').mockReturnValue(true)
  vi.spyOn(opened, 'noteOpened').mockImplementation((url) => void noted.push(url))
  vi.spyOn(opened, 'fileHere').mockImplementation(async (url) =>
    here.has(url) ? new File(['x'], 'photo.png', { type: 'image/png' }) : null,
  )
  vi.stubGlobal('fetch', () => Promise.reject(new TypeError('offline')))
})
afterEach(async () => {
  await act(async () => root?.unmount())
  root = undefined
  document.body.replaceChildren()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

const tick = () => act(() => new Promise((r) => setTimeout(r, 5)))
async function show(node: ReactNode) {
  host = document.body.appendChild(document.createElement('div'))
  root = createRoot(host)
  await act(async () => root!.render(node))
  await tick()
}
const img = () => document.querySelector<HTMLImageElement>('img:not(.ProseMirror-separator)')
const box = () => document.querySelector('[data-slot="broken-picture"], [data-slot="cover-unavailable"]')
const answers = (status: number) => vi.stubGlobal('fetch', async () => new Response(null, { status }))
const src = () => img()?.getAttribute('src')
const fire = async (type: string) => {
  await act(async () => void img()!.dispatchEvent(new Event(type)))
  await tick()
}
const besideFires = async (type: string) => {
  await act(async () => void beside.at(-1)!.dispatchEvent(new Event(type)))
  await tick()
}
const become = async (now: typeof state) => {
  state = now
  await act(async () => [...tell].forEach((f) => f()))
  await tick()
}

let editor: Editor | undefined
const places: [string, () => Promise<void>][] = [
  ['the text that is read', () => show(<StaticBody markdown={BODY} space="s" folder="" />)],
  [
    'the editor',
    async () => {
      editor = trackEditor(
        new Editor({
          element: document.body.appendChild(document.createElement('div')),
          extensions: createPageExtensions({
            space: 's',
            pageId: 'P',
            getFolder: () => '',
            getMaxUpload: () => undefined,
            upload: () => Promise.reject(new Error('none')),
            getOriginal: () => false,
            notify: () => undefined,
          }),
          content: markdownToDoc(BODY),
        }),
      )
      await tick()
    },
  ],
  [
    'the cover',
    () => show(<CoverBanner src={AT} peek={false} write={false} onChange={() => {}} onRemove={() => {}} />),
  ],
]

describe.each(places)('a picture in %s', (where, draw) => {
  it('is the server’s with a connection, and noted once it is shown', async () => {
    await draw()
    expect(src()).toBe(AT)
    expect(noted).toEqual([])
    await fire('load')
    expect(noted).toEqual([AT])
    expect(opened.fileHere).not.toHaveBeenCalled()
  })

  it('is the one that was shown before without a connection, and the server’s once it is back', async () => {
    state = 'away'
    await draw()
    expect(src()).toBe('blob:1')
    await fire('load')
    expect(noted).toEqual([])
    expect(box()).toBeNull()
    if (where === 'the editor') expect(docToMarkdown(editor!.getJSON())).toBe(BODY)
    await become('good')
    // Not before it is there.
    expect(src()).toBe('blob:1')
    expect(beside.map((b) => b.getAttribute('src'))).toEqual([AT])
    await besideFires('load')
    expect(src()).toBe(AT)
    await fire('load')
    expect(revoked).toEqual(['blob:1'])
    expect(noted).toEqual([AT])
  })

  it('comes from the device where the server was lost before it came', async () => {
    await draw()
    await become('away')
    expect(src()).toBe('blob:1')
  })

  it('that failed before anybody knew that there is no connection comes from the device as well', async () => {
    await draw()
    await fire('error')
    expect(src()).toBe('blob:1')
    await fire('load')
    expect(box()).toBeNull()
  })

  it.each([403, 404, 410])('that the server refuses with %i is not shown, and goes', async (status) => {
    const gone = vi.spyOn(opened, 'noteGone').mockImplementation(() => {})
    answers(status)
    await draw()
    await fire('error')
    expect(src()).toBe(AT)
    expect(box()).not.toBeNull()
    expect(gone).toHaveBeenCalledWith(AT)
    expect(opened.fileHere).not.toHaveBeenCalled()
  })

  it('is the server’s where the connection comes back while the kept one is read', async () => {
    let go = () => {}
    const isRead = new Promise<void>((r) => (go = r))
    vi.mocked(opened.fileHere).mockImplementation(async () => {
      await isRead
      return new File(['x'], 'photo.png', { type: 'image/png' })
    })
    state = 'away'
    await draw()
    await become('good')
    go()
    await tick()
    expect(src()).toBe(AT)
    expect(document.querySelector('img[src^="blob:"]')).toBeNull()
  })

  it.each([true, false])('is asked for again where the server is back before that is said (kept: %s)', async (has) => {
    let go = () => {}
    const isRead = new Promise<void>((r) => (go = r))
    vi.mocked(opened.fileHere).mockImplementation(async () => {
      await isRead
      return has ? new File(['x'], 'photo.png', { type: 'image/png' }) : null
    })
    await draw()
    await fire('error')
    await become('doubt')
    await become('good')
    const set = vi.spyOn(img()!, 'setAttribute')
    go()
    await tick()
    expect(set.mock.calls.filter(([name]) => name === 'src')).toEqual([['src', AT]])
    await fire('load')
    expect(box()).toBeNull()
  })

  it('that alone fails is tried three times without a flicker, and then says so', async () => {
    await draw()
    await fire('error')
    await fire('load')
    const set = vi.spyOn(img()!, 'setAttribute')
    for (let i = 1; i <= 3; i++) {
      expect(src()).toBe('blob:1')
      expect(set).not.toHaveBeenCalled()
      await become('doubt')
      await become('good')
      expect(beside.length).toBe(i)
      state = 'doubt'
      await besideFires('error')
    }
    expect(revoked).toEqual(['blob:1'])
    expect(src()).toBe(AT)
    await fire('error')
    expect(box()).not.toBeNull()
    await become('good')
    expect(src()).toBe(AT)
    expect(beside.length).toBe(3)
    // Without a connection it is there again, and a real return is news.
    await become('away')
    expect(src()).toBe('blob:2')
    await fire('load')
    expect(box()).toBeNull()
    await become('good')
    await besideFires('load')
    expect(src()).toBe(AT)
  })

  it('that is refused once the server is back is not shown any longer', async () => {
    const gone = vi.spyOn(opened, 'noteGone').mockImplementation(() => {})
    state = 'away'
    await draw()
    await fire('load')
    answers(404)
    await become('good')
    await besideFires('error')
    expect(src()).toBe(AT)
    await fire('error')
    expect(box()).not.toBeNull()
    expect(gone).toHaveBeenCalledWith(AT)
  })

  it('that was never opened, or is not fit to be shown, says that it cannot be', async () => {
    here.clear()
    state = 'away'
    await draw()
    expect(src()).toBe(AT)
    await fire('error')
    expect(box()).not.toBeNull()
    expect(revoked).toEqual([])
  })

  it('is tried once where the one kept is not fit to be shown', async () => {
    state = 'away'
    await draw()
    await fire('error')
    if (img()) await fire('error')
    expect(box()).not.toBeNull()
    expect(revoked).toEqual(['blob:1'])
  })
})

describe('a picture that stands in', () => {
  const ORIGINAL = new URL(AT, location.href).href
  it('is copied out of a text with the address of the server', async () => {
    state = 'away'
    await show(<StaticBody markdown={'前\n\n![花](/assets/P/photo.png)\n\n后'} space="s" folder="" />)
    expect(src()).toBe('blob:1')
    getSelection()!.selectAllChildren(host)
    const copied = new Map<string, string>()
    const copy = () => {
      copied.clear()
      const e = new Event('copy', { bubbles: true, cancelable: true })
      Object.assign(e, { clipboardData: { setData: (type: string, data: string) => copied.set(type, data) } })
      host.dispatchEvent(e)
      return e.defaultPrevented
    }
    expect(copy()).toBe(true)
    expect(copied.get('text/html')).toContain(`src="${ORIGINAL}"`)
    expect(copied.get('text/html')).not.toContain('blob:')
    expect(copied.has('text/plain')).toBe(true)
    // With the server’s in its place the web view does it.
    await become('good')
    await besideFires('load')
    await fire('load')
    expect(copy()).toBe(false)
  })
  it('never comes into a page by its own address', async () => {
    await places[1]![1]()
    const add = (at: string) => {
      editor!.commands.setContent(markdownToDoc('a\n'))
      editor!.commands.insertContent(`<p>t</p><img src="${at}" alt="x">`)
      return docToMarkdown(editor!.getJSON())
    }
    expect(add('/assets/P/b.png')).toContain('![x](/assets/P/b.png)')
    expect(add('blob:other')).not.toMatch(/blob:|!\[/)
    state = 'away'
    await show(<StaticBody markdown={BODY} space="s" folder="" />)
    const standing = host.querySelector('img')!.getAttribute('src')!
    expect(standing).toMatch(/^blob:/)
    expect(add(standing)).toContain(`![x](${ORIGINAL})`)
  })
})

describe('a link to a file', () => {
  const press = async () => {
    const error = vi.spyOn(toast, 'error')
    const saved: string[] = []
    const follow = (e: Event) => {
      const a = (e.target as Element).closest('a')!
      if (a.href.startsWith('blob:')) saved.push(a.download)
      e.preventDefault()
    }
    window.addEventListener('click', follow)
    await show(<StaticBody markdown="[计划](/assets/P/photo.png)" space="s" folder="" />)
    await act(
      async () =>
        void host.querySelector('a')!.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true })),
    )
    await tick()
    window.removeEventListener('click', follow)
    return { saved, said: error.mock.calls.map(([words]) => words) }
  }
  it('is followed with a connection, and noted', async () => {
    expect(await press()).toEqual({ saved: [], said: [] })
    expect(noted).toEqual([AT])
  })
  it('hands over the file that was opened before without one', async () => {
    state = 'away'
    expect(await press()).toEqual({ saved: ['photo.png'], said: [] })
    expect(noted).toEqual([])
  })
  it('says that it is being opened where that takes long', async () => {
    state = 'away'
    let none = () => {}
    vi.mocked(opened.fileHere).mockImplementation(() => new Promise((r) => (none = () => r(null))))
    const loading = vi.spyOn(toast, 'loading')
    await press()
    await vi.waitFor(() => expect(loading).toHaveBeenCalledWith(tk.file.opening, expect.anything()))
    none()
  })
  it('says that it is not here where it was never opened', async () => {
    state = 'away'
    here.clear()
    expect(await press()).toEqual({ saved: [], said: [tk.file.notHere] })
  })
})
