// @vitest-environment jsdom
import { act, useEffect } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Editor } from '@tiptap/core'
import type { Rule } from '@/lib/attachmentTypes'
import { EditorToolbar } from './EditorToolbar'
import { cleanup, markdownOf, mount, pageEditor, settle } from './pageTestKit'
import { COMMANDS, runCommand } from './slash/commands'
import { useFilePickers, type Pickers } from './useFilePickers'

// Putting in a picture: uploaded, or by its address.

afterEach(cleanup)

let pickers: Pickers
function Bar({ editor, rule }: { editor: Editor; rule?: Rule }) {
  const p = useFilePickers(editor, rule)
  useEffect(() => {
    pickers = p
  })
  return (
    <>
      <EditorToolbar editor={editor} pickers={p} />
      {p.inputs}
    </>
  )
}

async function page(markdown: string, rule?: Rule) {
  const editor = pageEditor(markdown)
  await mount(editor, <Bar editor={editor} rule={rule} />)
  return editor
}

const button = () => document.querySelector<HTMLButtonElement>('[data-tool="image"]')!
const choices = () => [...document.querySelectorAll<HTMLElement>('[data-choice]')]
const dialog = () => document.querySelector<HTMLElement>('[role="dialog"]')
const fields = () => [...dialog()!.querySelectorAll<HTMLInputElement>('input')]
const press = async (el: HTMLElement) => {
  await act(async () => el.click())
  await settle()
}
async function type(input: HTMLInputElement, value: string) {
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value)
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })
}
const submit = () => press(dialog()!.querySelector<HTMLButtonElement>('button[type="submit"]')!)

describe('the picture button', () => {
  it('offers upload and link; upload opens the picker at once', async () => {
    await page('正文\n')
    const opened = vi
      .spyOn(document.querySelector<HTMLInputElement>('[data-slot="picture-input"]')!, 'click')
      .mockImplementation(() => {})
    await press(button())
    expect(choices().map((c) => c.textContent)).toEqual(['上传…', '链接…'])
    await press(choices()[0]!)
    expect(opened).toHaveBeenCalledOnce()
    expect(dialog()).toBeNull()
  })

  it('puts in the picture of an address, below the line, as one step of Undo', async () => {
    const editor = await page('正文\n')
    editor.commands.setTextSelection(3)
    await press(button())
    await press(choices()[1]!)
    await type(fields()[0]!, ' https://example.com/a b.png ')
    await type(fields()[1]!, '猫 [1]')
    await submit()
    expect(markdownOf(editor)).toBe('正文\n\n![猫 \\[1\\]](<https://example.com/a b.png>)\n')
    await act(async () => void editor.commands.undo())
    expect(markdownOf(editor)).toBe('正文\n')
  })

  it('refuses an address that is not one, says why, and keeps what was typed', async () => {
    const editor = await page('正文\n')
    await press(button())
    await press(choices()[1]!)
    await submit()
    expect(dialog()!.textContent).toContain('请输入图片地址。')
    await type(fields()[0]!, 'javascript:alert(1)')
    await submit()
    expect(dialog()!.textContent).toContain('无法使用此地址')
    expect(fields()[0]!.value).toBe('javascript:alert(1)')
    expect(markdownOf(editor)).toBe('正文\n')
  })

  it('asks for the address at once where no picture can be uploaded', async () => {
    await page('正文\n', ['pdf'])
    expect(button().disabled).toBe(false)
    await press(button())
    expect(choices()).toHaveLength(0)
    expect(dialog()).not.toBeNull()
  })
})

describe('the slash command for a link', () => {
  it('opens the dialog in place of what was typed', async () => {
    const editor = await page('/link\n')
    const command = COMMANDS.find((c) => c.id === 'imageLink')!
    await act(async () => void runCommand(editor, command, { from: 1, to: 6 }, pickers))
    await settle()
    expect(dialog()).not.toBeNull()
    expect(editor.getText().trim()).toBe('')
  })
})
