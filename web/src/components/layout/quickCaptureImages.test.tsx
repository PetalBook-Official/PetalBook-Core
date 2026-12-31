// @vitest-environment jsdom
import { ours } from '@/testing/ours'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { act } from 'react'
import { QuickCaptureProvider, useQuickCapture } from '@/components/layout/QuickCapture'
import { t } from '@/i18n'
import { click, installDomShims, mount, press, settle, type FxMounted } from '@/testing/harness'
import { answer, question } from '@/testing/question'

const heic = vi.hoisted(() => ({ made: null as Promise<{ blob: Blob; name: string } | null> | null }))
vi.mock('@/lib/imageCompress', async (original) => {
  const real = await original<typeof import('@/lib/imageCompress')>()
  return { ...real, heicToJpeg: (...a: Parameters<typeof real.heicToJpeg>) => heic.made ?? real.heicToJpeg(...a) }
})

// The quick note takes pictures: pasted, dropped or chosen, shown as thumbnails, uploaded to the page once it is made.

beforeAll(() => {
  installDomShims()
  URL.createObjectURL ??= () => 'blob:thumb'
  URL.revokeObjectURL ??= () => {}
})
beforeEach(() => localStorage.clear())

let m: FxMounted | undefined
afterEach(async () => {
  await m?.unmount()
  m = undefined
})

function Opener() {
  const { open } = useQuickCapture()
  return (
    <button type="button" onClick={open}>
      open
    </button>
  )
}

async function openBox() {
  m = await mount(
    <QuickCaptureProvider>
      <Opener />
    </QuickCaptureProvider>,
    { signIn: true, fixtures: { mode: 'accounts' }, entries: ['/'] },
  )
  const button = await waitFor(() => [...document.querySelectorAll('button')].find((b) => b.textContent === 'open'))
  await click(button)
  await settle(() => document.querySelector('textarea') !== null, 'the box')
}
const waitFor = async <T,>(get: () => T | undefined): Promise<T> => {
  await settle(() => get() !== undefined, 'the element')
  return get()!
}

const png = (name: string, size = 10) => new File([new Uint8Array(size)], name, { type: 'image/png' })

function pasteFiles(files: File[]) {
  const e = new Event('paste', { bubbles: true, cancelable: true }) as Event & { clipboardData?: unknown }
  e.clipboardData = { files, getData: () => '' }
  return act(async () => void document.querySelector('textarea')!.dispatchEvent(e))
}
const thumbs = () => [...document.querySelectorAll<HTMLImageElement>('ul[aria-label] img')]
const saveButton = () => document.querySelector<HTMLButtonElement>('[role="dialog"] button[type="submit"]')!
const text = () => document.querySelector<HTMLTextAreaElement>('textarea')!

async function typeText(value: string) {
  const proto = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!
  await act(async () => {
    proto.set!.call(text(), value)
    text().dispatchEvent(new Event('input', { bubbles: true }))
  })
}

const created = () => m!.requests.filter((r) => r.method === 'POST' && /\/pages$/.test(r.url))
const uploads = () => m!.requests.filter((r) => r.method === 'POST' && /\/assets\?/.test(r.url))
const saves = () => m!.requests.filter((r) => r.method === 'PUT' && /\/pages\/[^/]+$/.test(r.url))

describe('images in the quick note', () => {
  it('asks before closing over picked pictures, and not over text alone, which is kept', async () => {
    await openBox()
    await pasteFiles([png('shot.png')])
    await press(text(), 'Escape')
    await answer(t.capture.discardImages, 'keep')
    expect(thumbs()).toHaveLength(1)
    await click(document.querySelector(`[aria-label="${t.capture.removeImage('shot.png')}"]`))
    await typeText('Only words')
    await press(text(), 'Escape')
    await settle(() => document.querySelector('textarea') === null, 'closed')
    expect(question()).toBeNull()
  })

  it('waits for a HEIC picture that is still being made a JPEG, and asks before closing over it', async () => {
    let done!: (made: { blob: Blob; name: string }) => void
    heic.made = new Promise((r) => (done = r))
    try {
      await openBox()
      await typeText('hello')
      await pasteFiles([new File([new Uint8Array(10)], 'IMG_1.HEIC', { type: 'image/heic' })])
      expect(saveButton().disabled).toBe(true)
      await press(text(), 'Enter', { ctrlKey: true })
      expect(created()).toHaveLength(0)
      await press(text(), 'Escape')
      await answer(t.capture.discardImages, 'keep')
      await act(async () => done({ blob: new Blob(['jpeg'], { type: 'image/jpeg' }), name: 'IMG_1.jpg' }))
      expect(thumbs().map((i) => i.alt)).toEqual(['IMG_1.jpg'])
      await press(text(), 'Enter', { ctrlKey: true })
      await settle(() => document.querySelector('[role="dialog"]') === null, 'the box closing')
      expect(uploads()).toHaveLength(1)
    } finally {
      heic.made = null
    }
  })

  it('shows a pasted picture as a thumbnail with its name, and removes it', async () => {
    await openBox()
    await pasteFiles([png('shot.png')])
    expect(thumbs()).toHaveLength(1)
    expect(thumbs()[0].alt).toBe('shot.png')
    const remove = document.querySelector<HTMLElement>(`[aria-label="${t.capture.removeImage('shot.png')}"]`)!
    await click(remove)
    expect(thumbs()).toHaveLength(0)
  })

  it('takes pictures and files from a drop and from the file picker', async () => {
    await openBox()
    const drop = new Event('drop', { bubbles: true, cancelable: true }) as Event & { dataTransfer?: unknown }
    drop.dataTransfer = { types: ['Files'], files: [png('a.png')] }
    await act(async () => void document.querySelector('[role="dialog"]')!.dispatchEvent(drop))
    expect(thumbs().map((i) => i.alt)).toEqual(['a.png'])
    const input = document.querySelector<HTMLInputElement>('[data-testid="capture-file"]')!
    expect(input.multiple).toBe(true)
    const doc = new File(['x'], 'notes.txt', { type: 'text/plain' })
    Object.defineProperty(input, 'files', { value: [png('b.png'), doc], configurable: true })
    await act(async () => void input.dispatchEvent(new Event('change', { bubbles: true })))
    expect(thumbs().map((i) => i.alt)).toEqual(['a.png', 'b.png'])
    expect(document.querySelector(`[aria-label="${t.capture.removeImage('notes.txt')}"]`)).not.toBeNull()
  })

  it('attaches a file that is no picture as a link to it', async () => {
    await openBox()
    await pasteFiles([new File(['x'], 'a [1].txt', { type: 'text/plain' })])
    await click(saveButton())
    await settle(() => document.querySelector('[role="dialog"]') === null, 'the box closing')
    const body = JSON.parse(saves()[0].body!).body as string
    expect(body).toMatch(/^\[a \\\[1\\\]\.txt\]\(<\/assets\/[^>]+>\)\n$/)
  })

  it('saves the text with the pictures written as Markdown pointing at the uploaded assets', async () => {
    await openBox()
    await typeText('hello')
    await pasteFiles([png('one.png'), png('two.png')])
    await press(text(), 'Enter', { ctrlKey: true })
    await settle(() => document.querySelector('[role="dialog"]') === null, 'the box closing')
    expect(created()).toHaveLength(1)
    expect(JSON.parse(created()[0].body!).body).toBe('hello\n')
    expect(uploads()).toHaveLength(2)
    expect(saves()).toHaveLength(1)
    const body = JSON.parse(saves()[0].body!).body as string
    const id = /pages\/([^/]+)\/assets/.exec(uploads()[0].url)![1]
    expect(body).toMatch(
      new RegExp(
        `^hello\n\n!\\[one\\]\\(</assets/${id}/one[^/]*\\.png>\\)\n\n!\\[two\\]\\(</assets/${id}/two[^/]*\\.png>\\)\n$`,
      ),
    )
  })

  it('saves a note of pictures alone', async () => {
    await openBox()
    expect(saveButton().disabled).toBe(true)
    await pasteFiles([png('only.png')])
    expect(saveButton().disabled).toBe(false)
    await click(saveButton())
    await settle(() => document.querySelector('[role="dialog"]') === null, 'the box closing')
    expect(JSON.parse(created()[0].body!).body).toBe('')
    const body = JSON.parse(saves()[0].body!).body as string
    expect(body).toMatch(/^!\[only\]\(<\/assets\/[^/]+\/only[^/]*\.png>\)\n$/)
  })

  it('keeps the note with the pictures that went up, and says which one failed', async () => {
    await openBox()
    const real = globalThis.fetch
    globalThis.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.pathname : input.url
      if (url.includes('/assets?') && url.includes('bad.png'))
        return ours(JSON.stringify({ code: 'internal', message: 'disk full' }), {
          status: 500,
          headers: { 'content-type': 'application/json' },
        })
      return real(input, init)
    }) as typeof fetch
    await typeText('kept')
    await pasteFiles([png('good.png'), png('bad.png')])
    await click(saveButton())
    await settle(() => document.body.textContent!.includes(t.capture.partialTitle), 'the report')
    expect(document.body.textContent).toContain('bad.png')
    expect(document.body.textContent).not.toContain('“good.png”')
    expect(created()).toHaveLength(1)
    const body = JSON.parse(saves()[0].body!).body as string
    expect(body).toContain('![good]')
    expect(body).not.toContain('bad')
    expect(body.startsWith('kept\n')).toBe(true)
    // The kept text is gone: the note is saved.
    expect(Object.keys(localStorage).filter((k) => k.startsWith('pb.capture.'))).toEqual([])
    globalThis.fetch = real
  })

  it('does not offer to save while the pictures are on their way', async () => {
    await openBox()
    await pasteFiles([png('slow.png')])
    let release = () => {}
    const real = globalThis.fetch
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.pathname : input.url
      if (url.includes('/assets?')) await new Promise<void>((r) => (release = r))
      return real(input, init)
    }) as typeof fetch
    await click(saveButton())
    await settle(() => saveButton().textContent!.includes(t.capture.uploadingImages(0, 1)), 'the progress')
    expect(saveButton().disabled).toBe(true)
    await act(async () => release())
    await settle(() => document.querySelector('[role="dialog"]') === null, 'the box closing')
    globalThis.fetch = real
  })
})
