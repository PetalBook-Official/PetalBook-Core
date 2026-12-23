// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'
import type { Editor } from '@tiptap/core'
import { SWIPED, useEditTools, type EditTools } from './editTools'
import { cleanup, cursorIn, mount, pageEditor, settle } from './pageTestKit'

// The one definition of the editor's tools, which both bars draw from.

afterEach(cleanup)

const pickers = { pickImage: () => {}, pickFile: () => {} }

async function tools(markdown: string) {
  const editor = pageEditor(markdown)
  let got: EditTools | null = null
  function Probe({ editor }: { editor: Editor }) {
    got = useEditTools(editor, { seen: () => true, onLink: () => {}, pickers })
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

  it('says of a tool whether it is on and whether it can be used, where the cursor is', async () => {
    const { editor, now } = await tools('**粗**字\n')
    cursorIn(editor, '粗')
    await settle()
    expect(now().items.bold).toMatchObject({ label: '粗体', active: true, disabled: false, shortcut: 'Mod-b' })
    expect(now().items.outdent.disabled).toBe(true)
  })
})
