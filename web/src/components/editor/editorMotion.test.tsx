// @vitest-environment jsdom
import { act, useState } from 'react'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Editor } from '@tiptap/core'
import { exitGhostSwitch } from '@/components/ui/exitGhost'
import { MS, ROOM } from '@/lib/motion'
import { comesIn } from '@/lib/brokenPicture'
import { ChipInput } from './ChipInput'
import { ImagePopover, LinkPopover, SelectionBubble } from './BubbleToolbar'
import { actOnBlock } from './block/BlockHandle'
import { blockAt } from './block/blockOps'
import { insertRow } from './table/tableOps'
import { cleanup, click, cursorIn, mount, pageEditor } from './pageTestKit'

// The drawing itself needs a real browser.
vi.mock('./code/mermaidRender', () => ({ renderDiagram: async () => 'data:image/svg+xml,<svg/>' }))

// How the parts of the editor come, go and move (docs/design/motion.md). jsdom lays nothing out: what is played is recorded,
// and the places are made up.

interface Played {
  el: HTMLElement
  frames: Keyframe[]
  ms: number
  id: string
  playState: string
  onfinish: (() => void) | null
}
let played: Played[] = []
let phone = false
let less = false

beforeAll(() => {
  exitGhostSwitch.off = false
  document.elementFromPoint ??= () => null
  Object.assign(Element.prototype, {
    animate(this: HTMLElement, frames: Keyframe[], { duration }: KeyframeAnimationOptions) {
      const a = { el: this, frames, ms: Number(duration), id: '', playState: 'running', onfinish: null }
      const mine = Object.assign(a, { cancel: () => void (a.playState = 'idle'), finished: Promise.resolve() })
      played.push(mine)
      return mine
    },
  })
})
afterAll(() => {
  exitGhostSwitch.off = true
  delete (Element.prototype as { animate?: unknown }).animate
})
beforeEach(() => {
  played = []
  phone = less = false
  window.matchMedia = ((query: string) => ({
    matches: query.includes('reduced-motion') ? less : query.includes('767px') ? phone : false,
    media: query,
    addEventListener() {},
    removeEventListener() {},
  })) as unknown as typeof window.matchMedia
  // (Whoever typed before this test has stopped.)
  window.dispatchEvent(new Event('pointerdown'))
})
afterEach(async () => {
  await cleanup()
  vi.restoreAllMocks()
})
const ghosts = () => [...document.querySelectorAll<HTMLElement>('[data-motion-ghost]')]
const end = () => {
  for (const p of played) p.onfinish?.()
}
const later = (ms = 0) => act(() => new Promise((r) => setTimeout(r, ms)))

describe('the panels over the text', () => {
  const panel = () => document.querySelector<HTMLElement>('.shadow-md:not([data-motion-ghost] *)')

  it('one comes in as a popover, and goes out as a copy that nothing can press', async () => {
    const editor = pageEditor('正文 [链接](https://a.example)\n')
    await mount(editor, <LinkPopover editor={editor} />)
    await act(async () => editor.view.focus())
    await act(async () => cursorIn(editor, '链接'))
    expect(panel()).not.toBeNull()
    expect(played.filter((p) => p.el === panel())).toMatchObject([
      { ms: MS.fast, frames: [{ opacity: 0, transform: 'scale(0.95)' }, {}] },
    ])
    played = []
    await act(async () => cursorIn(editor, '正文'))
    expect(panel()).toBeNull()
    expect(ghosts()).toHaveLength(1)
    expect(ghosts()[0]!.hasAttribute('inert')).toBe(true)
    expect(ghosts()[0]!.style.visibility).toBe('visible')
    expect(played).toHaveLength(1)
    end()
    expect(ghosts()).toEqual([])
  })

  // The page is drawn anew three times as a keyboard comes; each time each panel changed the editor.
  it('change nothing in the editor where the page around them is drawn anew', async () => {
    const editor = pageEditor('正文 [链接](https://a.example)\n')
    let again = () => {}
    function Page() {
      const [, set] = useState(0)
      again = () => set((n) => n + 1)
      return (
        <>
          <SelectionBubble editor={editor} bar={false} />
          <LinkPopover editor={editor} />
          <ImagePopover editor={editor} />
        </>
      )
    }
    await mount(editor, <Page />)
    await act(async () => again())
    const changed = vi.fn()
    editor.on('transaction', changed)
    await act(async () => again())
    expect(changed).not.toHaveBeenCalled()
  })

  it('one that comes back takes the place of its copy', async () => {
    const editor = pageEditor('正文 [链接](https://a.example)\n')
    await mount(editor, <LinkPopover editor={editor} />)
    await act(async () => editor.view.focus())
    await act(async () => cursorIn(editor, '链接'))
    await act(async () => cursorIn(editor, '正文'))
    await act(async () => cursorIn(editor, '链接'))
    expect(panel()).not.toBeNull()
    expect(ghosts()).toEqual([])
  })

  it('on a phone it takes the time of a menu there', async () => {
    phone = true
    const editor = pageEditor('正文 [链接](https://a.example)\n')
    await mount(editor, <LinkPopover editor={editor} />)
    await act(async () => editor.view.focus())
    await act(async () => cursorIn(editor, '链接'))
    expect(played.find((p) => p.el === panel())!.ms).toBe(MS.grow)
  })

  it('with less motion it is there, and gone', async () => {
    less = true
    const editor = pageEditor('正文 [链接](https://a.example)\n')
    await mount(editor, <LinkPopover editor={editor} />)
    await act(async () => editor.view.focus())
    await act(async () => cursorIn(editor, '链接'))
    expect(panel()).not.toBeNull()
    await act(async () => cursorIn(editor, '正文'))
    expect(ghosts()).toEqual([])
    expect(played).toEqual([])
  })

  it('the address takes the place of the buttons with a fade, and has the focus at once', async () => {
    const editor = pageEditor('正文一段\n')
    await mount(editor, <SelectionBubble editor={editor} bar={false} />)
    await act(async () => void editor.commands.setTextSelection({ from: 1, to: 3 }))
    await later(300)
    played = []
    await click(panel()!.querySelector('button[aria-label="链接"]')!)
    expect(document.activeElement).toBe(panel()!.querySelector('input'))
    expect(played.filter((p) => p.frames[0]!.opacity === 0)).toHaveLength(1)
  })
})

describe('the suggestions of a field', () => {
  function Tags() {
    const [values, setValues] = useState<string[]>([])
    const used = ['甲', '乙', '乙二'].map((value) => ({ value, pages: 1 }))
    return (
      <ChipInput
        values={values}
        onChange={setValues}
        used={used}
        icon={null}
        placeholder="标签"
        label="标签"
        removeLabel={(v) => v}
      />
    )
  }
  const field = () => document.querySelector<HTMLInputElement>('input')!
  const list = () => document.querySelector<HTMLElement>('[role="listbox"]')
  const open = async () => {
    await mount(pageEditor(''), <Tags />)
    await act(async () => field().focus())
  }
  const popped = () => played.filter((p) => String(p.frames[0]!.transform).startsWith('scale'))
  const type = (text: string) =>
    act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(field(), text)
      field().dispatchEvent(new InputEvent('input', { bubbles: true }))
    })

  it('come in with the focus, once, and go out with it', async () => {
    await open()
    expect(popped().map((p) => p.el)).toEqual([list()])
    played = []
    await act(async () => field().blur())
    expect(list()).toBeNull()
    expect(ghosts()).toHaveLength(1)
    expect(ghosts()[0]!.id).toBe('')
    end()
    expect(ghosts()).toEqual([])
  })

  it('stay still while they are filtered, also where none is left and some are again', async () => {
    await open()
    played = []
    await type('乙')
    await type('乙丙')
    expect(list()).toBeNull()
    await type('乙')
    expect(list()).not.toBeNull()
    expect(popped()).toEqual([])
    expect(ghosts()).toEqual([])
  })
})

describe('blocks that change places', () => {
  // Each block is 40 px high, and each row of a table.
  function layOut(editor: Editor) {
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(40)
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      const rows = [...editor.view.dom.querySelectorAll('tr, p, h1')].filter(
        (el) => !el.closest('tr') || el.matches('tr'),
      )
      const at = rows.findIndex((el) => el === this || this.contains(el))
      return new DOMRect(0, this === editor.view.dom ? 0 : Math.max(0, at) * 40, 100, 40)
    })
  }
  const moves = () => played.map((p) => [p.el.textContent, p.frames[0]!.transform])

  it('go there in opposite directions when one is moved', async () => {
    const editor = pageEditor('甲\n\n乙\n\n丙\n')
    await mount(editor)
    layOut(editor)
    await act(async () => void actOnBlock(editor, blockAt(editor.state.doc.resolve(1))!, 'down'))
    expect(editor.state.doc.textContent).toBe('乙甲丙')
    expect(moves()).toEqual([
      ['乙', 'translateY(40px)'],
      ['甲', 'translateY(-40px)'],
    ])
    expect(played.every((p) => p.ms === MS.base)).toBe(true)
  })

  it('close the gap of one that is deleted, and make room for a copy', async () => {
    const editor = pageEditor('甲\n\n乙\n\n丙\n')
    await mount(editor)
    layOut(editor)
    await act(async () => void actOnBlock(editor, blockAt(editor.state.doc.resolve(1))!, 'duplicate'))
    expect(moves()).toEqual([
      ['乙', 'translateY(-40px)'],
      ['丙', 'translateY(-40px)'],
    ])
    played = []
    await act(async () => void actOnBlock(editor, blockAt(editor.state.doc.resolve(1))!, 'delete'))
    expect(moves().slice(-2)).toEqual([
      ['乙', 'translateY(40px)'],
      ['丙', 'translateY(40px)'],
    ])
  })

  it('in a table the rows go, and what is under it', async () => {
    const editor = pageEditor('| 甲 |\n| - |\n| 乙 |\n| 丙 |\n\n下\n')
    await mount(editor)
    layOut(editor)
    await act(async () => void insertRow(editor, { tablePos: 0, row: 1, col: 0 }, 'before'))
    expect(moves()).toEqual([
      ['乙', 'translateY(-40px)'],
      ['丙', 'translateY(-40px)'],
      ['下', 'translateY(-40px)'],
    ])
  })

  it('typing and Undo move nothing', async () => {
    const editor = pageEditor('甲\n\n乙\n')
    await mount(editor)
    layOut(editor)
    await act(async () => void actOnBlock(editor, blockAt(editor.state.doc.resolve(1))!, 'down'))
    played = []
    await act(async () => void editor.commands.insertContent('字'))
    await act(async () => void editor.commands.undo())
    await act(async () => void editor.commands.undo())
    expect(played).toEqual([])
  })
})

describe('the source of a diagram', () => {
  it('opens and closes its room, and is the same element all the time', async () => {
    const editor = pageEditor('```mermaid\ngraph TD\n```\n')
    await mount(editor)
    const code = document.querySelector<HTMLElement>('.pb-code pre')!
    const press = () => click(document.querySelector('.pb-code-bar button[aria-pressed]')!)
    await vi.waitFor(() => expect(document.querySelector('.pb-diagram img')).not.toBeNull(), { timeout: 5_000 })
    expect(code.hidden).toBe(true)
    await press()
    expect(code.hidden).toBe(false)
    expect(played.find((p) => p.el === code)).toMatchObject({ ms: MS.base, id: ROOM })
    played = []
    await press()
    expect(code.hidden).toBe(true)
    // Seen until it is shut.
    expect(code.style.display).toBe('block')
    expect(played.find((p) => p.el === code)).toMatchObject({ ms: MS.fast })
    end()
    expect(code.style.display).toBe('')
    expect(document.querySelector('.pb-code pre')).toBe(code)
  })
})

describe('the source of a formula', () => {
  it('has the focus at once, while its room opens', async () => {
    const editor = pageEditor('$$\nx\n$$\n')
    await mount(editor)
    await click(document.querySelector('.pb-math-block .pb-math-view')!)
    expect(document.activeElement).toBe(document.querySelector('.pb-math-block textarea'))
    expect(played.some((p) => p.id === ROOM)).toBe(true)
  })
})

describe('a picture', () => {
  const picture = (complete: boolean) => {
    const img = document.createElement('img')
    Object.defineProperty(img, 'complete', { value: complete })
    comesIn(img)
    return img
  }
  const has = (img: HTMLElement) => ['data-coming', 'data-came'].filter((a) => img.hasAttribute(a))

  it('that is still to come fades in when it is there, once', () => {
    const img = picture(false)
    expect(has(img)).toEqual(['data-coming'])
    img.dispatchEvent(new Event('load'))
    expect(has(img)).toEqual(['data-came'])
  })
  it('that cannot be shown is not hidden', () => {
    const img = picture(false)
    img.dispatchEvent(new Event('error'))
    expect(has(img)).toEqual([])
  })
  it('that is there already does not, nor does one with less motion', () => {
    const img = picture(true)
    img.dispatchEvent(new Event('load'))
    expect(has(img)).toEqual([])
    less = true
    expect(has(picture(false))).toEqual([])
  })
})
