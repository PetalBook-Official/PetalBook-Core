// @vitest-environment jsdom
import { act } from 'react'
import { afterEach, describe, expect, it } from 'vitest'
import { LinkPopover } from './BubbleToolbar'
import { showInPlace } from '@/editor/showInPlace'
import { markdownToDoc } from '@/markdown'
import { cleanup, cursorIn, mount, pageEditor } from './pageTestKit'

// The panel at a link is for the one who puts the cursor there. A page's cursor is at its start before anybody has touched
// it, which is in the link of a page that begins with one: the panel then lay over the second link of a list of files.

afterEach(cleanup)

const FILES = '[甲.pdf](/assets/1/a.pdf)\n\n[乙.pdf](/assets/2/b.pdf)\n\n文字\n'
const address = () => document.querySelector<HTMLInputElement>('input[aria-label="修改网址"]')
// (The menu looks at the cursor a moment after the focus has come.)
const later = () => act(() => new Promise((r) => setTimeout(r, 20)))

async function page() {
  const editor = pageEditor(FILES)
  await mount(editor, <LinkPopover editor={editor} />)
  await later()
  return editor
}

describe('the panel at a link', () => {
  it('is not there when a page that begins with a link is opened', async () => {
    const editor = await page()
    expect(editor.isActive('link')).toBe(true)
    expect(address()).toBeNull()
  })

  it('does not come with a change from elsewhere while the focus is not in the text', async () => {
    const editor = await page()
    await act(async () => showInPlace(editor, markdownToDoc(FILES.replace('甲', '甲甲'))))
    await act(async () => cursorIn(editor, '乙'))
    await later()
    expect(address()).toBeNull()
  })

  it('comes when the cursor is put into a link, and goes when it leaves', async () => {
    const editor = await page()
    await act(async () => editor.view.focus())
    await act(async () => cursorIn(editor, '乙'))
    expect(address()?.value).toBe('/assets/2/b.pdf')
    await act(async () => cursorIn(editor, '文字'))
    await later()
    expect(address()).toBeNull()
  })

  // A press on a page that has no editor yet puts the cursor there first, and gives the focus after it (stillTap).
  it('comes when the focus follows the cursor', async () => {
    const editor = await page()
    await act(async () => cursorIn(editor, '乙'))
    await act(async () => editor.view.focus())
    await later()
    expect(address()?.value).toBe('/assets/2/b.pdf')
  })

  it('stays while its address is written, also when the text changes elsewhere', async () => {
    const editor = await page()
    await act(async () => editor.view.focus())
    await act(async () => cursorIn(editor, '乙'))
    await act(async () => address()!.focus())
    await act(async () => showInPlace(editor, markdownToDoc(FILES.replace('文字', '别的文字'))))
    await later()
    expect(document.activeElement).toBe(address())
    expect(address()?.value).toBe('/assets/2/b.pdf')
  })
})
