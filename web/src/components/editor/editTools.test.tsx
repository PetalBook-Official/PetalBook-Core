// @vitest-environment jsdom
import { act } from 'react'
import { afterEach, describe, expect, it } from 'vitest'
import type { Editor } from '@tiptap/core'
import { GROUPS, LEAVES, SWIPED, useEditTools, WORDS, type EditTools } from './editTools'
import { cleanup, cursorIn, markdownOf, mount, pageEditor, settle } from './pageTestKit'

// The one definition of the editor's tools, which both bars draw from.

afterEach(cleanup)

const pickers = { pickImage: () => {}, pickFile: () => {} }

async function tools(markdown: string) {
  const editor = pageEditor(markdown)
  let got: EditTools | null = null
  function Probe({ editor }: { editor: Editor }) {
    got = useEditTools(editor, { seen: () => true, pickers })
    return null
  }
  await mount(editor, <Probe editor={editor} />)
  return { editor, now: () => got! }
}

describe('the editor’s tools', () => {
  it('has every tool of the swiped row, each under its own id', async () => {
    const { now } = await tools('正文\n')
    for (const id of SWIPED) expect(now().items[id]?.id, id).toBe(id)
    expect(new Set(SWIPED).size).toBe(SWIPED.length)
  })

  it('puts every tool in one group, and every tool but `+` in the order of leaving', async () => {
    const { now } = await tools('正文\n')
    const grouped = GROUPS.flat() as string[]
    expect(new Set(grouped).size).toBe(grouped.length)
    expect(grouped.filter((id) => id !== 'style').sort()).toEqual(Object.keys(now().items).sort())
    expect([...LEAVES, 'plus'].sort()).toEqual([...grouped].sort())
    for (const id of WORDS.flat()) expect(grouped).toContain(id)
  })

  it('writes today’s date as one step of Undo, and not in code', async () => {
    const { editor, now } = await tools('日\n\n```\ncode\n```\n')
    editor.commands.setTextSelection(2)
    await settle()
    const before = markdownOf(editor)
    await act(async () => now().items.date.run())
    const d = new Date()
    const today = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
    expect(markdownOf(editor)).toContain(`日${today}`)
    await act(async () => void editor.commands.undo())
    expect(markdownOf(editor)).toBe(before)
    cursorIn(editor, 'code')
    await settle()
    expect(now().items.date.disabled).toBe(true)
  })

  it('says of a tool whether it is on and whether it can be used, where the cursor is', async () => {
    const { editor, now } = await tools('**粗**字\n')
    cursorIn(editor, '粗')
    await settle()
    expect(now().items.bold).toMatchObject({ label: '粗体', active: true, disabled: false, shortcut: 'Mod-b' })
    expect(now().items.outdent.disabled).toBe(true)
  })
})
