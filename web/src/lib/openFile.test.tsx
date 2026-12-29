// @vitest-environment jsdom
import { act, type ReactNode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { Editor } from '@tiptap/core'
import { toast } from 'sonner'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { connection } from '@/api/exchange'
import { LinkPopover } from '@/components/editor/BubbleToolbar'
import { createPageExtensions } from '@/components/editor/pageExtensions'
import { StaticBody } from '@/components/reading/StaticBody'
import { tk } from '@/i18n/kept'
import { t } from '@/i18n'
import { markdownToDoc } from '@/markdown'
import '@/components/editor/pageTestKit'
import { trackEditor } from '@/testing/editors'
import { installDomShims, settle } from '@/testing/harness'
import * as sides from './deviceSides'

// A press of a link to a file of a space, in each place that has one: online the link does it, and without a connection the
// file comes from the device, or the person is told that it is not there.

const PDF = '/assets/P/合同-0123abcd.pdf'
const AT = `/spaces/s/files/assets/P/${encodeURIComponent('合同-0123abcd.pdf')}`

installDomShims()

let saved: { name: string; file: Blob }[] = []
// Addresses that the page itself went to.
let went: string[] = []
let asked: string[] = []
let answer: () => Response | Promise<Response>
const real = globalThis.fetch
let root: Root | undefined
const made = new Map<string, Blob>()
const file = () =>
  new Response('%PDF', {
    headers: { 'Content-Disposition': `inline; filename*=UTF-8''${encodeURIComponent('合同.pdf')}` },
  })
const refusal = (status: number, error: string) => new Response(JSON.stringify({ error }), { status })

function follow(e: Event) {
  const a = (e.target as Element).closest('a')
  if (!a) return
  const href = a.getAttribute('href')!
  if (made.has(href)) saved.push({ name: a.download, file: made.get(href)! })
  else if (!e.defaultPrevented) went.push(href)
  e.preventDefault()
}
beforeEach(() => {
  saved = []
  went = []
  asked = []
  answer = file
  globalThis.fetch = ((url: string) => {
    asked.push(url)
    return Promise.resolve(answer())
  }) as typeof fetch
  URL.createObjectURL = (b) => {
    const url = `blob:${made.size}`
    made.set(url, b as Blob)
    return url
  }
  URL.revokeObjectURL = () => undefined
  window.addEventListener('click', follow)
})
afterEach(async () => {
  await act(async () => root?.unmount())
  root = undefined
  globalThis.fetch = real
  window.removeEventListener('click', follow)
  vi.restoreAllMocks()
  document.body.replaceChildren()
})

const away = () => vi.spyOn(connection, 'state').mockReturnValue('away')
const here = () => vi.spyOn(sides, 'isHere').mockReturnValue(true)
const errors = () => vi.spyOn(toast, 'error')

async function show(node: ReactNode) {
  const host = document.body.appendChild(document.createElement('div'))
  root = createRoot(host)
  await act(async () => root!.render(node))
}
const press = (a: Element | null, init: MouseEventInit = {}) =>
  act(async () => void a!.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, ...init })))

function pageEditor(editable: boolean) {
  const editor = trackEditor(
    new Editor({
      element: document.body.appendChild(document.createElement('div')),
      extensions: createPageExtensions(
        {
          space: 's',
          pageId: 'P',
          getFolder: () => 'f',
          getMaxUpload: () => undefined,
          upload: () => Promise.reject(new Error('none')),
          getOriginal: () => false,
          notify: () => undefined,
        },
        { getFolder: () => 'f', getLinks: () => undefined, open: () => undefined },
      ),
      content: markdownToDoc(`[合同](${PDF})\n`),
      editable,
    }),
  )
  return editor
}

// Each way presses the link and says nothing else.
const ways: [string, () => Promise<void>][] = [
  [
    'a page that is read',
    async () => {
      await show(<StaticBody markdown={`[合同](${PDF})`} space="s" folder="f" />)
      await press(document.querySelector('a'))
    },
  ],
  ['the text of a page that cannot be edited', () => press(pageEditor(false).view.dom.querySelector('a'))],
  ['the text of an editor, with Ctrl', () => press(pageEditor(true).view.dom.querySelector('a'), { ctrlKey: true })],
  [
    'the button at a link',
    async () => {
      const editor = pageEditor(true)
      await show(<LinkPopover editor={editor} />)
      await act(async () => editor.view.focus())
      await act(async () => void editor.commands.setTextSelection(2))
      const button = () => document.querySelector(`a[aria-label="${t.link.open}"]`)
      await settle(() => button() !== null, 'the button')
      await press(button())
    },
  ],
]

describe.each(ways)('%s', (_, open) => {
  it('follows the link while the server can be reached', async () => {
    await open()
    expect(went).toEqual([`/api${AT}`])
    expect(asked).toEqual([])
  })

  it('saves the file the device has, under the name it was given', async () => {
    away()
    here()
    const said = errors()
    await open()
    await settle(() => saved.length > 0, 'the file')
    expect(asked).toEqual([`/device/api${AT}`])
    expect(saved.map((s) => s.name)).toEqual(['合同.pdf'])
    expect(saved[0]!.file.size).toBe(4)
    expect(went).toEqual([])
    expect(said).not.toHaveBeenCalled()
  })

  it('says that a file is not on the device', async () => {
    away()
    here()
    answer = () => refusal(503, 'not_cached')
    const said = errors()
    await open()
    await settle(() => said.mock.calls.length > 0, 'the message')
    expect(said.mock.calls[0]![0]).toBe(tk.file.notHere)
    expect(saved).toEqual([])
    expect(went).toEqual([])
  })

  it('says so at once of a space that is not kept', async () => {
    away()
    const said = errors()
    await open()
    expect(said.mock.calls.map((c) => c[0])).toEqual([tk.file.notHere])
    expect(asked).toEqual([])
    expect(went).toEqual([])
  })
})

it.each([
  ['a file that is gone', () => refusal(404, 'not_found'), () => tk.file.gone],
  ['an engine that is stopped', () => refusal(503, 'stopped'), () => tk.file.failed],
  ['an engine that does not answer', () => Promise.reject(new TypeError('failed')), () => tk.file.failed],
  // What answers in place of the engine may send a page of the app.
  ['an answer that is no file', () => new Response('<html>'), () => tk.file.failed],
] as const)('says it of %s', async (_, says, words) => {
  here()
  answer = says
  const said = errors()
  await ways[0]![1]()
  await settle(() => said.mock.calls.length > 0, 'the message')
  expect(said.mock.calls[0]![0]).toBe(words())
  expect(saved).toEqual([])
})

it('saves a file once when it is pressed twice', async () => {
  here()
  let come: (file: Response) => void = () => {}
  answer = () => new Promise((r) => (come = r))
  await ways[0]![1]()
  await press(document.querySelector('a'))
  expect(asked).toHaveLength(1)
  come(file())
  await settle(() => saved.length > 0, 'the file')
  expect(saved).toHaveLength(1)
})

it('leaves a link to another site alone, and a click that only puts the cursor in the text', async () => {
  away()
  const said = errors()
  await show(<StaticBody markdown="[web](https://example.com/files/a.pdf)" space="s" folder="f" />)
  await press(document.querySelector('a'))
  expect(went).toEqual(['https://example.com/files/a.pdf'])
  await press(pageEditor(true).view.dom.querySelector('a'))
  expect(said).not.toHaveBeenCalled()
})
