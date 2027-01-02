// @vitest-environment jsdom
import { act } from 'react'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { docToMarkdown, type DocJSON } from '@/markdown'
import { typeText } from '@/markdown/testTyping'
import { exitGhostSwitch } from '@/components/ui/exitGhost'
import { click, settle } from '@/testing/harness'
import { closeEditorPage, editorOf, installPageShims, openEditorPage } from './editorPageKit'
import { blockHandleOf } from './block/BlockHandle'
import { SHELL_ATTR } from './keyboardShell'
import { slashOf } from './slash/slashTrigger'
import { SWIPED } from './editTools'

// The bar above a phone's keyboard, the page's shell it is the last row of, and the list above it. jsdom has no
// keyboard, no visual viewport and no layout: the viewport is stood in for by an object the tests change, and what
// is measured is stood in for where a test needs it. Real scrolling cannot be seen here; what can is that nothing is
// placed by script on a scroll.

beforeAll(installPageShims)
let scrollY = 0
const scrollTo = vi.fn((_x: number, y: number) => void (scrollY = y))
beforeEach(() => {
  localStorage.clear()
  scrollY = 0
  scrollTo.mockClear()
  window.scrollTo = scrollTo as unknown as typeof window.scrollTo
  Object.defineProperty(window, 'scrollY', { get: () => scrollY, configurable: true })
})
afterEach(async () => {
  await closeEditorPage()
  Reflect.deleteProperty(window, 'visualViewport')
})

interface FakeViewport {
  height: number
  width: number
  offsetTop: number
  readonly pageTop: number
  offsetLeft: number
  scale: number
}
// A window 375 wide and `window` tall, of which the keyboard leaves `height`. Lower than 600, it has the bar above
// the keyboard at any width.
function viewport(height: number, window_ = 590) {
  const listeners = { resize: new Set<() => void>(), scroll: new Set<() => void>() }
  type Kind = keyof typeof listeners
  const vv: FakeViewport & {
    addEventListener: (t: Kind, f: () => void) => void
    removeEventListener: (t: Kind, f: () => void) => void
  } = {
    height,
    width: 375,
    offsetTop: 0,
    get pageTop() {
      return window.scrollY + this.offsetTop
    },
    offsetLeft: 0,
    scale: 1,
    addEventListener: (t, f) => void listeners[t].add(f),
    removeEventListener: (t, f) => void listeners[t].delete(f),
  }
  Object.defineProperty(window, 'visualViewport', { value: vv, configurable: true })
  let tall = window_
  Object.defineProperty(window, 'innerHeight', { get: () => tall, configurable: true })
  Object.defineProperty(document.documentElement, 'clientHeight', { get: () => tall, configurable: true })
  const fire = (kind: Kind, patch: Partial<FakeViewport>) =>
    act(async () => {
      Object.assign(vv, patch)
      listeners[kind].forEach((f) => f())
    })
  return {
    vv,
    resize: (patch: Partial<FakeViewport>) => fire('resize', patch),
    scroll: (patch: Partial<FakeViewport>) => fire('scroll', patch),
    // The window itself changes its height (turned, folded, split), with the keyboard up over it.
    window: (next: number) =>
      act(async () => {
        tall = next
        window.dispatchEvent(new Event('resize'))
      }),
  }
}

// The names of the tools' tiles, in the shared order.
const ORDER = [
  '行内代码',
  '链接…',
  '减少缩进',
  '增加缩进',
  '插入表格',
  '图片…',
  '图片链接…',
  '分割线',
  '链接到页面…',
  '附件…',
  '行内公式',
  '公式块',
  '脚注',
  '今天的日期',
  '清除格式',
]
const q = <T extends Element = HTMLElement>(sel: string) => document.querySelector<T>(sel)
const bar = () => q('[role="toolbar"][aria-label="编辑工具"]')
const topToolbar = () => q('[role="toolbar"][aria-label="格式"]')
const byLabel = (label: string) => bar()!.querySelector<HTMLButtonElement>(`[aria-label="${label}"]`)!
const labels = () => [...bar()!.querySelectorAll('button')].map((b) => b.getAttribute('aria-label'))
const shell = () => q(`[${SHELL_ATTR}]`)
const scroller = () => q('[data-keyboard-scroller]')!
const list = () => q('[data-keyboard-list]')
const listShown = () => !!list() && !list()!.classList.contains('hidden')
const turnRow = (label: string) =>
  [...list()!.querySelectorAll<HTMLButtonElement>('[aria-label="转换为"] button')].find((b) => b.textContent === label)!
const outlined = () => q('.pb-block-active')
const inBlockMode = () => listShown() && !!list()!.querySelector('[role="group"][aria-label="块的操作"]')
const sheetButton = (label: string) =>
  [...list()!.querySelectorAll<HTMLButtonElement>('button')].find(
    (b) => b.textContent === label || b.getAttribute('aria-label') === label,
  )!
const scrim = () => q('[data-keyboard-scrim]')
const markdown = () => docToMarkdown(editorOf().getJSON() as DocJSON).trim()
const focusEditor = () => act(async () => void editorOf().commands.focus('end'))
// The focus a tap gives a button: the press first, then the browser's own focus.
function tapFocus(el: HTMLElement) {
  el.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, cancelable: true }))
  el.focus()
}
const tick = () => act(() => new Promise<void>((r) => setTimeout(r, 10)))
const frame = () => act(() => new Promise<void>((r) => requestAnimationFrame(() => r())))
const root = document.documentElement

async function up(md: string) {
  const v = viewport(400)
  await openEditorPage(md)
  await focusEditor()
  await settle(() => bar() !== null, 'the bar')
  // The look for the cursor the bar takes as it comes up is over before a test stands in for what is measured.
  await frame()
  // The bar has come up, and the page is laid out for good.
  await settle(() => !q('[data-moving]'), 'the movement over')
  return v
}
const selectIn = (n: number, offset = 2) =>
  act(async () => {
    const doc = editorOf().state.doc
    let pos = 0
    for (let i = 0; i < n; i++) pos += doc.child(i).nodeSize
    editorOf().commands.setTextSelection(pos + offset)
  })

describe('when the bar is up', () => {
  it('is not, while the keyboard is down, or for someone who cannot write', async () => {
    viewport(800)
    await openEditorPage('正文')
    await focusEditor()
    await tick()
    expect(bar()).toBeNull()
    expect(shell()).toBeNull()
    expect(topToolbar()).not.toBeNull()
    await closeEditorPage()
    viewport(400)
    await openEditorPage('正文', 'viewer')
    await focusEditor()
    await tick()
    expect(bar()).toBeNull()
    expect(shell()).toBeNull()
  })

  it('is not when the page is zoomed in with two fingers, which also makes the visible part smaller', async () => {
    const { resize } = viewport(800)
    await openEditorPage('正文')
    await focusEditor()
    await resize({ height: 400, scale: 2 })
    await tick()
    expect(bar()).toBeNull()
    expect(shell()).toBeNull()
  })

  it('is the last row of the page shell, which is as tall as what the keyboard leaves; the page scrolls inside', async () => {
    const { resize } = viewport(400)
    await openEditorPage('正文')
    expect(bar()).toBeNull()
    await focusEditor()
    await settle(() => bar() !== null, 'the bar')
    const s = shell()!
    expect(s).not.toBeNull()
    expect(root.hasAttribute(SHELL_ATTR)).toBe(true)
    expect(root.style.getPropertyValue('--vvh')).toBe('400px')
    // The page and its top bar are in the shell, the page in the scroller, the bar after it, in the flow.
    expect(s.contains(scroller())).toBe(true)
    expect(scroller().contains(editorOf().view.dom)).toBe(true)
    expect(s.lastElementChild!.contains(bar())).toBe(true)
    expect(scroller().contains(bar())).toBe(false)
    for (const el of [bar()!, ...bar()!.querySelectorAll<HTMLElement>('*')]) {
      expect(el.style.top).toBe('')
      expect(el.style.transform).toBe('')
    }
    // The keyboard getting taller (another keyboard, the phone turned): only the height is written.
    await resize({ height: 300 })
    expect(root.style.getPropertyValue('--vvh')).toBe('300px')
    await resize({ height: 800 })
    await settle(() => bar() === null, 'the bar gone')
    expect(shell()).toBeNull()
    expect(root.hasAttribute(SHELL_ATTR)).toBe(false)
    expect(root.style.getPropertyValue('--vvh')).toBe('')
  })

  it('writes nothing to the page while it scrolls, except putting back a pan of the document', async () => {
    const { scroll } = await up('甲\n\n乙\n')
    scrollTo.mockClear()
    const watched = [shell()!, root, ...shell()!.lastElementChild!.querySelectorAll<HTMLElement>('*')]
    const before = watched.map((el) => el.getAttribute('style'))
    const changes: MutationRecord[] = []
    const watch = new MutationObserver((r) => changes.push(...r))
    watch.observe(shell()!.lastElementChild!, { attributes: true, subtree: true, childList: true })
    watch.observe(root, { attributes: true })
    watch.observe(shell()!, { attributes: true })
    for (let i = 1; i <= 10; i++) await scroll({ offsetTop: 0 })
    await frame()
    expect(scrollTo).not.toHaveBeenCalled()
    // iOS panned the document to show the cursor: it is put back, and that is all.
    await scroll({ offsetTop: 120 })
    expect(scrollTo).toHaveBeenCalledTimes(1)
    expect(scrollTo).toHaveBeenLastCalledWith(0, 0)
    await frame()
    changes.push(...watch.takeRecords())
    watch.disconnect()
    expect(changes).toEqual([])
    expect(watched.map((el) => el.getAttribute('style'))).toEqual(before)
  })

  it('keeps what is on the screen where it was when the shell comes and goes', async () => {
    const v = viewport(400)
    await openEditorPage('甲\n\n乙\n')
    await tick()
    expect(shell()).toBeNull()
    // The document is scrolled 500 down; the page's scroller starts 56 under the top of the shell.
    scrollY = 500
    const el = scroller()
    let top = 0
    Object.defineProperty(el, 'scrollTop', { get: () => top, set: (n: number) => void (top = n), configurable: true })
    el.getBoundingClientRect = () =>
      (shell() ? new DOMRect(0, 56, 375, 296) : new DOMRect(0, 56 - scrollY, 375, 2000)) as DOMRect
    // The line with the cursor is in view: nothing else moves the scroller.
    editorOf().view.coordsAtPos = () => ({ left: 0, right: 0, top: 100, bottom: 120 })
    await focusEditor()
    await settle(() => bar() !== null, 'the bar')
    await frame()
    expect(scrollTo).toHaveBeenCalledWith(0, 0)
    expect(top).toBe(500)
    // Scrolled on in the shell, then the keyboard goes: the document is scrolled to the same place.
    top = 700
    await v.resize({ height: 800 })
    await settle(() => shell() === null, 'the shell gone')
    expect(scrollTo).toHaveBeenLastCalledWith(0, 700)
  })

  it('is let go of when the editor loses the focus and when the page is left', async () => {
    await up('正文')
    expect(shell()).not.toBeNull()
    await act(async () => void editorOf().commands.blur())
    await settle(() => bar() === null, 'the bar gone')
    expect(shell()).toBeNull()
    expect(root.hasAttribute(SHELL_ATTR)).toBe(false)
    await focusEditor()
    await settle(() => bar() !== null, 'the bar again')
    expect(root.hasAttribute(SHELL_ATTR)).toBe(true)
    await closeEditorPage()
    expect(root.hasAttribute(SHELL_ATTR)).toBe(false)
    expect(root.style.getPropertyValue('--vvh')).toBe('')
  })

  describe('with motion', () => {
    const had = Element.prototype.animate
    beforeEach(() => {
      exitGhostSwitch.off = false
      Element.prototype.animate = function () {
        return { cancel() {}, effect: { target: this } } as unknown as Animation
      }
      Element.prototype.scrollTo = () => {}
    })
    afterEach(() => {
      exitGhostSwitch.off = true
      Element.prototype.animate = had
      Reflect.deleteProperty(Element.prototype, 'scrollTo')
    })
    const ghosts = () => document.querySelectorAll('body > [inert]').length

    it('goes down behind the keyboard as another field takes the focus, and with the keyboard as nothing does', async () => {
      const { resize } = await up('正文')
      const row = bar()!
      row.getBoundingClientRect = () => new DOMRect(0, 352, 375, 48)
      const before = ghosts()
      await act(async () => q<HTMLTextAreaElement>('.pb-title')!.focus())
      await settle(() => bar() === null, 'the bar gone')
      expect(ghosts()).toBe(before + 1)
      await focusEditor()
      await settle(() => bar() !== null, 'the bar again')
      // The page itself: the bar stays until the keyboard is down, and leaves no picture then.
      const now = ghosts()
      const main = q('main[tabindex="-1"]') ?? document.body.appendChild(document.createElement('main'))
      main.tabIndex = -1
      await act(async () => main.focus())
      await tick()
      expect(bar()).not.toBeNull()
      await resize({ height: 590 })
      expect(bar()).not.toBeNull()
      await settle(() => bar() === null, 'the bar gone with the keyboard')
      expect(ghosts()).toBe(now)
    })
  })

  it('stays where the app goes to the background: the editor hears that it lost the focus, and still has it', async () => {
    await up('正文')
    const at = document.activeElement!
    const { height } = window.visualViewport!
    at.dispatchEvent(new FocusEvent('blur'))
    at.dispatchEvent(new FocusEvent('focusout', { bubbles: true }))
    await act(() => new Promise<void>((r) => setTimeout(r, 600)))
    expect(document.activeElement).toBe(at)
    expect(bar()).not.toBeNull()
    expect(shell()).not.toBeNull()
    expect(root.style.getPropertyValue('--vvh')).toBe(`${height}px`)
  })

  // At any width: a tablet or a phone on its side has too little height left for two rows of tools.
  // Out of sight, and not out of the flow: the text under it would jump as the keyboard comes and goes.
  it('takes the toolbar at the top of the page out of sight while it is there, but not its room', async () => {
    const { resize } = viewport(400)
    await openEditorPage('正文')
    const wrapper = () => topToolbar()!.closest('.sticky')!
    // (The stylesheet slides and fades it out with the keyboard: index.css.)
    const away = () => wrapper().hasAttribute('data-away')
    expect(away()).toBe(false)
    await focusEditor()
    await settle(() => bar() !== null, 'the bar')
    expect(away()).toBe(true)
    expect(wrapper().classList.contains('hidden')).toBe(false)
    await resize({ height: 800 })
    await settle(() => !away(), 'the toolbar again')
    expect(bar()).toBeNull()
  })

  it('stays, with the page as it is laid out, while the phone is turned', async () => {
    const { resize } = await up('正文')
    const first = bar()
    const changes: boolean[] = []
    const watch = new MutationObserver(() => changes.push(root.hasAttribute(SHELL_ATTR)))
    watch.observe(root, { attributes: true, attributeFilter: [SHELL_ATTR] })
    await resize({ height: 800 })
    await tick()
    await resize({ width: 800, height: 375 })
    await tick()
    expect(root.style.getPropertyValue('--vvh')).toBe('375px')
    await resize({ height: 180 })
    await tick()
    watch.disconnect()
    expect(changes).toEqual([])
    expect(bar()).toBe(first)
    expect(root.style.getPropertyValue('--vvh')).toBe('180px')
  })

  it('keeps out of the strips a phone on its side has at its left and right, the sheet too', async () => {
    await up('正文')
    for (const el of [bar()!, list()!]) {
      expect(el.className).toContain('var(--safe-left)')
      expect(el.className).toContain('var(--safe-right)')
    }
  })

  it('has targets of 44px, and presses on it do not take the focus from the text', async () => {
    await up('正文')
    const buttons = [...bar()!.querySelectorAll('button')]
    expect(labels()).toEqual([
      '插入',
      '粗体',
      '斜体',
      '删除线',
      '行内代码',
      '链接',
      '减少缩进',
      '增加缩进',
      '上移',
      '下移',
      '撤销',
      '重做',
      '清除格式',
      '这一块的操作',
      '收起键盘',
    ])
    // More and Done are at the end, outside the part that is swiped.
    expect(byLabel('这一块的操作').parentElement).toBe(byLabel('收起键盘').parentElement)
    expect(byLabel('这一块的操作').parentElement!.contains(byLabel('插入'))).toBe(false)
    for (const b of buttons) expect(b.className, b.getAttribute('aria-label')!).toContain('size-11')
    // (One that is off, the link with nothing selected, does not get the press: the row behind it does, below.)
    for (const b of buttons.filter((b) => !b.disabled)) {
      const down = new MouseEvent('mousedown', { bubbles: true, cancelable: true })
      b.dispatchEvent(down)
      expect(down.defaultPrevented, b.getAttribute('aria-label')!).toBe(true)
    }
  })

  it('keeps the focus in the text when a gray button is pressed, in the bar and in its sheet', async () => {
    await up('正文')
    // A disabled button lets the press through (`pointer-events: none`), so it lands on what is behind the button.
    const pressed = (el: Element) => {
      const down = new MouseEvent('mousedown', { bubbles: true, cancelable: true })
      el.dispatchEvent(down)
      return down.defaultPrevented
    }
    expect(byLabel('链接').disabled).toBe(true)
    expect(pressed(byLabel('链接').parentElement!)).toBe(true)
    expect(pressed(bar()!)).toBe(true)
    await click(byLabel('这一块的操作'))
    expect(inBlockMode()).toBe(true)
    expect(pressed(list()!)).toBe(true)
    // A field that opens from the bar is a child of it only to React, and takes the focus.
    const field = document.createElement('input')
    list()!.append(field)
    expect(pressed(field)).toBe(false)
  })

  it('strikes text through and sets it as code, which nothing else does with the keyboard up', async () => {
    await up('正文')
    await act(async () => void editorOf().commands.selectAll())
    await tick()
    await click(byLabel('删除线'))
    expect(markdown()).toBe('~~正文~~')
    expect(byLabel('删除线').getAttribute('aria-pressed')).toBe('true')
    await click(byLabel('删除线'))
    await click(byLabel('行内代码'))
    expect(markdown()).toBe('`正文`')
    await click(byLabel('行内代码'))
    expect(markdown()).toBe('正文')
  })

  it('bold, italic, undo and redo work from it, and Done puts the keyboard away', async () => {
    await up('正文')
    await act(async () => void editorOf().commands.selectAll())
    await tick()
    await click(byLabel('粗体'))
    expect(markdown()).toBe('**正文**')
    await click(byLabel('撤销'))
    expect(markdown()).toBe('正文')
    await click(byLabel('重做'))
    expect(markdown()).toBe('**正文**')
    await click(byLabel('收起键盘'))
    await settle(() => !editorOf().isFocused, 'the keyboard put away')
    await tick()
    await settle(() => bar() === null, 'the bar gone')
  })

  it('focus that comes by the keyboard stays on a button of the bar, which can be reached that way', async () => {
    await up('甲\n')
    // Long after any press. (The clock only: faked timers would hold up the editor's own focus, which waits a frame.)
    const later = Date.now() + 60_000
    const now = vi.spyOn(Date, 'now').mockReturnValue(later)
    try {
      const button = byLabel('这一块的操作')
      await act(async () => button.focus())
      expect(document.activeElement).toBe(button)
    } finally {
      now.mockRestore()
    }
  })
})

describe('a window of 768 by 600 or more', () => {
  async function writing(height: number) {
    const v = viewport(height - 330, height)
    await openEditorPage('甲\n\n乙\n')
    await focusEditor()
    await settle(() => shell() !== null, 'the shell')
    await frame()
    return v
  }
  const strip = () => topToolbar()!.closest('.bar-strip')!
  const hidden = () => strip().hasAttribute('data-away')

  it('keeps the format bar at the top, in the shell, with nothing above the keyboard', async () => {
    await writing(800)
    expect(bar()).toBeNull()
    expect(root.style.getPropertyValue('--vvh')).toBe('470px')
    expect(shell()!.contains(topToolbar())).toBe(true)
    expect(hidden()).toBe(false)
  })

  it('has it above the keyboard at 599', async () => {
    await writing(599)
    await settle(() => bar() !== null, 'the bar')
    expect(hidden()).toBe(true)
  })

  it('goes from one to the other and back with the text, the cursor and the focus where they are', async () => {
    const v = await writing(800)
    // More than 120 px less than the lower window too, so the keyboard counts as up in both, however long it takes.
    await v.resize({ height: 400 })
    await selectIn(1)
    const dom = editorOf().view.dom
    const at = editorOf().state.selection.head
    let off = 0
    const watch = new MutationObserver(() => void (shell() === null && off++))
    watch.observe(document.body, { attributes: true, subtree: true })
    for (const height of [590, 800, 590, 800]) {
      await v.window(height)
      await tick()
      expect(bar() !== null, `${height}`).toBe(height < 600)
      expect(editorOf().view.dom).toBe(dom)
      expect(editorOf().state.selection.head).toBe(at)
      expect(document.activeElement).toBe(dom)
      expect(root.style.getPropertyValue('--vvh')).toBe('400px')
    }
    watch.disconnect()
    expect(off).toBe(0)
  })

  it('gives the focus to the text when the bar that had it goes', async () => {
    const v = await writing(590)
    await settle(() => bar() !== null, 'the bar')
    await act(async () => byLabel('粗体').focus())
    await v.window(800)
    await tick()
    expect(bar()).toBeNull()
    expect(document.activeElement).toBe(editorOf().view.dom)
    expect(shell()).not.toBeNull()
  })

  it('says what is not saved below the format bar, where the top bar has gone', async () => {
    const v = await writing(800)
    await v.resize({ height: 200 })
    await act(async () => void editorOf().commands.insertContent('丙'))
    await settle(() => document.querySelector('[data-slot="low-status"]') !== null, 'the mark')
    const mark = () => document.querySelector('[data-slot="low-status"]')!.className.split(' ')
    expect(bar()).toBeNull()
    expect(mark()).toContain('top-[calc(var(--app-top)+3.25rem)]')
    // With the bar above the keyboard there is nothing at the top to keep clear of.
    await v.window(590)
    await settle(() => bar() !== null, 'the bar')
    expect(mark()).toContain('top-[calc(var(--app-top)+0.25rem)]')
  })

  it('has no bubble over a selection while the keyboard is up, as the system’s menu comes up there', async () => {
    await writing(800)
    await act(async () => void editorOf().commands.selectAll())
    await act(() => new Promise<void>((r) => setTimeout(r, 400)))
    const bubble = [...document.querySelectorAll('[aria-label="删除线"]')].find((b) => !b.closest('[role="toolbar"]'))
    expect(bubble ?? null).toBeNull()
  })
})

describe('the bubble over a selection', () => {
  // The bubble's own button, not the one of a toolbar.
  const bubble = () =>
    [...document.querySelectorAll('[aria-label="删除线"]')].find((b) => !b.closest('[role="toolbar"]')) ?? null
  const selectAll = () => act(async () => void editorOf().commands.selectAll())
  const soon = () => act(() => new Promise<void>((r) => setTimeout(r, 400)))

  it('is not there while the bar is, and is when the keyboard goes with the text still selected', async () => {
    const { resize } = await up('正文')
    await selectAll()
    await soon()
    expect(bubble()).toBeNull()
    await resize({ height: 800 })
    await settle(() => bubble() !== null, 'the bubble')
    expect(bar()).toBeNull()
    // And goes when the keyboard comes.
    await resize({ height: 400 })
    await settle(() => bar() !== null, 'the bar')
    expect(bubble()).toBeNull()
  })

  it('is there with a hardware keyboard on a touch screen, and scrolls with the text', async () => {
    viewport(745)
    await openEditorPage('正文')
    await focusEditor()
    await selectAll()
    await settle(() => bubble() !== null, 'the bubble')
    expect(bar()).toBeNull()
    // It is placed in the box of the text, so nothing has to move it while the page scrolls, whatever scrolls.
    let el = bubble()!.parentElement!
    while (el.style.position !== 'absolute') el = el.parentElement!
    expect(el.parentElement).toBe(editorOf().view.dom.parentElement)
    expect(el.parentElement!.className.split(' ')).toContain('relative')
  })
})

describe("the block's actions", () => {
  it('offer the kinds of a callout in one, with its own on', async () => {
    await up('> [!TIP]\n> 甲\n\n乙\n')
    await selectIn(0)
    await tick()
    await click(byLabel('这一块的操作'))
    expect(sheetButton('提示').getAttribute('aria-pressed')).toBe('true')
    expect(sheetButton('警告').getAttribute('aria-pressed')).not.toBe('true')
    await click(sheetButton('警告'))
    expect(editorOf().getJSON().content![0]).toMatchObject({ type: 'blockquote', attrs: { alert: 'WARNING' } })
  })

  it('come up as a sheet over the bar from …, with the block outlined; its close button and a tap outside put it away', async () => {
    await up('甲\n\n乙\n\n丙\n')
    await selectIn(1)
    await tick()
    expect(listShown()).toBe(false)
    expect(scrim()).toBeNull()
    await click(byLabel('这一块的操作'))
    expect(inBlockMode()).toBe(true)
    expect(byLabel('这一块的操作').getAttribute('aria-expanded')).toBe('true')
    // Over the bar, from the bottom, as tall as what is in it and never all of what is in view.
    expect(list()!.nextElementSibling).toBe(bar())
    expect(list()!.className).toContain('absolute')
    expect(list()!.className).toContain('bottom-0')
    expect(list()!.className).toContain('pb-rise')
    expect(list()!.className).toContain('max-h-[calc(var(--vvh,100dvh)-max(3.5rem,var(--safe-top)+0.5rem))]')
    expect(list()!.style.height).toBe('')
    expect(list()!.className).not.toMatch(/(^|\s)h-/)
    expect([...list()!.querySelectorAll('button')].map((b) => b.getAttribute('aria-label') ?? b.textContent)).toEqual([
      '返回编辑工具',
      '创建副本',
      '删除',
      // (Not what it already is.)
      '标题 1',
      '标题 2',
      '标题 3',
      '标题 4',
      '无序列表',
      '有序列表',
      '待办列表',
      '引用',
      '提示框',
      '代码块',
    ])
    for (const b of list()!.querySelectorAll('button')) expect(b.className).toMatch(/min-h-(11|16)|size-11/)
    expect(sheetButton('删除').className).toContain('text-destructive')
    expect(outlined()!.textContent).toBe('乙')
    // The bar stays what it is, under the sheet.
    expect(labels()[0]).toBe('插入')
    await click(sheetButton('返回编辑工具'))
    expect(listShown()).toBe(false)
    expect(outlined()).toBeNull()
    expect(blockHandleOf(editorOf()).state.menu).toBeNull()

    // A tap on what is dimmed behind it closes it too, and the focus stays in the text.
    await click(byLabel('这一块的操作'))
    const down = new MouseEvent('mousedown', { bubbles: true, cancelable: true })
    scrim()!.dispatchEvent(down)
    expect(down.defaultPrevented).toBe(true)
    await click(scrim()!)
    expect(listShown()).toBe(false)
    expect(scrim()).toBeNull()
    expect(editorOf().view.hasFocus()).toBe(true)
  })

  it('goes down as it came up: a picture of the sheet slides away, which nothing can press, and is taken off', async () => {
    await up('甲\n\n乙\n')
    await selectIn(0)
    await tick()
    await click(byLabel('这一块的操作'))
    const ghost = () => q('[data-keyboard-ghost]')
    expect(ghost()).toBeNull()
    await click(sheetButton('返回编辑工具'))
    expect(listShown()).toBe(false)
    const g = ghost()!
    expect(g.className).toContain('pb-rise')
    expect(g.hasAttribute('data-ending-style')).toBe(true)
    expect(g.classList.contains('hidden')).toBe(false)
    // It shows what the sheet held, and is no part of the page for a finger or a screen reader.
    expect(g.textContent).toContain('创建副本')
    expect(g.inert).toBe(true)
    expect(g.getAttribute('aria-hidden')).toBe('true')
    expect(g.querySelector('[id]')).toBeNull()
    expect(document.querySelectorAll('[data-keyboard-list]').length).toBe(1)
    await act(async () => void g.dispatchEvent(new Event('transitionend')))
    expect(ghost()).toBeNull()
  })

  it('a finger dragged on the sheet or behind it does not move the page, only a list that has more than fits', async () => {
    await up('甲\n\n乙\n')
    await selectIn(0)
    await tick()
    const drag = (el: Element) => {
      const e = new Event('touchmove', { bubbles: true, cancelable: true })
      el.dispatchEvent(e)
      return e.defaultPrevented
    }
    // With no sheet, the bar is left to the browser.
    expect(drag(byLabel('粗体'))).toBe(false)
    await click(byLabel('这一块的操作'))
    expect(drag(scrim()!)).toBe(true)
    expect(scrim()!.className).toContain('touch-none')
    // What is in the sheet fits: there is nothing to scroll, and the drag must not go on to the page.
    expect(drag(sheetButton('创建副本'))).toBe(true)
    // More than fits: the list scrolls.
    const scrollerEl = list()!.querySelector<HTMLElement>('[data-sheet-scroll]')!
    Object.defineProperty(scrollerEl, 'scrollHeight', { value: 500, configurable: true })
    Object.defineProperty(scrollerEl, 'clientHeight', { value: 200, configurable: true })
    expect(drag(sheetButton('创建副本'))).toBe(false)
    // The bar is still swiped sideways.
    expect(drag(byLabel('粗体'))).toBe(false)
  })

  it('Move up and Move down are in the bar and can be pressed again and again, with the focus in the text', async () => {
    await up('甲\n\n乙乙\n\n丙\n')
    const editor = editorOf()
    await selectIn(1)
    await tick()
    for (const label of ['下移', '下移', '上移', '上移', '上移']) {
      const button = byLabel(label)
      if (button.disabled) continue
      // A tap can focus the button before its click (the browser's own focus on a tap): it gives the focus back.
      await act(async () => tapFocus(button))
      expect(document.activeElement, label).toBe(editor.view.dom)
      await click(button)
      await tick()
      expect(editor.view.hasFocus(), label).toBe(true)
      expect(editor.state.selection.$from.parent.textContent, label).toBe('乙乙')
      expect(editor.state.selection.$from.parentOffset, label).toBe(1)
      expect(listShown(), label).toBe(false)
      expect(bar(), label).not.toBeNull()
    }
    expect(markdown()).toBe('乙乙\n\n甲\n\n丙')
    // At the top: Move up is off, the rest is as it was.
    expect(byLabel('上移').disabled).toBe(true)
    expect(byLabel('下移').disabled).toBe(false)
  })

  it('a move is told to assistive technology', async () => {
    await up('甲\n\n乙\n')
    await selectIn(1)
    await tick()
    await click(byLabel('上移'))
    const status = [...document.querySelectorAll('[role="status"][aria-live="polite"]')].map((s) => s.textContent)
    expect(status.some((s) => s?.startsWith('已上移'))).toBe(true)
  })

  it('Duplicate and Delete do their work and close the sheet, with the focus in the text', async () => {
    for (const [label, want] of [
      ['创建副本', '甲\n\n甲\n\n乙'],
      ['删除', '乙'],
    ]) {
      await up('甲\n\n乙\n')
      const editor = editorOf()
      await selectIn(0)
      await tick()
      await click(byLabel('这一块的操作'))
      await act(async () => tapFocus(sheetButton(label)))
      expect(document.activeElement, label).toBe(editor.view.dom)
      await click(sheetButton(label))
      await tick()
      expect(markdown(), label).toBe(want)
      expect(editor.view.hasFocus(), label).toBe(true)
      expect(blockHandleOf(editor).state.menu, label).toBeNull()
      expect(listShown(), label).toBe(false)
      expect(outlined(), label).toBeNull()
      await closeEditorPage()
    }
  })

  it('a choice of Turn into turns the block and closes the sheet', async () => {
    await up('甲\n\n乙\n')
    await selectIn(0)
    await tick()
    await click(byLabel('这一块的操作'))
    await act(async () => tapFocus(turnRow('标题 2')))
    await click(turnRow('标题 2'))
    expect(markdown()).toBe('## 甲\n\n乙')
    expect(editorOf().view.hasFocus()).toBe(true)
    expect(listShown()).toBe(false)
  })

  it('has nothing to turn code into but the text it was, as the switch it is in the format bar', async () => {
    await up('```\ncode\n```\n\n乙\n')
    await selectIn(0)
    await tick()
    await click(byLabel('这一块的操作'))
    expect(inBlockMode()).toBe(true)
    expect(turnRow('代码块').getAttribute('aria-pressed')).toBe('true')
    expect([...list()!.querySelectorAll('button')].map((b) => b.getAttribute('aria-label') ?? b.textContent)).toEqual([
      '返回编辑工具',
      '创建副本',
      '删除',
      '代码块',
    ])
    await click(turnRow('代码块'))
    expect(markdown()).toBe('code\n\n乙')
  })

  it('ends when the cursor goes to another block, on Escape, and when the keyboard closes', async () => {
    const { resize } = await up('甲\n\n乙\n')
    const open = async () => {
      await selectIn(0)
      await tick()
      await click(byLabel('这一块的操作'))
      expect(inBlockMode()).toBe(true)
    }
    await open()
    // Typing in the block keeps it.
    await act(async () => void typeText(editorOf(), '子'))
    expect(inBlockMode()).toBe(true)
    await selectIn(1)
    await tick()
    expect(inBlockMode()).toBe(false)
    expect(outlined()).toBeNull()

    await open()
    await act(async () => {
      editorOf().view.dom.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    })
    expect(inBlockMode()).toBe(false)

    await open()
    await resize({ height: 800 })
    await settle(() => bar() === null, 'the bar gone')
    expect(blockHandleOf(editorOf()).state.menu).toBeNull()
    expect(outlined()).toBeNull()
  })

  it('ends when / is typed, which opens its list in its place', async () => {
    await up('甲\n')
    await selectIn(0)
    await click(byLabel('这一块的操作'))
    await act(async () => {
      editorOf().commands.focus('end')
      typeText(editorOf(), ' /')
    })
    await tick()
    expect(inBlockMode()).toBe(false)
    expect(q('[data-testid="slash-menu"]')).not.toBeNull()
    expect(listShown()).toBe(true)
  })

  it('has no block to act on in a footnote, and the button says so', async () => {
    await up('甲[^1]\n\n[^1]: 注\n')
    await act(async () => void editorOf().commands.setTextSelection(editorOf().state.doc.content.size - 2))
    await tick()
    expect(byLabel('这一块的操作').disabled).toBe(true)
  })
})

describe('the / list above the bar', () => {
  const typeAtEnd = (s: string) =>
    act(async () => {
      editorOf().commands.focus('end')
      typeText(editorOf(), s)
    })

  it('opens with +, as a sheet of tiles, and typing goes on filtering it', async () => {
    await up('')
    expect(listShown()).toBe(false)
    await click(byLabel('插入'))
    // Nothing is written for it, so there is nothing to save.
    expect(editorOf().state.doc.textContent).toBe('')
    expect(listShown()).toBe(true)
    // Above the bar, not floating at the cursor.
    const menu = q('[data-testid="slash-menu"]')!
    expect(list()!.contains(menu)).toBe(true)
    expect(list()!.nextElementSibling).toBe(bar())
    const rows = () => [...menu.querySelectorAll<HTMLElement>('[role="option"]')]
    expect(rows().length).toBeGreaterThan(5)
    for (const r of rows()) expect(r.className).toContain('min-h-16')
    await typeAtEnd('bt')
    expect(rows().map((r) => r.textContent)).toEqual(['标题 1', '标题 2', '标题 3', '标题 4'])
    // Few rows: nothing gives the list, or the menu in it, a height of its own.
    for (const el of [list()!, ...list()!.querySelectorAll<HTMLElement>('*')]) {
      const cls = el.getAttribute('class') ?? ''
      expect(el.style.height, cls).toBe('')
      expect(cls).not.toMatch(/(^|\s)h-(full|\d|\[)/)
    }
    // A row is chosen with a tap; the cursor is still in the text.
    await click(rows()[0])
    expect(markdown()).toBe('#')
    expect(editorOf().isActive('heading')).toBe(true)
    expect(listShown()).toBe(false)
  })
})

describe('the cursor', () => {
  it('is brought above a sheet that comes up over the line it is on', async () => {
    await up('甲\n\n乙\n')
    const el = scroller()
    let top = 100
    Object.defineProperty(el, 'scrollTop', { get: () => top, set: (n: number) => void (top = n), configurable: true })
    // The scroller ends at 350; the sheet starts at 200; the line with the cursor ends at 230.
    el.getBoundingClientRect = () => new DOMRect(0, 56, 375, 294)
    list()!.getBoundingClientRect = () => new DOMRect(0, 200, 375, 198)
    editorOf().view.coordsAtPos = () => ({ left: 0, right: 0, top: 210, bottom: 230 })
    await click(byLabel('插入'))
    await frame()
    expect(top).toBe(100 + 230 - (200 - 8))
    // A line that is in view is left alone.
    editorOf().view.coordsAtPos = () => ({ left: 0, right: 0, top: 100, bottom: 120 })
    await act(async () => slashOf(editorOf()).dismiss())
    await frame()
    expect(top).toBe(138)
  })
})

// A bar 480 px wide or more has the tools in the shared order, and what does not fit is in the sheet.
describe('a wide bar above the keyboard', () => {
  let wide = 0
  const spies: { mockRestore: () => void }[] = []
  beforeEach(() => {
    spies.push(
      vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(function (this: HTMLElement) {
        return this.getAttribute('aria-label') === '编辑工具' ? wide : 0
      }),
      vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockImplementation(function (this: HTMLElement) {
        if (this.hasAttribute('data-end')) return 89
        const id = this.dataset.tool
        return !id ? 0 : id === 'style' ? 104 : this.hasAttribute('data-words') ? 80 : 40
      }),
    )
  })
  afterEach(() => spies.splice(0).forEach((s) => s.mockRestore()))

  const tiles = () =>
    [...list()!.querySelectorAll('[role="group"][aria-label="更多"] button')].map((b) => b.textContent)

  it('has the tools in the shared order, without the ones it has no room for, and "…" and hide at its end', async () => {
    wide = 600
    await up('甲\n\n乙\n')
    await selectIn(1)
    await tick()
    expect(labels()).toEqual([
      '插入',
      '撤销',
      '重做',
      '段落样式: 正文',
      '粗体',
      '斜体',
      '删除线',
      '上移',
      '下移',
      '这一块的操作',
      '收起键盘',
    ])
  })

  // The box of a finger is the format bar's; the boxes lie side by side, and the clear border in each leaves 8 px
  // between two as drawn (bars.css).
  const finger = ['pointer-coarse:size-(--bar-tool)', 'pointer-coarse:border-(length:--bar-inset-touching)']

  // The tools and the end stand in one, which has no room of its own at its sides: the buttons' clear border does that.
  const oneCapsule = () => {
    const [capsule, ...more] = bar()!.querySelectorAll('.bar-group')
    expect(more).toEqual([])
    expect(capsule!.className.split(' ')).toEqual(expect.arrayContaining(['px-0', 'gap-0']))
    for (const button of bar()!.querySelectorAll('button')) expect(capsule!.contains(button)).toBe(true)
  }
  it('gives each button of the row that holds what fits the box of a finger, as the format bar at the top has', async () => {
    wide = 600
    await up('甲\n')
    for (const label of ['撤销', '粗体', '这一块的操作', '收起键盘'])
      expect(byLabel(label).className.split(' '), label).toEqual(expect.arrayContaining(finger))
    // No gap between two boxes: in the row, and at its end.
    for (const label of ['撤销', '收起键盘'])
      expect(byLabel(label).parentElement!.className, label).not.toMatch(/(^| )(gap|p[xlr])-[^01]/)
    oneCapsule()
  })

  it('gives each button of the swiped row the same', async () => {
    wide = 0
    await up('甲\n')
    for (const button of bar()!.querySelectorAll('button'))
      expect(button.className.split(' ')).toEqual(expect.arrayContaining(finger))
    for (const label of ['撤销', '收起键盘'])
      expect(byLabel(label).parentElement!.className, label).not.toMatch(/(^| )(gap|p[xlr])-[^01]/)
    oneCapsule()
  })

  it('has its text style menu closed when the row that had it is swiped, and after', async () => {
    const tell: (() => void)[] = []
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(cb: ResizeObserverCallback) {
          tell.push(() => cb([{ contentRect: { width: wide, height: 48 } } as ResizeObserverEntry], this as never))
        }
        observe() {}
        disconnect() {}
        unobserve() {}
      },
    )
    wide = 600
    await up('甲\n')
    await click(byLabel('段落样式: 正文'))
    await settle(() => q('[role="menu"]') !== null, 'the menu')
    for (const width of [440, 600]) {
      wide = width
      await act(async () => tell.forEach((f) => f()))
      await act(() => new Promise<void>((r) => setTimeout(r, 100)))
      expect(q('[role="menu"]'), `${width}`).toBeNull()
    }
    vi.unstubAllGlobals()
  })

  it('swipes under 480 px of its own width', async () => {
    wide = 479
    await up('甲\n')
    expect(labels()).toHaveLength(SWIPED.length + 2)
    expect(labels()[1]).toBe('粗体')
    await closeEditorPage()
    wide = 480
    await up('甲\n')
    expect(labels()[1]).toBe('撤销')
  })

  it('has in its sheet what left the row, but for what "Turn into" has already', async () => {
    wide = 600
    await up('甲\n')
    await click(byLabel('这一块的操作'))
    expect(tiles()).toEqual(ORDER)
  })

  it('has the two ways of a picture in a menu of its button, the keyboard staying up', async () => {
    wide = 1200
    await up('甲\n')
    await click(byLabel('图片'))
    await settle(() => document.querySelector('[data-choice]') !== null, 'the two ways')
    expect([...document.querySelectorAll('[data-choice]')].map((e) => e.textContent)).toEqual(['上传…', '链接…'])
    expect(document.activeElement).toBe(editorOf().view.dom)
    await click(document.querySelector<HTMLElement>('[data-choice="imageLink"]')!)
    await settle(
      () => document.querySelector('[role="dialog"] [data-slot="picture-link"]') !== null,
      'the question for the address',
    )
  })

  it('has no such tiles in the swiped row’s sheet', async () => {
    wide = 0
    await up('甲\n')
    await click(byLabel('这一块的操作'))
    expect(list()!.querySelector('[role="group"][aria-label="更多"]')).toBeNull()
  })

  it('keeps "…" on where there is no block but there are tiles, and the sheet open', async () => {
    wide = 600
    await up('脚注[^1]\n\n[^1]: 说明\n')
    await act(async () => void editorOf().commands.setTextSelection(editorOf().state.doc.content.size - 3))
    await tick()
    expect(byLabel('这一块的操作').disabled).toBe(false)
    await click(byLabel('这一块的操作'))
    expect(listShown()).toBe(true)
    expect(sheetButton('删除').disabled).toBe(true)
  })

  it('opens the table’s tiles from the table tool', async () => {
    wide = 1000
    await up('| 甲 | 乙 |\n| --- | --- |\n| 丙 | 丁 |\n')
    await act(async () => void editorOf().commands.setTextSelection(4))
    await tick()
    await click(byLabel('表格'))
    expect(list()!.querySelector('[role="group"][aria-label="表格"]')).not.toBeNull()
  })

  it.each([0, 600])('is one stop in the Tab order with arrows, Home and End, %i px wide', async (width) => {
    wide = width
    await up('甲\n')
    const live = () => [...bar()!.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')]
    expect(live().filter((b) => b.tabIndex === 0)).toHaveLength(1)
    const press = (k: string) =>
      act(
        async () => void document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true })),
      )
    // Focus that comes soon after a press is sent back to the text (keepFocus): these come by the keys.
    await act(() => new Promise<void>((r) => setTimeout(r, 750)))
    live()[0].focus()
    await press('ArrowRight')
    expect(document.activeElement).toBe(live()[1])
    await press('End')
    expect(document.activeElement).toBe(live().at(-1))
    await press('Home')
    expect(document.activeElement).toBe(live()[0])
  })

  it('shows "…" lying down, in both rows', async () => {
    for (const width of [0, 600]) {
      wide = width
      await up('甲\n')
      const icon = byLabel('这一块的操作').querySelector('svg')!.getAttribute('class')!
      expect(icon).toContain('lucide-ellipsis')
      expect(icon).not.toContain('vertical')
      await closeEditorPage()
    }
  })
})

describe('a touch window that becomes a narrow one', () => {
  const plain = window.matchMedia
  let narrow = false
  const watching = new Set<() => void>()
  beforeEach(() => {
    narrow = false
    watching.clear()
    window.matchMedia = ((query: string) => ({
      get matches() {
        return narrow && query.includes('(max-width: 767px)')
      },
      media: query,
      addEventListener: (_: string, f: () => void) => void watching.add(f),
      removeEventListener: (_: string, f: () => void) => void watching.delete(f),
    })) as unknown as typeof window.matchMedia
  })
  afterEach(() => {
    window.matchMedia = plain
  })
  const narrower = () =>
    act(async () => {
      narrow = true
      watching.forEach((f) => f())
    })
  const picker = () => q<HTMLInputElement>('[data-slot="picture-input"]')

  it('gives the focus to the text when the format bar that had it goes', async () => {
    viewport(900, 900)
    await openEditorPage('甲\n')
    await focusEditor()
    await tick()
    await act(async () => topToolbar()!.querySelector<HTMLButtonElement>('[aria-label="插入"]')!.focus())
    await tick()
    await narrower()
    await tick()
    expect(topToolbar()).toBeNull()
    expect(document.activeElement).toBe(editorOf().view.dom)
  })

  it('keeps the input that a picture is being chosen with', async () => {
    viewport(570, 900)
    await openEditorPage('甲\n')
    await focusEditor()
    await settle(() => shell() !== null, 'the shell')
    const input = picker()!
    await narrower()
    await tick()
    expect(input.isConnected).toBe(true)
    expect(document.querySelectorAll('[data-slot="picture-input"]')).toHaveLength(1)
  })
})

// A touch screen under 768 px, where the page has no format bar at its top.
describe('on a phone', () => {
  const plain = window.matchMedia
  beforeEach(() => {
    window.matchMedia = ((query: string) => ({
      matches: query === '(pointer: coarse) and (max-width: 767px)' || query === '(max-width: 767px)',
      media: query,
      onchange: null,
      addEventListener: () => {},
      removeEventListener: () => {},
      addListener: () => {},
      removeListener: () => {},
      dispatchEvent: () => false,
    })) as unknown as typeof window.matchMedia
  })
  afterEach(() => {
    window.matchMedia = plain
  })
  const wait = (ms: number) => act(() => new Promise<void>((r) => setTimeout(r, ms)))
  const ctrlK = () =>
    act(
      async () =>
        void editorOf().view.dom.dispatchEvent(
          new KeyboardEvent('keydown', { key: 'k', ctrlKey: true, bubbles: true, cancelable: true }),
        ),
    )

  it('there is no format bar at the top of the page, nor a strip where it would be', async () => {
    viewport(800)
    await openEditorPage('正文')
    expect(topToolbar()).toBeNull()
    expect(scroller().querySelector('.bar-strip')).toBeNull()
  })

  it('the bar is there with a keyboard of its own, a moment after the writing begins, and goes with it', async () => {
    viewport(800)
    await openEditorPage('正文')
    // The clock is the test's: on a busy machine a real wait of 300 ms can outlast the bar's own 800.
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    const pass = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)))
    try {
      await focusEditor()
      // (The editor takes the focus with the next frame.)
      await frame()
      await pass(0)
      // The keyboard on the screen may still come: a bar shown now would jump up with it.
      await pass(700)
      expect(bar()).toBeNull()
      await pass(100)
      expect(bar()).not.toBeNull()
      // (A frame asked for by this clock would never come by the real one, nor would any after it.)
      await pass(50)
    } finally {
      vi.useRealTimers()
    }
    expect(shell()).not.toBeNull()
    expect(root.style.getPropertyValue('--vvh')).toBe('800px')
    await act(async () => void editorOf().commands.blur())
    // (The editor gives up the focus with the next frame too.)
    await settle(() => bar() === null, 'the bar gone')
    expect(shell()).toBeNull()
  })

  it('the bar stays, and so does the page’s layout, as the keyboard is put away and comes back', async () => {
    const { resize } = await up('正文')
    const there = bar()
    const top = shell()
    await resize({ height: 800 })
    await wait(500)
    expect(bar()).toBe(there)
    expect(shell()).toBe(top)
    expect(root.style.getPropertyValue('--vvh')).toBe('800px')
    await resize({ height: 400 })
    expect(bar()).toBe(there)
    expect(root.style.getPropertyValue('--vvh')).toBe('400px')
  })

  it('the top bar goes away where the keyboard leaves little height, and is back after it; what is not saved is said', async () => {
    const { resize } = await up('正文')
    const low = () => document.querySelector('[data-editor-shell]')!.hasAttribute('data-low')
    const mark = () => document.querySelector('[data-slot="low-status"]')
    expect(low()).toBe(false)
    await resize({ height: 200 })
    expect(low()).toBe(true)
    expect(bar()).not.toBeNull()
    expect(mark()).toBeNull()
    await act(async () => void editorOf().commands.insertContent('甲'))
    await settle(() => mark() !== null, 'the mark')
    expect(mark()!.querySelector('button')!.getAttribute('aria-label')).toMatch(/正在保存/)
    await resize({ height: 800 })
    await wait(500)
    expect(low()).toBe(false)
    expect(mark()).toBeNull()
  })

  // What the stylesheet needs to bring the bars back with the keyboard, and to leave the words where they stand.
  it('the bars at the top are on their way back as soon as the keyboard goes, and nothing scrolls for them', async () => {
    const { resize } = await up('正文')
    const page = q('[data-editor-shell]')!
    const box = scroller()
    let top = 300
    const set: number[] = []
    Object.defineProperty(box, 'scrollTop', { configurable: true, get: () => top, set: (y) => set.push((top = y)) })
    Object.defineProperty(q('[data-editor-shell] > header')!, 'offsetHeight', { configurable: true, value: 61 })
    await resize({ height: 200 })
    expect(page.hasAttribute('data-low')).toBe(true)
    expect(page.hasAttribute('data-bars-back')).toBe(false)
    // The browser is not to make up for the room that comes into the scroller.
    expect(box.style.overflowAnchor).toBe('none')
    await resize({ height: 800 })
    expect(page.hasAttribute('data-bars-back')).toBe(true)
    await resize({ height: 200 })
    expect(page.hasAttribute('data-bars-back')).toBe(false)
    await resize({ height: 800 })
    await wait(500)
    expect(page.hasAttribute('data-low')).toBe(false)
    // (By less than the bar is high: that is the cursor, brought into view.)
    expect(set.filter((y) => Math.abs(y - 300) >= 61)).toEqual([])
    await settle(() => box.style.overflowAnchor === '', 'the anchoring again')
  })

  it('has every tool of the format bar, in the row or in one of its sheets', async () => {
    await up('甲\n\n乙\n')
    await selectIn(0)
    await tick()
    const row = labels()
    for (const name of [
      '撤销',
      '重做',
      '粗体',
      '斜体',
      '删除线',
      '行内代码',
      '链接',
      '减少缩进',
      '增加缩进',
      '清除格式',
      '插入',
    ])
      expect(row, name).toContain(name)
    await click(byLabel('这一块的操作'))
    const turns = [...list()!.querySelectorAll('[aria-label="转换为"] button')].map((b) => b.textContent)
    for (const name of ['标题 1', '标题 2', '标题 3', '标题 4', '无序列表', '有序列表', '引用', '代码块'])
      expect(turns, name).toContain(name)
    await click(sheetButton('返回编辑工具'))
    await click(byLabel('插入'))
    await settle(() => list()!.querySelector('[role="option"]') !== null, 'the list')
    const inserts = [...list()!.querySelectorAll('[role="option"]')].map((b) => b.textContent)
    for (const name of ['表格', '分割线', '图片…', '附件…', '链接到页面…', '脚注', '行内公式', '公式块'])
      expect(
        inserts.some((i) => i!.includes(name)),
        `${name} in ${inserts.join()}`,
      ).toBe(true)
  })

  it('indents and outdents the item with the cursor, and is off outside a list', async () => {
    await up('- 甲\n- 乙\n\n丙\n')
    await act(async () => void editorOf().commands.setTextSelection(9))
    await tick()
    const before = markdown()
    expect(byLabel('增加缩进').disabled).toBe(false)
    await click(byLabel('增加缩进'))
    expect(markdown()).toMatch(/- 甲\n\s+- 乙/)
    await click(byLabel('减少缩进'))
    expect(markdown()).toBe(before)
    await focusEditor()
    await tick()
    expect(byLabel('增加缩进').disabled).toBe(true)
    expect(byLabel('减少缩进').disabled).toBe(true)
  })

  it('clears the styles of the selection', async () => {
    await up('**甲乙**\n')
    await act(async () => void editorOf().commands.selectAll())
    await tick()
    await click(byLabel('清除格式'))
    expect(markdown()).toBe('甲乙')
  })

  it('a list and a quote the cursor is in are on, and pressed again they are gone', async () => {
    await up('- 甲\n')
    await click(byLabel('这一块的操作'))
    expect(turnRow('无序列表').getAttribute('aria-pressed')).toBe('true')
    await click(turnRow('无序列表'))
    expect(markdown()).toBe('甲')
    await click(byLabel('这一块的操作'))
    await click(turnRow('引用'))
    expect(markdown()).toBe('> 甲')
    await click(byLabel('这一块的操作'))
    expect(turnRow('引用').getAttribute('aria-pressed')).toBe('true')
    await click(turnRow('引用'))
    expect(markdown()).toBe('甲')
  })

  it('turns every block of a selection into items, as the format bar does', async () => {
    await up('甲\n\n乙\n')
    await act(async () => void editorOf().commands.setTextSelection({ from: 1, to: 5 }))
    await tick()
    await click(byLabel('这一块的操作'))
    await click(turnRow('无序列表'))
    expect(markdown()).toMatch(/^- 甲\n+- 乙$/)
  })

  it('has what a table’s menu has while the cursor is in one', async () => {
    await up('| 甲 | 乙 |\n| --- | --- |\n| 丙 | 丁 |\n')
    await act(async () => void editorOf().commands.setTextSelection(4))
    await tick()
    await click(byLabel('这一块的操作'))
    const tiles = () => [...list()!.querySelectorAll<HTMLButtonElement>('[aria-label="表格"] button')]
    const tile = (label: string) => tiles().find((b) => b.textContent === label)!
    expect(tiles().map((b) => b.textContent)).toEqual([
      '在上方插入一行',
      '在下方插入一行',
      '在左侧插入一列',
      '在右侧插入一列',
      '左对齐',
      '居中',
      '右对齐',
      '默认对齐',
      '删除表头行（下一行成为表头）',
      '删除这一列',
      '删除整个表格',
    ])
    expect(tile('在上方插入一行').disabled).toBe(true)
    expect(tile('默认对齐').getAttribute('aria-pressed')).toBe('true')
    await click(tile('居中'))
    expect(markdown()).toMatch(/:-+:/)
    await click(byLabel('这一块的操作'))
    await click(tile('删除整个表格'))
    expect(markdown()).toBe('')
  })

  it('Ctrl+K opens the box for a link, once', async () => {
    await up('甲乙\n')
    await act(async () => void editorOf().commands.selectAll())
    await ctrlK()
    await settle(() => document.querySelectorAll('[data-editor-bar] input').length === 1, 'the box')
  })
})
