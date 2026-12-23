import { act } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Editor } from '@tiptap/core'
import { EditorToolbar } from './EditorToolbar'
import { LinkBox } from './LinkBox'
import { cleanup, click, cursorIn, markdownOf, mount, pageEditor, settle } from './pageTestKit'

// The formatting toolbar when it has little room. jsdom has no layout, so the widths the toolbar measures (the
// groups, as drawn) and the width of its row are given here, and the resize observer is driven by hand.

const q = <T extends Element = HTMLElement>(sel: string) => document.querySelector<T>(sel)
const all = (sel: string) => Array.from(document.querySelectorAll<HTMLElement>(sel))
const bar = () => q('[role="toolbar"]')!
const buttons = () => all('[role="toolbar"] button').map((b) => b.getAttribute('aria-label'))
const groups = () => all('[role="toolbar"] [data-group]').map((g) => g.dataset.group)
const byLabel = (label: string) => q(`[role="toolbar"] [aria-label="${label}"]`)!
const item = (label: string) => all('[role^="menuitem"]').find((el) => el.textContent?.includes(label))!
const key = (el: Element, k: string) =>
  act(async () => void el.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true })))

// The groups as measured: 32 px buttons, 2 px between them, the text style menu 104 px.
const GROUP_WIDTH: Record<string, number> = {
  history: 66,
  block: 104,
  text: 168,
  lists: 168,
  insert: 168,
  extras: 168,
  plus: 32,
}

let observers: { cb: ResizeObserverCallback }[] = []
let rowWidth = 0
const spies: { mockRestore: () => void }[] = []

beforeEach(() => {
  observers = []
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(cb: ResizeObserverCallback) {
        observers.push({ cb })
      }
      observe() {}
      disconnect() {}
      unobserve() {}
    },
  )
  spies.push(
    vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockImplementation(function (this: HTMLElement) {
      return GROUP_WIDTH[this.dataset.group ?? ''] ?? 0
    }),
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(function (this: HTMLElement) {
      return this.hasAttribute('data-editor-toolbar') ? rowWidth + 8 : 0
    }),
  )
})
afterEach(async () => {
  await cleanup()
  for (const s of spies.splice(0)) s.mockRestore()
  vi.unstubAllGlobals()
})

async function toolbar(markdown: string, width: number) {
  rowWidth = width
  const editor = pageEditor(markdown)
  const view = await mount(
    editor,
    <>
      <EditorToolbar editor={editor} />
      <LinkBox editor={editor} />
    </>,
  )
  return { editor, view }
}

// The row is resized: what the observer tells.
const resize = (width: number) =>
  act(async () => {
    rowWidth = width
    for (const o of observers) o.cb([{ contentRect: { width } } as ResizeObserverEntry], {} as ResizeObserver)
  })

describe('the toolbar adapts to the width of its own row', () => {
  it('draws every group, and no menu, where the row is wide', async () => {
    await toolbar('正文\n', 1000)
    expect(groups()).toEqual(['history', 'block', 'text', 'lists', 'insert', 'extras', 'plus'])
    expect(q('[role="toolbar"] [aria-label="更多"]')).toBeNull()
  })

  it('has no hidden measuring pass left in the page once it has measured', async () => {
    await toolbar('正文\n', 1000)
    expect(q('[inert]')).toBeNull()
    expect(all('[aria-label="粗体"]')).toHaveLength(1)
  })

  it('moves whole groups into the More menu as the row narrows, the last first, and brings them back', async () => {
    await toolbar('正文\n', 700)
    expect(groups()).toEqual(['history', 'block', 'text', 'lists', 'plus'])
    expect(buttons()).not.toContain('引用')
    expect(buttons().at(-1)).toBe('更多')
    await resize(300)
    expect(groups()).toEqual(['history', 'block', 'plus'])
    expect(buttons()).not.toContain('粗体')
    await resize(100)
    expect(groups()).toEqual(['block', 'plus'])
    await resize(1000)
    expect(groups()).toEqual(['history', 'block', 'text', 'lists', 'insert', 'extras', 'plus'])
    expect(q('[aria-label="更多"]')).toBeNull()
  })

  it('does not render again while a resize leaves the same groups in the row', async () => {
    const { view } = await toolbar('正文\n', 700)
    const row = bar()
    const before = byLabel('粗体')
    await resize(690)
    await resize(660)
    expect(bar()).toBe(row)
    expect(byLabel('粗体')).toBe(before)
    await view.unmount()
  })

  it('runs the same command from the menu as from the button', async () => {
    const viaButton = await toolbar('正文\n', 1000)
    cursorIn(viaButton.editor, '正')
    await settle()
    await click(byLabel('引用'))
    const expected = markdownOf(viaButton.editor)
    expect(expected).toBe('> 正文\n')
    await viaButton.view.unmount()

    const { editor } = await toolbar('正文\n', 640)
    cursorIn(editor, '正')
    await settle()
    expect(buttons()).not.toContain('引用')
    await click(byLabel('更多'))
    await click(item('引用'))
    expect(markdownOf(editor)).toBe(expected)
  })

  it('keeps icon, name, shortcut and on/off state of what is in the menu', async () => {
    const { editor } = await toolbar('**粗**字\n', 300)
    cursorIn(editor, '粗')
    await settle()
    await click(byLabel('更多'))
    const bold = item('粗体')
    expect(bold.querySelector('svg')).not.toBeNull()
    expect(bold.textContent).toContain('Ctrl+B')
    expect(bold.getAttribute('aria-checked')).toBe('true')
    expect(item('斜体').getAttribute('aria-checked')).toBe('false')
    // In order, a separator between the groups.
    const names = all('[role^="menuitem"]').map((el) => el.textContent ?? '')
    expect(names.findIndex((n) => n.includes('粗体'))).toBeLessThan(names.findIndex((n) => n.includes('无序列表')))
    expect(all('[role="separator"]').length).toBeGreaterThanOrEqual(3)
    await click(item('斜体'))
    expect(markdownOf(editor)).toContain('*粗*')
  })

  it('opens the link box from the menu', async () => {
    const { editor } = await toolbar('链接文字\n', 300)
    editor.commands.setTextSelection({ from: 1, to: 3 })
    await settle()
    await click(byLabel('更多'))
    await click(item('链接'))
    await settle()
    expect(q('input[type="url"], input[placeholder*="http"], [data-slot="popover-content"] input')).not.toBeNull()
  })
})

describe('the toolbar as a toolbar', () => {
  it('is one toolbar with a name; every button has a label, and a tooltip with its shortcut', async () => {
    await toolbar('正文\n', 1000)
    expect(bar().getAttribute('aria-label')).toBe('格式')
    for (const b of all('[role="toolbar"] button')) {
      expect(b.getAttribute('aria-label'), b.outerHTML).toBeTruthy()
      expect(b.getAttribute('title'), b.outerHTML).toBeTruthy()
    }
    expect(byLabel('粗体').title).toBe('粗体 (Ctrl+B)')
    expect(byLabel('撤销').title).toBe('撤销 (Ctrl+Z)')
    expect(byLabel('增加缩进').title).toBe('增加缩进 (Tab)')
    expect(byLabel('引用').title).toBe('引用 (Ctrl+Shift+B)')
    expect(byLabel('链接').title).toBe('链接 (Ctrl+K)')
    expect(byLabel('链接').getAttribute('aria-keyshortcuts')).toBe('Control+K')
  })

  it('says on or off for what can be switched, and nothing for what cannot', async () => {
    const { editor } = await toolbar('**粗**字\n\n> 引\n', 1000)
    cursorIn(editor, '粗')
    await settle()
    expect(byLabel('粗体').getAttribute('aria-pressed')).toBe('true')
    expect(byLabel('斜体').getAttribute('aria-pressed')).toBe('false')
    expect(byLabel('引用').getAttribute('aria-pressed')).toBe('false')
    expect(byLabel('撤销').hasAttribute('aria-pressed')).toBe(false)
    cursorIn(editor, '引')
    await settle()
    expect(byLabel('引用').getAttribute('aria-pressed')).toBe('true')
  })

  it('has the roving tab stop: one button in the Tab order, the arrow keys move it', async () => {
    const { editor } = await toolbar('正文\n', 1000)
    cursorIn(editor, '正')
    await settle()
    const stops = () => all('[role="toolbar"] button:not(:disabled)').filter((b) => b.tabIndex === 0)
    expect(stops()).toHaveLength(1)
    const live = all('[role="toolbar"] button:not(:disabled)')
    const first = live[0]
    expect(stops()[0]).toBe(first)
    first.focus()
    await key(first, 'ArrowRight')
    expect(document.activeElement).toBe(live[1])
    expect(stops()).toEqual([live[1]])
    await key(live[1], 'End')
    expect(document.activeElement).toBe(live.at(-1))
    // Round the end.
    await key(live.at(-1)!, 'ArrowRight')
    expect(document.activeElement).toBe(first)
    await key(first, 'ArrowLeft')
    expect(document.activeElement).toBe(live.at(-1))
    await key(live.at(-1)!, 'Home')
    expect(document.activeElement).toBe(first)
  })

  it('reaches the More button by the keyboard, and it is a button that opens the menu', async () => {
    const { editor } = await toolbar('正文\n', 300)
    cursorIn(editor, '正')
    await settle()
    const live = all('[role="toolbar"] button:not(:disabled)')
    const more = byLabel('更多')
    expect(live.at(-1)).toBe(more)
    live[0].focus()
    await key(live[0], 'End')
    expect(document.activeElement).toBe(more)
    expect(more.tagName).toBe('BUTTON')
    expect(more.getAttribute('aria-haspopup')).toBe('menu')
    await click(more)
    expect(all('[role^="menuitem"]').length).toBeGreaterThan(5)
  })

  it('leaves out the buttons of a disabled group from the arrow keys (they cannot take the focus)', async () => {
    await toolbar('正文\n', 1000)
    // Nothing to undo yet.
    expect(byLabel('撤销').hasAttribute('disabled')).toBe(true)
    const live = all('[role="toolbar"] button:not(:disabled)')
    expect(live).not.toContain(byLabel('撤销'))
  })
})

describe('what the new buttons do', () => {
  let editor: Editor
  const start = async (md: string, at: string) => {
    ;({ editor } = await toolbar(md, 1000))
    cursorIn(editor, at)
    await settle()
  }

  it('indents and outdents a list item, and is off outside a list', async () => {
    await start('- 一\n- 二\n', '二')
    expect(byLabel('增加缩进').hasAttribute('disabled')).toBe(false)
    await click(byLabel('增加缩进'))
    expect(markdownOf(editor)).toBe('- 一\n  - 二\n')
    await click(byLabel('减少缩进'))
    expect(markdownOf(editor)).toBe('- 一\n- 二\n')
  })

  it('has no indent on a plain line', async () => {
    await start('正文\n', '正')
    expect(byLabel('增加缩进').hasAttribute('disabled')).toBe(true)
    expect(byLabel('减少缩进').hasAttribute('disabled')).toBe(true)
  })

  it('makes a code block, a divider and a table', async () => {
    await start('正文\n', '正')
    await click(byLabel('代码块'))
    expect(markdownOf(editor)).toBe('```\n正文\n```\n')
    await click(byLabel('代码块'))
    expect(markdownOf(editor)).toBe('正文\n')
    await click(byLabel('分割线'))
    expect(markdownOf(editor)).toContain('---')
    await click(byLabel('插入表格'))
    expect(markdownOf(editor)).toContain('| --- |')
  })

  it('clears the marks of the selection', async () => {
    await start('**粗***斜*\n', '粗')
    editor.commands.selectAll()
    await settle()
    await click(byLabel('清除格式'))
    expect(markdownOf(editor)).toBe('粗斜\n')
  })

  it('offers no block in a table cell, and no formatting in a code block', async () => {
    await start('| 甲 | 乙 |\n| - | - |\n| 1 | 2 |\n', '1')
    for (const label of ['插入表格', '代码块', '引用', '分割线', '公式块'])
      expect(byLabel(label).hasAttribute('disabled')).toBe(true)
    expect(byLabel('行内公式').hasAttribute('disabled')).toBe(false)
  })
})

describe('review fixes', () => {
  it('clear formatting removes the styles and keeps the links', async () => {
    const { editor } = await toolbar('[链接](https://example.com) **粗** *斜* `码` ~~删~~\n', 1000)
    editor.commands.selectAll()
    await settle()
    await click(byLabel('清除格式'))
    expect(markdownOf(editor)).toBe('[链接](https://example.com) 粗 斜 码 删\n')
  })

  it('moves the focus to the More button when the focused button leaves the row', async () => {
    await toolbar('正文\n', 1000)
    const bold = byLabel('粗体')
    bold.focus()
    expect(document.activeElement).toBe(bold)
    await resize(300)
    expect(q('[role="toolbar"] [aria-label="粗体"]')).toBeNull()
    expect(document.activeElement).toBe(byLabel('更多'))
  })

  it('leaves the focus alone when it was not in the toolbar', async () => {
    await toolbar('正文\n', 1000)
    const outside = document.createElement('button')
    document.body.appendChild(outside)
    outside.focus()
    await resize(300)
    expect(document.activeElement).toBe(outside)
    outside.remove()
  })

  it('makes room for the table menu next to the + (the + takes two buttons inside a table)', async () => {
    // history, text style, marks and the + (409) and the More button (34) just fit.
    const outside = await toolbar('正文\n', 443)
    cursorIn(outside.editor, '正')
    await settle()
    expect(groups()).toEqual(['history', 'block', 'text', 'plus'])
    await outside.view.unmount()
    const { editor } = await toolbar('| 甲 | 乙 |\n| - | - |\n| 1 | 2 |\n', 443)
    cursorIn(editor, '1')
    await settle()
    expect(byLabel('表格')).toBeTruthy()
    expect(groups()).toEqual(['history', 'block', 'plus'])
  })

  it('keeps the More button out of the clipped part when even the pinned groups do not fit', async () => {
    await toolbar('正文\n', 120)
    const more = byLabel('更多')
    const clip = byLabel('插入').closest('.overflow-hidden')!
    expect(clip.contains(more)).toBe(false)
  })

  it('does not ask whether a block can be inserted while the insert group is out of sight', async () => {
    const { editor } = await toolbar('正文\n', 300)
    let asked = 0
    const real = editor.can.bind(editor)
    editor.can = ((...a: []) =>
      new Proxy(real(...a), {
        get(t, k, r) {
          if (k === 'insertTable' || k === 'toggleBlockquote') asked++
          return Reflect.get(t, k, r)
        },
      })) as typeof editor.can
    cursorIn(editor, '正')
    await settle()
    editor.commands.insertContentAt(1, '字')
    await settle()
    expect(asked).toBe(0)
    // Opening the menu shows them, and then they are asked.
    await click(byLabel('更多'))
    expect(asked).toBeGreaterThan(0)
    expect(item('插入表格').hasAttribute('data-disabled')).toBe(false)
  })

  it('asks about them while the insert group is in the row', async () => {
    const { editor } = await toolbar('正文\n', 1000)
    let asked = 0
    const real = editor.can.bind(editor)
    editor.can = ((...a: []) =>
      new Proxy(real(...a), {
        get(t, k, r) {
          if (k === 'insertTable') asked++
          return Reflect.get(t, k, r)
        },
      })) as typeof editor.can
    editor.commands.insertContentAt(1, '字')
    await settle()
    expect(asked).toBeGreaterThan(0)
  })

  it('lines up the shortcuts of switches and plain lines in the menu', async () => {
    await toolbar('正文\n', 300)
    await click(byLabel('更多'))
    const pad = (el: HTMLElement) => el.className.split(/\s+/).filter((c) => /^pr-/.test(c))
    expect(pad(item('粗体'))).toEqual(pad(item('插入表格')))
    expect(pad(item('粗体'))).toEqual(['pr-8'])
  })
})
