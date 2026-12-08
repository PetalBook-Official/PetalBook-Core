// Node's own module: the web app has no Node typings, and the test runs in Node.
// @ts-expect-error TS2591
import { readFileSync } from 'node:fs'
import { act } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { NodeSelection } from '@tiptap/pm/state'
import { cleanup, click, markdownOf, mount, pageEditor } from '../pageTestKit'
import { typeText } from '@/markdown/testTyping'
import { StaticBody } from '@/components/reading/StaticBody'
import { createRoot } from 'react-dom/client'
import { availableCommands, COMMANDS } from '../slash/commands'
import { insertMathBlock, insertMathInline } from './mathCommands'
import { drawMath, loadKatex } from './drawMath'

// jsdom has no layout: ProseMirror asks which element is under a click.
document.elementFromPoint ??= () => null

afterEach(async () => {
  await cleanup()
})

const drawn = (host: HTMLElement, selector: string) =>
  vi.waitFor(() => expect(host.querySelector(selector)).not.toBeNull(), { timeout: 5_000 })

const BLOCK = '开头\n\n$$\n\\int_0^1 x\\,dx\n$$\n\n结尾 $a_1^2$ 完。\n'

describe('formulas in the editor', () => {
  it('are drawn with KaTeX, and the document keeps the Markdown as written', async () => {
    const editor = pageEditor(BLOCK)
    const view = await mount(editor)
    await drawn(view.host, '.pb-math-block .katex-display')
    await drawn(view.host, '.pb-math-inline .katex')
    expect(markdownOf(editor)).toBe(BLOCK)
    await view.unmount()
  })

  it('open as source on a click, change the formula as it is typed, and are drawn again on Escape', async () => {
    const editor = pageEditor(BLOCK)
    const view = await mount(editor)
    await drawn(view.host, '.pb-math-block .katex-display')
    await click(view.host.querySelector('.pb-math-block .pb-math-view')!)
    const field = view.host.querySelector<HTMLTextAreaElement>('textarea.pb-math-input')!
    expect(field.value).toBe('\\int_0^1 x\\,dx')
    expect(field.getAttribute('aria-label')).toBe('公式的 TeX 源码')
    const set = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!
    await act(async () => {
      set.call(field, '\\sum_i x_i\n\\\\ y')
      field.dispatchEvent(new Event('input', { bubbles: true }))
    })
    expect(markdownOf(editor)).toContain('$$\n\\sum_i x_i\n\\\\ y\n$$')
    await act(async () => {
      field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    })
    expect(view.host.querySelector('textarea')).toBeNull()
    expect(editor.state.selection).toBeInstanceOf(NodeSelection)
    await view.unmount()
  })

  it('open from the keyboard: Enter on a selected formula', async () => {
    const editor = pageEditor(BLOCK)
    const view = await mount(editor)
    await drawn(view.host, '.pb-math-block .katex-display')
    let pos = -1
    editor.state.doc.descendants((n, p) => {
      if (n.type.name === 'mathBlock') pos = p
    })
    // Selected the way the arrow keys leave it, in an editor that has the focus now. Not with the focus command, which
    // focuses a frame later: that frame could come after the Enter and take the focus from the field it opened,
    // which closes it again.
    await act(async () => {
      editor.view.focus()
      editor.commands.setNodeSelection(pos)
    })
    expect(editor.view.hasFocus()).toBe(true)
    expect(editor.state.selection).toBeInstanceOf(NodeSelection)
    await act(async () => {
      editor.view.dom.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }))
    })
    const field = view.host.querySelector('textarea.pb-math-input')
    expect(field).not.toBeNull()
    expect(document.activeElement).toBe(field)
    await view.unmount()
  })

  it('show the source and the reason when the formula is wrong', async () => {
    const editor = pageEditor('a \\foo b\n\n$$\n\\badcommand{x}\n$$\n\n$\\frac{1}{$\n')
    const view = await mount(editor)
    await drawn(view.host, '.pb-math-error-block')
    const block = view.host.querySelector('.pb-math-error-block')!
    expect(block.querySelector('code')!.textContent).toBe('\\badcommand{x}')
    expect(block.textContent).toContain('公式有误')
    expect(block.textContent).toContain('\\badcommand')
    await view.unmount()
  })

  it('show the source of an inline formula that is wrong, and keep its text', async () => {
    const editor = pageEditor('x $\\undefinedmacro$ y\n')
    const view = await mount(editor)
    await drawn(view.host, '.pb-math-error')
    expect(view.host.querySelector('.pb-math-error code')!.textContent).toBe('$\\undefinedmacro$')
    expect(markdownOf(editor)).toBe('x $\\undefinedmacro$ y\n')
    await view.unmount()
  })

  it('are not drawn at an unreasonable length', async () => {
    const katex = await loadKatex()
    const out = drawMath(katex, 'x'.repeat(20_000), false)
    expect(out.error).toBe('too long')
  })

  it('draw nothing from a formula that tries to reach out (trust is off)', async () => {
    const katex = await loadKatex()
    const out = drawMath(katex, '\\href{https://example.com}{x} \\includegraphics{a.png}', false)
    // The commands are refused and shown as the text they are.
    expect(out.html ?? '').not.toMatch(/<(a|img)[\s>]/)
    expect(out.html ?? '').not.toContain('href=')
  })

  it('cannot be edited when the page cannot', async () => {
    const editor = pageEditor(BLOCK)
    editor.setEditable(false)
    const view = await mount(editor)
    await drawn(view.host, '.pb-math-block .katex-display')
    await click(view.host.querySelector('.pb-math-block .pb-math-view')!)
    expect(view.host.querySelector('textarea')).toBeNull()
    await view.unmount()
  })
})

describe('making a formula', () => {
  it('inserts a block formula that opens for its source', async () => {
    const editor = pageEditor('开头\n')
    const view = await mount(editor)
    editor.commands.setTextSelection(editor.state.doc.content.size - 1)
    await act(async () => void insertMathBlock(editor))
    expect(editor.getJSON().content?.map((n) => n.type)).toEqual(['paragraph', 'mathBlock'])
    await vi.waitFor(() => expect(view.host.querySelector('textarea.pb-math-input')).not.toBeNull())
    await view.unmount()
  })

  it('inserts an inline formula that opens for its source, and goes when left empty', async () => {
    const editor = pageEditor('开头\n')
    const view = await mount(editor)
    editor.commands.setTextSelection(editor.state.doc.content.size - 1)
    await act(async () => void insertMathInline(editor))
    await vi.waitFor(() => expect(view.host.querySelector('input.pb-math-input')).not.toBeNull())
    const field = view.host.querySelector<HTMLInputElement>('input.pb-math-input')!
    await act(async () => {
      field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    })
    expect(markdownOf(editor)).toBe('开头\n')
    await view.unmount()
  })

  it('types $...$ into a formula once something that is not a digit follows', async () => {
    const editor = pageEditor('')
    const view = await mount(editor)
    editor.commands.setTextSelection(editor.state.doc.content.size - 1)
    await act(async () => typeText(editor, 'see $x^2$'))
    expect(editor.getJSON().content![0].content!.map((n) => n.type)).toEqual(['text'])
    await act(async () => typeText(editor, ' now'))
    expect(editor.getJSON().content![0].content).toMatchObject([
      { type: 'text', text: 'see ' },
      { type: 'mathInline', attrs: { value: 'x^2', display: false } },
      { type: 'text', text: ' now' },
    ])
    await view.unmount()
  })

  it('keeps typed prices as text', async () => {
    const editor = pageEditor('')
    const view = await mount(editor)
    editor.commands.setTextSelection(editor.state.doc.content.size - 1)
    await act(async () => typeText(editor, 'from $5-$6 and $7 or $8 now'))
    expect(editor.getJSON().content![0].content!.every((n) => n.type === 'text')).toBe(true)
    expect(markdownOf(editor)).toBe('from $5-$6 and $7 or $8 now\n')
    await view.unmount()
  })

  it('types $$ and a space at the start of a line into a block formula', async () => {
    const editor = pageEditor('')
    const view = await mount(editor)
    editor.commands.setTextSelection(editor.state.doc.content.size - 1)
    await act(async () => typeText(editor, '$$ '))
    expect(editor.getJSON().content!.map((n) => n.type)).toEqual(['mathBlock'])
    await view.unmount()
  })
})

describe('the / menu', () => {
  it('offers both formulas on a line of text, and only the inline one in a table cell', () => {
    const editor = pageEditor('开头\n\n| 甲 | 乙 |\n| - | - |\n| 1 | 2 |\n')
    editor.commands.setTextSelection(2)
    const ids = (e: typeof editor) => availableCommands(e).map((c) => c.id)
    expect(ids(editor)).toEqual(expect.arrayContaining(['math', 'mathBlock']))
    expect(COMMANDS.find((c) => c.id === 'math')!.keywords).toContain('latex')
    let cell = -1
    editor.state.doc.descendants((n, p) => {
      if (cell < 0 && n.type.name === 'tableCell') cell = p + 2
    })
    editor.commands.setTextSelection(cell)
    expect(ids(editor)).toContain('math')
    expect(ids(editor)).not.toContain('mathBlock')
  })
})

describe('formulas in a page that is only read', () => {
  it('are drawn, and scroll inside their block', async () => {
    const host = document.createElement('div')
    document.body.appendChild(host)
    const root = createRoot(host)
    await act(async () => root.render(<StaticBody markdown={BLOCK} space="s" folder="" />))
    await drawn(host, '.pb-math-block .katex-display')
    await drawn(host, '.pb-math-inline .katex')
    expect(host.querySelector('textarea')).toBeNull()
    await act(async () => root.unmount())
    host.remove()
  })
})

describe('a display formula in a line of text', () => {
  const LINE = '前 $$\\int_0^1 x\\,dx$$ 后\n'

  it('is edited in a wrapping box of several lines, and a line break typed is kept out of the formula', async () => {
    const editor = pageEditor(LINE)
    const view = await mount(editor)
    await drawn(view.host, '.pb-math-inline[data-display] .katex')
    await click(view.host.querySelector('.pb-math-inline[data-display] .pb-math-view')!)
    const field = view.host.querySelector<HTMLTextAreaElement>('textarea.pb-math-input-display')!
    expect(field).not.toBeNull()
    expect(field.rows).toBeGreaterThanOrEqual(2)
    expect(view.host.querySelector('input.pb-math-input')).toBeNull()
    const set = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!
    await act(async () => {
      set.call(field, 'a\nb')
      field.dispatchEvent(new Event('input', { bubbles: true }))
    })
    expect(field.value).toBe('a b')
    await view.unmount()
  })

  it('keeps a single-line field for an inline formula', async () => {
    const editor = pageEditor('前 $x$ 后\n')
    const view = await mount(editor)
    await drawn(view.host, '.pb-math-inline .katex')
    await click(view.host.querySelector('.pb-math-inline .pb-math-view')!)
    expect(view.host.querySelector('input.pb-math-input-inline')).not.toBeNull()
    expect(view.host.querySelector('textarea.pb-math-input-display')).toBeNull()
    await view.unmount()
  })
})

describe('a formula in a line', () => {
  // index.css as written (jsdom lays nothing out): an inline formula wider than the line scrolls in its own box, in
  // the editor and in reading alike, as a block formula does.
  const css = readFileSync('src/index.css', 'utf8')
  it('has a box of its own that scrolls when it is wider than the line', () => {
    const rule = /\.pb-prose \.pb-math-inline:not\(\[data-display\]\) > \.pb-math-view \{([^}]*)\}/.exec(css)
    expect(rule, 'the rule of the inline formula').not.toBeNull()
    expect(rule![1]).toMatch(/max-width:\s*100%/)
    expect(rule![1]).toMatch(/overflow-x:\s*auto/)
    expect(rule![1]).toMatch(/display:\s*inline-block/)
  })
})
