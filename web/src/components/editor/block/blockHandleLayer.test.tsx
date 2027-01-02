// @vitest-environment jsdom
import { act } from 'react'
import { afterEach, beforeAll, describe, expect, it } from 'vitest'
import type { Editor } from '@tiptap/core'
import { undoDepth } from '@tiptap/pm/history'
import { installLastPointer } from '@/lib/lastPointer'
import { cleanup, click, cursorIn, markdownOf, mount, pageEditor, settle } from '../pageTestKit'
import { SlashMenu } from '../slash/SlashMenu'
import { slashOf } from '../slash/slashTrigger'
import { BLOCK_MIME, blockHandleOf } from './BlockHandle'
import { BlockHandleLayer } from './BlockHandleLayer'

// The handle beside a block and its menu, on a pointer that hovers. (jsdom has no layout: where things are is
// not looked at here, only what they do.)

// Whether the pointer hovers and is precise (a mouse); a test of a touch screen turns it off.
let fine = true
beforeAll(() => {
  window.matchMedia = ((query: string) => ({
    matches: fine,
    media: query,
    addEventListener() {},
    removeEventListener() {},
    addListener() {},
    removeListener() {},
    dispatchEvent: () => false,
    onchange: null,
  })) as typeof window.matchMedia
  document.elementFromPoint ??= () => null
})
afterEach(async () => {
  await cleanup()
  fine = true
})

const q = <T extends Element = HTMLElement>(sel: string) => document.querySelector<T>(sel)
const all = (sel: string) => Array.from(document.querySelectorAll<HTMLElement>(sel))
const grip = () => q('[aria-label="块菜单"]')
const plus = () => q('[aria-label="在下方添加"]')
const item = (label: string) => all('[role^="menuitem"]').find((el) => el.textContent?.includes(label))!
const frames = () =>
  act(() => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))))

async function page(markdown: string, bar = false) {
  const editor = pageEditor(markdown)
  const view = await mount(
    editor,
    <>
      <BlockHandleLayer editor={editor} bar={bar} />
      <SlashMenu editor={editor} env={{}} />
    </>,
  )
  return { editor, view }
}
// The pointer over the text that starts with `text`.
async function hover(editor: Editor, text: string) {
  let at = -1
  editor.state.doc.descendants((node, pos) => {
    if (at < 0 && node.isText && node.text!.includes(text)) at = pos
  })
  editor.view.posAtCoords = () => ({ pos: at + 1, inside: -1, affinity: 1 })
  await act(async () => void editor.view.dom.dispatchEvent(new MouseEvent('mousemove', { bubbles: true })))
  await frames()
}

describe('the handle', () => {
  it('fades in once: from one block to the next it is the same element', async () => {
    const { editor, view } = await page('甲\n\n乙\n')
    await hover(editor, '甲')
    const layer = grip()!.closest('.pb-fade')
    expect(layer).not.toBeNull()
    await hover(editor, '乙')
    expect(grip()!.closest('.pb-fade')).toBe(layer)
    await view.unmount()
  })

  it('scrolls with the text: it lies in the same box, and its place does not change', async () => {
    const { editor, view } = await page('甲\n\n乙\n')
    let scrolled = 0
    const real = Element.prototype.getBoundingClientRect
    Element.prototype.getBoundingClientRect = () => new DOMRect(100, 300 - scrolled, 500, 24)
    try {
      await hover(editor, '乙')
      const layer = grip()!.closest<HTMLElement>('.pb-fade')!
      expect(layer.parentElement!.contains(editor.view.dom)).toBe(true)
      expect(layer.className).not.toMatch(/\bfixed\b/)
      const { top, left } = grip()!.parentElement!.style
      expect(top).toBe('0px')
      scrolled = 120
      await act(async () => void window.dispatchEvent(new Event('scroll')))
      await frames()
      expect([grip()!.parentElement!.style.top, grip()!.parentElement!.style.left]).toEqual([top, left])
    } finally {
      Element.prototype.getBoundingClientRect = real
    }
    await view.unmount()
  })

  it('shows a + and a grip beside the block under the pointer, and goes when the pointer leaves', async () => {
    const { editor, view } = await page('甲\n\n乙\n')
    expect(grip()).toBeNull()
    await hover(editor, '乙')
    expect(grip()).not.toBeNull()
    expect(plus()).not.toBeNull()
    expect(grip()!.getAttribute('draggable')).toBe('true')
    expect(grip()!.getAttribute('tabindex')).toBe('-1')
    expect(plus()!.getAttribute('tabindex')).toBe('-1')
    await act(async () => void editor.view.dom.dispatchEvent(new MouseEvent('mouseleave')))
    await act(() => new Promise((r) => setTimeout(r, 350)))
    expect(grip()).toBeNull()
    await view.unmount()
  })

  it('stays when the pointer jumps from the text straight onto it', async () => {
    const { editor, view } = await page('甲\n\n乙\n')
    await hover(editor, '乙')
    const handle = grip()!.closest<HTMLElement>('[role="group"]')!
    // The order a browser has: `mouseout` (where React gets its enter from) comes before `mouseleave`.
    await act(async () => {
      editor.view.dom.dispatchEvent(new MouseEvent('mouseout', { bubbles: true, relatedTarget: handle }))
      editor.view.dom.dispatchEvent(new MouseEvent('mouseleave', { relatedTarget: grip() }))
    })
    await act(() => new Promise((r) => setTimeout(r, 350)))
    expect(grip()).not.toBeNull()
    // It still goes when the pointer leaves it for somewhere else.
    await act(
      async () =>
        void handle.dispatchEvent(new MouseEvent('mouseout', { bubbles: true, relatedTarget: document.body })),
    )
    await act(() => new Promise((r) => setTimeout(r, 350)))
    expect(grip()).toBeNull()
    await view.unmount()
  })

  it('comes with the mouse of a touch screen, and goes with a finger', async () => {
    fine = false
    const real = window.matchMedia
    window.matchMedia = ((query: string) => ({
      ...real(query),
      matches: query === '(hover: none) and (any-hover: hover)',
    })) as typeof window.matchMedia
    const remove = installLastPointer()
    const point = (type: string, pointerType: string) =>
      act(async () => void document.body.dispatchEvent(new PointerEvent(type, { pointerType, bubbles: true })))
    try {
      const { editor, view } = await page('甲\n\n乙\n')
      // The mousemove a browser makes of a tap.
      await point('pointerdown', 'touch')
      await hover(editor, '乙')
      expect(grip()).toBeNull()
      await point('pointermove', 'mouse')
      await hover(editor, '乙')
      expect(plus()).not.toBeNull()
      expect(grip()!.getAttribute('draggable')).toBe('true')
      // The tap area of the one would lie over the other.
      for (const b of [plus()!, grip()!]) expect(b.hasAttribute('data-touch-free')).toBe(true)
      // A finger on the open menu: what the menu hangs on does not move under it.
      await click(grip()!)
      await point('pointerdown', 'touch')
      await frames()
      expect(plus()).not.toBeNull()
      await act(
        async () =>
          void document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })),
      )
      await frames()
      await point('pointerdown', 'touch')
      await frames()
      expect(grip()).toBeNull()
      await hover(editor, '甲')
      expect(grip()).toBeNull()
      await view.unmount()
    } finally {
      remove()
      window.matchMedia = real
    }
  })

  // The test's page has no margin: the handle would lie over the box.
  it.each([true, false])('leaves the box of a to-do free for a mouse on a touch screen (%s)', async (touch) => {
    fine = !touch
    const real = window.matchMedia
    window.matchMedia = ((query: string) => ({
      ...real(query),
      matches: touch ? query === '(hover: none) and (any-hover: hover)' : real(query).matches,
    })) as typeof window.matchMedia
    const remove = installLastPointer()
    try {
      const { editor, view } = await page('甲\n\n- [ ] 乙\n')
      await act(
        async () =>
          void document.body.dispatchEvent(new PointerEvent('pointermove', { pointerType: 'mouse', bubbles: true })),
      )
      await hover(editor, '乙')
      expect(grip() === null).toBe(touch)
      await hover(editor, '甲')
      expect(grip()).not.toBeNull()
      await view.unmount()
    } finally {
      remove()
      window.matchMedia = real
    }
  })

  it('is placed by the toolbar of its own editor, not by another toolbar on the page', async () => {
    // Another toolbar, as low as the whole page: by it, every block would be hidden under it.
    const other = document.createElement('div')
    other.setAttribute('role', 'toolbar')
    other.getBoundingClientRect = () => new DOMRect(0, 0, 100, 10000)
    document.body.prepend(other)
    try {
      const { editor, view } = await page('甲\n\n乙\n')
      await hover(editor, '乙')
      expect(grip()).not.toBeNull()
      await view.unmount()
    } finally {
      other.remove()
    }
  })

  it('is not there for a footnote, nor for a page that cannot be written', async () => {
    const { editor, view } = await page('甲[^1]\n\n[^1]: 注\n')
    await hover(editor, '注')
    expect(grip()).toBeNull()
    await hover(editor, '甲')
    expect(grip()).not.toBeNull()
    editor.setEditable(false)
    await hover(editor, '甲')
    expect(grip()).toBeNull()
    await view.unmount()
  })
})

describe('the + button', () => {
  const escape = (editor: Editor) =>
    act(async () => {
      editor.view.dom.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
      await Promise.resolve()
    })

  it('opens the menu in a new paragraph below the block, and writes nothing in it', async () => {
    const { editor, view } = await page('甲\n\n乙\n')
    await hover(editor, '甲')
    await click(plus()!)
    expect(editor.state.doc.childCount).toBe(3)
    expect(editor.state.doc.child(1).textContent).toBe('')
    expect(editor.state.selection.$from.index(0)).toBe(1)
    expect(slashOf(editor).trigger).toMatchObject({ origin: 'button', query: '' })
    // Closed with nothing typed, all is as it was, and there is nothing to undo.
    await escape(editor)
    expect(editor.state.doc.childCount).toBe(2)
    expect(undoDepth(editor.state)).toBe(0)
    await view.unmount()
  })

  it('adds an empty item below an item of a list', async () => {
    const { editor, view } = await page('- a\n- b\n')
    await hover(editor, 'a')
    await click(plus()!)
    expect(editor.state.doc.child(0).childCount).toBe(3)
    expect(slashOf(editor).trigger).toMatchObject({ origin: 'button' })
    // Closed with nothing typed, the item it added goes again.
    await escape(editor)
    expect(markdownOf(editor)).toBe('- a\n- b\n')
    await view.unmount()
  })

  it('opens it in an empty paragraph instead of adding another, which stays when it is closed', async () => {
    const { editor, view } = await page('甲\n')
    editor.commands.insertContentAt(editor.state.doc.content.size, { type: 'paragraph' })
    await hover(editor, '甲')
    editor.view.posAtCoords = () => ({ pos: editor.state.doc.content.size - 1, inside: -1, affinity: 1 })
    await act(async () => void editor.view.dom.dispatchEvent(new MouseEvent('mousemove', { bubbles: true })))
    await frames()
    await click(plus()!)
    expect(editor.state.doc.childCount).toBe(2)
    expect(slashOf(editor).trigger).toMatchObject({ origin: 'button', query: '' })
    await escape(editor)
    expect(editor.state.doc.childCount).toBe(2)
    await view.unmount()
  })
})

describe('the block menu', () => {
  it('opens on the grip with what can be done, and the moves are off at the edges', async () => {
    const { editor, view } = await page('甲\n\n乙\n')
    await hover(editor, '甲')
    await click(grip()!)
    await settle()
    const labels = all('[role^="menuitem"]').map((el) => el.textContent)
    expect(labels).toEqual([
      '转换为',
      '创建副本',
      expect.stringContaining('上移'),
      expect.stringContaining('下移'),
      '删除',
    ])
    expect(item('上移').getAttribute('aria-disabled')).toBe('true')
    expect(item('下移').getAttribute('aria-disabled')).toBeNull()
    expect(item('下移').textContent).toMatch(/(Ctrl\+Shift\+↓|⌘⇧↓)/)
    await view.unmount()
  })

  it('moves, copies and deletes the block, each as one step of Undo, and says so', async () => {
    const { editor, view } = await page('甲\n\n乙\n')
    await hover(editor, '甲')
    await click(grip()!)
    await click(item('下移'))
    expect(markdownOf(editor)).toBe('乙\n\n甲\n')
    expect(blockHandleOf(editor).state.message).toContain('已下移')
    await hover(editor, '乙')
    await click(grip()!)
    await click(item('创建副本'))
    expect(markdownOf(editor)).toBe('乙\n\n乙\n\n甲\n')
    await hover(editor, '甲')
    await click(grip()!)
    await click(item('删除'))
    expect(markdownOf(editor)).toBe('乙\n\n乙\n')
    editor.commands.undo()
    expect(markdownOf(editor)).toBe('乙\n\n乙\n\n甲\n')
    await view.unmount()
  })

  it('turns the block into something else, without offering what it already is', async () => {
    const { editor, view } = await page('# 标题\n')
    await hover(editor, '标题')
    await click(grip()!)
    // A sub menu opens on the arrow that points to it.
    const sub = item('转换为')
    await act(async () => {
      sub.focus()
      sub.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }))
    })
    await expect.poll(() => all('[role^="menuitem"]').some((el) => el.textContent === '标题 2')).toBe(true)
    const labels = all('[role^="menuitem"]').map((el) => el.textContent)
    expect(labels).toContain('标题 2')
    expect(labels).toContain('正文')
    expect(labels).not.toContain('标题 1')
    await click(item('标题 2'))
    expect(markdownOf(editor)).toBe('## 标题\n')
    await view.unmount()
  })

  it('turns a callout into another kind or a quote', async () => {
    const { editor, view } = await page('> [!NOTE]\n> 甲\n')
    await hover(editor, '甲')
    await click(grip()!)
    const sub = item('转换为')
    await act(async () => {
      sub.focus()
      sub.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }))
    })
    await expect.poll(() => all('[role^="menuitem"]').some((el) => el.textContent === '警告')).toBe(true)
    const labels = all('[role^="menuitem"]').map((el) => el.textContent)
    expect(labels).toContain('引用')
    expect(labels).not.toContain('说明')
    expect(labels).not.toContain('标题 1')
    await click(item('警告'))
    expect(markdownOf(editor)).toBe('> [!WARNING]\n> 甲\n')
    await view.unmount()
  })

  it('has no "turn into" for a table, and none of the moves a table cannot make', async () => {
    const { editor, view } = await page('| 甲 | 乙 |\n| - | - |\n| 1 | 2 |\n')
    await hover(editor, '1')
    await click(grip()!)
    await settle()
    expect(all('[role^="menuitem"]').map((el) => el.textContent)).not.toContain('转换为')
    await view.unmount()
  })

  it('opens with Mod-/ for the block with the cursor, and closes with Escape', async () => {
    const { editor, view } = await page('甲\n\n乙\n')
    cursorIn(editor, '乙')
    // A hover is needed first for where the handle is; the keyboard route brings the handle itself.
    await act(
      async () =>
        void editor.view.dom.dispatchEvent(new KeyboardEvent('keydown', { key: '/', ctrlKey: true, bubbles: true })),
    )
    await frames()
    await settle()
    expect(all('[role^="menuitem"]').length).toBeGreaterThan(0)
    await act(
      async () =>
        void document.activeElement?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })),
    )
    await expect.poll(() => all('[role^="menuitem"]').length).toBe(0)
    expect(blockHandleOf(editor).state.menu).toBeNull()
    await view.unmount()
  })
})

describe('the block menu without a mouse', () => {
  const modSlash = (editor: Editor) =>
    act(
      async () =>
        void editor.view.dom.dispatchEvent(new KeyboardEvent('keydown', { key: '/', ctrlKey: true, bubbles: true })),
    )

  it('opens with Mod-/ on a touch screen with a keyboard, with no handle drawn, and acts on the block', async () => {
    fine = false
    const { editor, view } = await page('甲\n\n乙\n')
    await hover(editor, '甲')
    expect(grip()).toBeNull()
    expect(plus()).toBeNull()
    cursorIn(editor, '乙')
    await modSlash(editor)
    await frames()
    await settle()
    expect(all('[role^="menuitem"]').length).toBeGreaterThan(0)
    await click(item('上移'))
    expect(markdownOf(editor)).toBe('乙\n\n甲\n')
    await expect.poll(() => all('[role^="menuitem"]').length).toBe(0)
    expect(blockHandleOf(editor).state.menu).toBeNull()
    await view.unmount()
  })

  it('is left to the bar when the on-screen keyboard is up', async () => {
    fine = false
    const { editor, view } = await page('甲\n\n乙\n', true)
    cursorIn(editor, '乙')
    await modSlash(editor)
    await frames()
    await settle()
    expect(blockHandleOf(editor).state.menu).toBe('keyboard')
    expect(all('[role^="menuitem"]')).toEqual([])
    await view.unmount()
  })
})

describe('dragging by the grip', () => {
  it('carries the block under a type of its own only, never as text another field would take', async () => {
    const { editor, view } = await page('甲\n\n- 乙\n')
    await hover(editor, '乙')
    const set: Record<string, string> = {}
    const event = new Event('dragstart', { bubbles: true, cancelable: true })
    Object.defineProperty(event, 'dataTransfer', {
      value: { setData: (k: string, v: string) => (set[k] = v), effectAllowed: '' },
    })
    await act(async () => void grip()!.dispatchEvent(event))
    expect(set['text/plain']).toBeUndefined()
    expect(Object.keys(set)).toEqual([BLOCK_MIME])
    await view.unmount()
  })
})

// The pointer crossing a list's markers on its way to the grip: there ProseMirror's place is between two items of the
// list (in the list itself), and the node it is inside is the item whose marker it is.
async function hoverMarker(editor: Editor, text: string) {
  let item = -1
  editor.state.doc.descendants((node, pos) => {
    if (item < 0 && node.type.name.endsWith('tem') && node.textContent.startsWith(text)) item = pos
  })
  editor.view.posAtCoords = () => ({ pos: item, inside: item, affinity: 1 })
  await act(async () => void editor.view.dom.dispatchEvent(new MouseEvent('mousemove', { bubbles: true })))
  await frames()
}
async function dragGrip() {
  const event = new Event('dragstart', { bubbles: true, cancelable: true })
  Object.defineProperty(event, 'dataTransfer', { value: { setData() {}, effectAllowed: '' } })
  await act(async () => void grip()!.dispatchEvent(event))
}

describe('dragging an item of a list', () => {
  it.each([
    ['a numbered list', '段\n\n1. 一\n2. 二\n3. 三\n'],
    ['a numbered list that starts at 3', '段\n\n3. 一\n4. 二\n5. 三\n'],
    ['a bulleted list', '段\n\n- 一\n- 二\n- 三\n'],
    ['a task list', '段\n\n- [ ] 一\n- [x] 二\n- [ ] 三\n'],
    ['a list inside an item', '段\n\n- 甲\n  1. 一\n  2. 二\n  3. 三\n'],
  ])('in %s drags the item whose marker the pointer crossed, not the whole list', async (_, markdown) => {
    const { editor, view } = await page(markdown)
    await hover(editor, '三')
    await hoverMarker(editor, '三')
    await dragGrip()
    expect(document.querySelector('.pb-block-dragging')?.tagName).toBe('LI')
    expect(document.querySelector('.pb-block-dragging p')?.textContent).toBe('三')
    await view.unmount()
  })
})
