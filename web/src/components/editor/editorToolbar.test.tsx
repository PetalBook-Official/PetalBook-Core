import { act, useState } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Editor } from '@tiptap/core'
import { EditorToolbar } from './EditorToolbar'
import { exitGhostSwitch } from '@/components/ui/exitGhost'
import { LinkBox } from './LinkBox'
import { shortcutText } from './shortcuts'
import { cleanup, click, cursorIn, markdownOf, mount, pageEditor, settle } from './pageTestKit'

// The formatting toolbar when it has little room. jsdom has no layout, so the widths the toolbar measures (the
// groups, as drawn) and the width of its row are given here, and the resize observer is driven by hand.

const q = <T extends Element = HTMLElement>(sel: string) => document.querySelector<T>(sel)
const all = (sel: string) => Array.from(document.querySelectorAll<HTMLElement>(sel))
const bar = () => q('[role="toolbar"]')!
const buttons = () => all('[role="toolbar"] button').map((b) => b.getAttribute('aria-label'))
const tool = (id: string) => q(`[role="toolbar"] [data-tool="${id}"]`)
const drawn = () => all('[role="toolbar"] [data-tool]').map((b) => b.dataset.tool!)
const byLabel = (label: string) => q(`[role="toolbar"] [aria-label="${label}"]`)!
const item = (label: string) => all('[role^="menuitem"]').find((el) => el.textContent?.includes(label))!
const key = (el: Element, k: string) =>
  act(async () => void el.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true })))

// The tools as measured: 32 px buttons, 40 px more with words, the text style menu 104 px.
const widthOf = (el: HTMLElement) => {
  if (el.hasAttribute('data-end')) return 32
  const id = el.dataset.tool
  if (!id) return 0
  return id === 'style' ? 104 : el.hasAttribute('data-words') ? 72 : 32
}
// The row with every tool of an editor without page links, and no words: the tools, the gaps, the dividers and "…".
const WHOLE = 1031
const WIDE = 1600

let observers: { cb: ResizeObserverCallback }[] = []
let rowWidth = 0
let reads = 0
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
      reads++
      return widthOf(this)
    }),
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(function (this: HTMLElement) {
      return this.hasAttribute('data-editor-toolbar') ? rowWidth : 0
    }),
  )
})
const noPickers = { pickImage: () => {}, pickFile: () => {} }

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
      <EditorToolbar editor={editor} pickers={noPickers} />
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
  it('draws every tool, the `+` first and "…" last, without words where they do not all fit with them', async () => {
    await toolbar('正文\n', WHOLE)
    expect(drawn()[0]).toBe('plus')
    expect(drawn()).toHaveLength(25)
    expect(buttons().at(-1)).toBe('更多')
    expect(tool('table')!.textContent).toBe('')
  })

  it('has no hidden measuring pass left in the page once it has measured', async () => {
    await toolbar('正文\n', 1000)
    expect(q('[inert]')).toBeNull()
    expect(all('[aria-label="粗体"]')).toHaveLength(1)
  })

  it('moves one button at a time into "…" as the row narrows, and brings them back', async () => {
    await toolbar('正文\n', WHOLE)
    await resize(WHOLE - 1)
    expect(drawn()).toHaveLength(24)
    expect(tool('date')).toBeNull()
    expect(tool('footnote')).not.toBeNull()
    await resize(WHOLE - 35)
    expect(tool('footnote')).toBeNull()
    expect(tool('mathBlock')).not.toBeNull()
    await resize(100)
    expect(drawn()).toEqual(['plus'])
    await resize(WHOLE)
    expect(drawn()).toHaveLength(25)
  })

  it('words the everyday inserts where there is room, and each word is part of the button’s name', async () => {
    await toolbar('正文\n', WIDE)
    for (const id of [
      'table',
      'image',
      'file',
      'math',
      'footnote',
      'date',
      'codeBlock',
      'quote',
      'rule',
      'mathBlock',
    ]) {
      const button = tool(id)!
      expect(button.textContent, id).not.toBe('')
      expect(button.getAttribute('aria-label'), id).toContain(button.textContent!)
    }
    await resize(WHOLE + 80)
    expect(tool('table')!.textContent).toBe('表格')
    expect(tool('file')!.textContent).toBe('')
  })

  it('does not render again while a resize leaves the same buttons in the row, and measures nothing', async () => {
    const { editor, view } = await toolbar('正文\n', 700)
    const row = bar()
    const before = byLabel('粗体')
    const read = reads
    await resize(690)
    await resize(699)
    expect(bar()).toBe(row)
    expect(byLabel('粗体')).toBe(before)
    cursorIn(editor, '正')
    editor.commands.insertContent('字')
    await settle()
    await resize(300)
    await resize(900)
    expect(reads).toBe(read)
    await view.unmount()
  })

  it('runs the same command from the menu as from the button', async () => {
    const viaButton = await toolbar('正文\n', WIDE)
    cursorIn(viaButton.editor, '正')
    await settle()
    await click(byLabel('引用'))
    const expected = markdownOf(viaButton.editor)
    expect(expected).toBe('> 正文\n')
    await viaButton.view.unmount()

    const { editor } = await toolbar('正文\n', 600)
    cursorIn(editor, '正')
    await settle()
    expect(buttons()).not.toContain('引用')
    await click(byLabel('更多'))
    await click(item('引用'))
    expect(markdownOf(editor)).toBe(expected)
  })

  it('keeps icon, name, shortcut and on/off state of what is in the menu', async () => {
    const { editor } = await toolbar('**粗**字\n', 200)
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

  it('has the block’s moves in "…" at any width, and Duplicate and Delete', async () => {
    const { editor } = await toolbar('甲\n\n乙\n', WIDE)
    cursorIn(editor, '乙')
    await settle()
    await click(byLabel('更多'))
    expect(all('[role^="menuitem"]').map((el) => el.textContent)).toEqual([
      `上移${shortcutText('Mod-Shift-ArrowUp')}`,
      `下移${shortcutText('Mod-Shift-ArrowDown')}`,
      '创建副本',
      '删除',
    ])
    await click(item('上移'))
    expect(markdownOf(editor)).toBe('乙\n\n甲\n')
    await click(byLabel('更多'))
    await click(item('创建副本'))
    expect(markdownOf(editor)).toBe('乙\n\n乙\n\n甲\n')
    await click(byLabel('更多'))
    await click(item('删除'))
    expect(markdownOf(editor)).toBe('乙\n\n甲\n')
  })

  it('has the text style as lines of "…" in a very narrow row', async () => {
    const { editor } = await toolbar('正文\n', 90)
    cursorIn(editor, '正')
    await settle()
    expect(q('[aria-label^="段落样式"]')).toBeNull()
    await click(byLabel('更多'))
    await click(item('标题 2'))
    expect(markdownOf(editor)).toBe('## 正文\n')
  })

  it('opens the link box from the menu', async () => {
    const { editor } = await toolbar('链接文字\n', 200)
    editor.commands.setTextSelection({ from: 1, to: 3 })
    await settle()
    await click(byLabel('更多'))
    await click(item('链接…'))
    await settle()
    expect(q('input[type="url"], input[placeholder*="http"], [data-slot="popover-content"] input')).not.toBeNull()
  })

  it('keeps the typed address while the link button leaves the row', async () => {
    const { editor } = await toolbar('链接文字\n', WIDE)
    editor.commands.setTextSelection({ from: 1, to: 3 })
    await settle()
    await click(byLabel('链接…'))
    const input = () => q<HTMLInputElement>('input[aria-label="修改网址"]')!
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input(), 'https://exa')
      input().dispatchEvent(new Event('input', { bubbles: true }))
    })
    const box = input()
    await resize(200)
    expect(tool('link')).toBeNull()
    expect(input()).toBe(box)
    expect(box.value).toBe('https://exa')
  })
})

describe('the toolbar as a toolbar', () => {
  it('is one toolbar with a name; every button has a label, and a tooltip with its shortcut', async () => {
    await toolbar('正文\n', WIDE)
    expect(bar().getAttribute('aria-label')).toBe('格式')
    for (const b of all('[role="toolbar"] button')) {
      expect(b.getAttribute('aria-label'), b.outerHTML).toBeTruthy()
      expect(b.getAttribute('title'), b.outerHTML).toBeTruthy()
    }
    expect(byLabel('粗体').title).toBe('粗体 (Ctrl+B)')
    expect(byLabel('撤销').title).toBe('撤销 (Ctrl+Z)')
    expect(byLabel('增加缩进').title).toBe('增加缩进 (Tab)')
    expect(byLabel('引用').title).toBe('引用 (Ctrl+Shift+B)')
    expect(byLabel('链接…').title).toBe('链接… (Ctrl+K)')
    expect(byLabel('链接…').getAttribute('aria-keyshortcuts')).toBe('Control+K')
  })

  it('keeps the focus in the text when a gray button is pressed, which lets the press through to the bar', async () => {
    await toolbar('正文\n', WIDE)
    expect((byLabel('撤销') as HTMLButtonElement).disabled).toBe(true)
    const down = new MouseEvent('mousedown', { bubbles: true, cancelable: true })
    byLabel('撤销').parentElement!.dispatchEvent(down)
    expect(down.defaultPrevented).toBe(true)
  })

  it('says on or off for what can be switched, and nothing for what cannot', async () => {
    const { editor } = await toolbar('**粗**字\n\n> 引\n', WIDE)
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
    const { editor } = await toolbar('正文\n', WIDE)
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
    await toolbar('正文\n', WIDE)
    // Nothing to undo yet.
    expect(byLabel('撤销').hasAttribute('disabled')).toBe(true)
    const live = all('[role="toolbar"] button:not(:disabled)')
    expect(live).not.toContain(byLabel('撤销'))
  })
})

describe('what the new buttons do', () => {
  let editor: Editor
  const start = async (md: string, at: string) => {
    ;({ editor } = await toolbar(md, WIDE))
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
    for (const label of ['代码块', '引用', '分割线', '公式块'])
      expect(byLabel(label).hasAttribute('disabled')).toBe(true)
    expect(byLabel('行内公式').hasAttribute('disabled')).toBe(false)
  })
})

describe('review fixes', () => {
  it('clear formatting removes the styles and keeps the links', async () => {
    const { editor } = await toolbar('[链接](https://example.com) **粗** *斜* `码` ~~删~~\n', WIDE)
    editor.commands.selectAll()
    await settle()
    await click(byLabel('清除格式'))
    expect(markdownOf(editor)).toBe('[链接](https://example.com) 粗 斜 码 删\n')
  })

  it('moves the focus to the More button when the focused button leaves the row', async () => {
    await toolbar('正文\n', WIDE)
    const bold = byLabel('粗体')
    bold.focus()
    expect(document.activeElement).toBe(bold)
    await resize(150)
    expect(q('[role="toolbar"] [aria-label="粗体"]')).toBeNull()
    expect(document.activeElement).toBe(byLabel('更多'))
  })

  it('leaves the focus alone when it was not in the toolbar', async () => {
    await toolbar('正文\n', WIDE)
    const outside = document.createElement('button')
    document.body.appendChild(outside)
    outside.focus()
    await resize(300)
    expect(document.activeElement).toBe(outside)
    outside.remove()
  })

  it('is the table’s menu in a table, and the row stays what it was', async () => {
    const { editor } = await toolbar('正文\n\n| 甲 | 乙 |\n| - | - |\n| 1 | 2 |\n', 700)
    cursorIn(editor, '正')
    await settle()
    const before = drawn()
    expect(tool('table')!.getAttribute('aria-label')).toBe('插入表格')
    cursorIn(editor, '1')
    await settle()
    expect(drawn()).toEqual(before)
    expect(tool('table')!.getAttribute('aria-label')).toBe('表格')
    await click(byLabel('表格'))
    expect(item('删除整个表格')).toBeTruthy()
  })

  it('has the table’s lines in "…" when the table tool has left the row', async () => {
    const { editor } = await toolbar('| 甲 | 乙 |\n| - | - |\n| 1 | 2 |\n', 500)
    cursorIn(editor, '1')
    await settle()
    expect(tool('table')).toBeNull()
    await click(byLabel('更多'))
    expect(item('删除整个表格')).toBeTruthy()
  })

  it('keeps the More button out of the clipped part when even the `+` does not fit', async () => {
    await toolbar('正文\n', 40)
    const more = byLabel('更多')
    const clip = byLabel('插入').closest('.overflow-hidden')!
    expect(clip.contains(more)).toBe(false)
  })

  it('does not ask whether a block can be inserted while those buttons are out of sight', async () => {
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

  it('asks about them while they are in the row', async () => {
    const { editor } = await toolbar('正文\n', WIDE)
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
    await toolbar('正文\n', 200)
    await click(byLabel('更多'))
    const pad = (el: HTMLElement) => el.className.split(/\s+/).filter((c) => /^pr-/.test(c))
    expect(pad(item('粗体'))).toEqual(pad(item('插入表格')))
    expect(pad(item('粗体'))).toEqual(['pr-8'])
  })
})

describe('tools that leave and come back move', () => {
  const plays: { el: Element; frames: Keyframe[]; ms: number }[] = []
  let still = false
  const had = Element.prototype.animate
  beforeEach(() => {
    plays.length = 0
    still = false
    exitGhostSwitch.off = false
    Element.prototype.animate = function (this: HTMLElement, frames, options) {
      plays.push({
        el: this,
        frames: frames as Keyframe[],
        ms: (options as KeyframeAnimationOptions).duration as number,
      })
      return { finished: new Promise(() => {}), cancel() {} } as unknown as Animation
    }
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: still && query.includes('reduced-motion'),
      addEventListener: () => {},
      removeEventListener: () => {},
    }))
  })
  afterEach(() => {
    Element.prototype.animate = had
    exitGhostSwitch.off = true
  })

  it('fade in and out in 150 to 250 ms, and not at all with reduced motion', async () => {
    // (jsdom has no sizes: a place in the window, so that what leaves counts as seen.)
    spies.push(
      vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(() => new DOMRect(0, 10, 32, 32)),
    )
    await toolbar('正文\n', WHOLE)
    plays.length = 0
    await resize(WHOLE - 1)
    const gone = plays.filter((p) => p.el.closest('[data-motion-ghost]'))
    expect(gone).toHaveLength(1)
    expect(gone[0].el.getAttribute('data-tool')).toBe('date')
    await resize(WHOLE)
    expect(plays.some((p) => p.el === tool('date'))).toBe(true)
    for (const p of plays) expect(p.ms >= 150 && p.ms <= 250, `${p.ms}`).toBe(true)
    still = true
    plays.length = 0
    await resize(600)
    await resize(WHOLE)
    expect(plays).toEqual([])
  })
})

describe('a menu of the bar with a keyboard on the screen', () => {
  // A press as a pointer makes it, with its count: a click without one is a key's, which focuses a line of the menu.
  const tap = (el: Element) =>
    act(async () => {
      const at = { bubbles: true, button: 0, detail: 1 }
      el.dispatchEvent(new PointerEvent('pointerdown', { ...at, pointerType: 'mouse', isPrimary: true }))
      el.dispatchEvent(new MouseEvent('mousedown', at))
      el.dispatchEvent(new PointerEvent('pointerup', { ...at, pointerType: 'mouse', isPrimary: true }))
      el.dispatchEvent(new MouseEvent('mouseup', at))
    })

  async function held(markdown: string, up: boolean) {
    rowWidth = 1000
    const editor = pageEditor(markdown)
    document.body.appendChild(editor.view.dom.parentElement!)
    await mount(editor, <EditorToolbar editor={editor} pickers={noPickers} held={up} />)
    editor.view.focus()
    await settle()
    return editor
  }

  it.each(['更多', '段落样式: 正文'])('%s leaves the focus, and so the keyboard, in the text', async (name) => {
    const editor = await held('正文\n', true)
    expect(document.activeElement).toBe(editor.view.dom)
    await tap(byLabel(name))
    await settle()
    await expect.poll(() => all('[role^="menuitem"]').length).toBeGreaterThan(3)
    await act(() => new Promise<void>((r) => setTimeout(r, 100)))
    expect(document.activeElement).toBe(editor.view.dom)
    expect(q('[role="menu"]')!.closest('[data-editor-bar]')).not.toBeNull()
  })

  it('takes the focus as ever without one', async () => {
    const editor = await held('正文\n', false)
    await tap(byLabel('更多'))
    await expect.poll(() => document.activeElement).not.toBe(editor.view.dom)
  })

  const menus = () => all('[role="menu"]').length

  it('a table’s menu closed by the tools moving to the keyboard does not open again when they are back', async () => {
    rowWidth = WIDE
    const editor = pageEditor('| 甲 | 乙 |\n| --- | --- |\n| 丙 | 丁 |\n')
    document.body.appendChild(editor.view.dom.parentElement!)
    let away!: (v: boolean) => void
    function Moving() {
      const [is, set] = useState(false)
      away = set
      return <EditorToolbar editor={editor} pickers={noPickers} held away={is} />
    }
    await mount(editor, <Moving />)
    editor.view.focus()
    editor.commands.setTextSelection(4)
    await settle()
    await tap(byLabel('表格'))
    await expect.poll(menus).toBe(1)
    await act(async () => away(true))
    await expect.poll(menus).toBe(0)
    await act(async () => away(false))
    await act(() => new Promise<void>((r) => setTimeout(r, 100)))
    expect(menus()).toBe(0)
  })

  it('the text style menu goes with its button, and stays closed when the button is back', async () => {
    await held('正文\n', true)
    await tap(byLabel('段落样式: 正文'))
    await expect.poll(menus).toBe(1)
    await resize(40)
    await expect.poll(menus).toBe(0)
    await resize(WIDE)
    await act(() => new Promise<void>((r) => setTimeout(r, 100)))
    expect(menus()).toBe(0)
  })
})

describe('the link button of the bar', () => {
  const box = () => document.querySelector('input[aria-label="修改网址"]')

  it('says that it opens a box and whether that is open, and closes it with a second press', async () => {
    const { editor } = await toolbar('一二三\n', WIDE)
    editor.commands.setTextSelection({ from: 1, to: 3 })
    await settle()
    const link = () => byLabel('链接…')
    expect(link().getAttribute('aria-haspopup')).toBe('dialog')
    expect(link().getAttribute('aria-expanded')).toBe('false')
    await click(link())
    await expect.poll(box).not.toBeNull()
    expect(link().getAttribute('aria-expanded')).toBe('true')
    await click(link())
    await expect.poll(box).toBeNull()
    expect(link().getAttribute('aria-expanded')).toBe('false')
  })

  it('has its box placed again when the button moves', async () => {
    const { editor } = await toolbar('一二三\n', WIDE)
    editor.commands.setTextSelection({ from: 1, to: 3 })
    await settle()
    await click(byLabel('链接…'))
    await expect.poll(box).not.toBeNull()
    await act(() => new Promise<void>((r) => setTimeout(r, 50)))
    const button = byLabel('链接…')
    let at = 100
    const asked: number[] = []
    button.getBoundingClientRect = () => {
      asked.push(at)
      return new DOMRect(at, 0, 32, 32)
    }
    await act(() => new Promise<void>((r) => setTimeout(r, 100)))
    at = 300
    asked.length = 0
    await act(() => new Promise<void>((r) => setTimeout(r, 100)))
    // Once to see that it moved, and again by the placing of the box.
    expect(asked.filter((x) => x === 300).length).toBeGreaterThan(1)
  })
})

describe('where the focus goes after a line of "…"', () => {
  it.each(['下移', '创建副本', '删除'])('%s: in the text', async (name) => {
    rowWidth = WIDE
    const editor = pageEditor('甲\n\n乙\n')
    document.body.appendChild(editor.view.dom.parentElement!)
    await mount(editor, <EditorToolbar editor={editor} pickers={noPickers} />)
    editor.view.focus()
    editor.commands.setTextSelection(1)
    await settle()
    await click(byLabel('更多'))
    await click(item(name))
    await act(() => new Promise<void>((r) => setTimeout(r, 100)))
    await expect.poll(() => document.activeElement).toBe(editor.view.dom)
  })
})

describe('the room between the tools', () => {
  it('is counted as it is drawn, which larger text makes more', async () => {
    const real = window.getComputedStyle.bind(window)
    const spy = vi.spyOn(window, 'getComputedStyle').mockImplementation((el, pseudo) => {
      const style = real(el, pseudo)
      if (el instanceof HTMLElement && el.hasAttribute('inert'))
        Object.defineProperty(style, 'columnGap', { value: '4px' })
      return style
    })
    spies.push(spy)
    // Enough for every tool with the usual 2 px, and a little over, but not with 4.
    await toolbar('正文\n', WHOLE + 10)
    expect(drawn().length).toBeLessThan(25)
  })
})
