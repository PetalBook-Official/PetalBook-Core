// @vitest-environment jsdom
import { act } from 'react'
import { afterEach, describe, expect, it } from 'vitest'
import { askForLink } from './formatCommands'
import { LinkBox } from './LinkBox'
import { cleanup, markdownOf, mount, pageEditor, settle } from './pageTestKit'

// The one box for a link's address: no bar owns it, so it stands while the bars change under it.

afterEach(cleanup)

const inputs = () => [...document.querySelectorAll<HTMLInputElement>('input[aria-label="修改网址"]')]
const key = (el: Element, init: KeyboardEventInit) =>
  act(async () => void el.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init })))

async function box() {
  const editor = pageEditor('一二三\n')
  await mount(editor, <LinkBox editor={editor} />)
  editor.commands.setTextSelection({ from: 1, to: 3 })
  await settle()
  return editor
}

describe('the box for a link', () => {
  it('opens when a button asks for it, keeps the shell of the page on, and links the text', async () => {
    const editor = await box()
    await act(async () => askForLink(editor))
    expect(inputs()).toHaveLength(1)
    expect(inputs()[0].closest('[data-editor-bar]')).not.toBeNull()
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(
        inputs()[0],
        'https://example.com',
      )
      inputs()[0].dispatchEvent(new Event('input', { bubbles: true }))
    })
    await key(inputs()[0], { key: 'Enter' })
    expect(markdownOf(editor)).toBe('[一二](https://example.com)三\n')
  })

  it('opens with Ctrl+K from the text, once, and Escape goes back to the text', async () => {
    const editor = await box()
    await key(editor.view.dom, { key: 'k', ctrlKey: true })
    expect(inputs()).toHaveLength(1)
    await key(inputs()[0], { key: 'Escape' })
    await expect.poll(() => inputs()).toHaveLength(0)
  })
})
