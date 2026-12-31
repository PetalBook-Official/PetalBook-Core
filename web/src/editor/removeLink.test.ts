// @vitest-environment jsdom
import { afterEach, expect, it } from 'vitest'
import { Editor } from '@tiptap/core'
import { markdownToDoc } from '@/markdown'
import { destroyEditors, trackEditor } from '@/testing/editors'
import { markdownOf, pageExtensions } from '@/components/editor/pageTestKit'
import { removeLink } from './removeLink'

afterEach(() => destroyEditors())

it('takes a link off and leaves its text where the next key does not replace it', () => {
  const editor = trackEditor(
    new Editor({
      element: document.createElement('div'),
      extensions: pageExtensions(),
      content: markdownToDoc('[report.pdf](https://example.test/report.pdf)\n'),
    }),
  )
  editor.commands.setTextSelection(4)
  removeLink(editor)
  expect(editor.state.selection).toMatchObject({ from: 4, to: 4 })
  editor.view.dispatch(editor.state.tr.insertText('X'))
  expect(markdownOf(editor).trim()).toBe('repXort.pdf')
})
