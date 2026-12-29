// @vitest-environment jsdom
import { act, useEffect } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { makeEditor } from '@/markdown/testTyping'
import { getUploadOriginal, setUploadOriginal } from '@/lib/uploadPrefs'
import { createPageExtensions } from './pageExtensions'
import { cleanup, mount, pageEditor } from './pageTestKit'
import { useFilePickers } from './useFilePickers'

// Opening the picker for pictures asks nothing about compressing them and leaves the person's preference (the
// one their settings show) as it is.

beforeEach(() => localStorage.clear())
afterEach(cleanup)

type Pickers = ReturnType<typeof useFilePickers>
let pickers: Pickers | null = null
function Probe({ editor, expose }: { editor: ReturnType<typeof pageEditor>; expose: (p: Pickers) => void }) {
  const p = useFilePickers(editor)
  useEffect(() => {
    expose(p)
  })
  return p.inputs
}

describe('picking images', () => {
  it('opens the picker and leaves the preference for originals as it is set, on or off', async () => {
    const editor = pageEditor('甲\n')
    const { host } = await mount(editor, <Probe editor={editor} expose={(p) => (pickers = p)} />)
    const input = host.querySelector<HTMLInputElement>('input[accept="image/*"]')!
    const opened = vi.spyOn(input, 'click').mockImplementation(() => {})
    await act(async () => pickers!.pickImage!())
    expect(getUploadOriginal()).toBe(false)
    setUploadOriginal(true)
    await act(async () => pickers!.pickImage!())
    expect(getUploadOriginal()).toBe(true)
    expect(opened).toHaveBeenCalledTimes(2)
  })
})

describe('what is chosen', () => {
  it('goes in as a picture from the file entry too, when a page can show it; anything else as a link', async () => {
    const upload = vi.fn(async (_file: Blob, name: string) => ({ path: `/assets/p/${name}`, name, size: 1 }))
    const options = { space: 'default', pageId: 'p', getFolder: () => '', getMaxUpload: () => undefined }
    const editor = makeEditor(
      undefined,
      createPageExtensions({ ...options, upload, getOriginal: () => true, notify: () => {} }),
    )
    const { host } = await mount(editor, <Probe editor={editor} expose={(p) => (pickers = p)} />)
    const input = host.querySelectorAll<HTMLInputElement>('input[type="file"]')[1]!
    const chosen = [
      new File(['x'], 'IMG_0563.jpeg', { type: 'image/jpeg' }),
      new File(['x'], 'plan.pdf', { type: 'application/pdf' }),
    ]
    Object.defineProperty(input, 'files', { value: chosen, configurable: true })
    await act(async () => {
      input.dispatchEvent(new Event('change', { bubbles: true }))
      await new Promise((r) => setTimeout(r, 20))
    })
    const links = editor.getHTML()
    expect(links).toContain('<img src="/assets/p/IMG_0563.jpeg" alt="IMG_0563"')
    expect(links).toContain('>plan.pdf</a>')
  })
})
