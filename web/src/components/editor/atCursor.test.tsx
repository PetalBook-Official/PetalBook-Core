// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { act } from 'react'
import { installWindowEdges } from '@/lib/windowEdges'
import { typeText } from '@/markdown/testTyping'
import { installFakeShell, type FakeShell } from '@/testing/fakeShell'
import { settle } from '@/testing/harness'
import { closeEditorPage, editorOf, installPageShims, openEditorPage } from './editorPageKit'

// Where the lists that open at the cursor (`/` and `[[`) stand: clear of what a shell reserves at the window's edges
// and of the on-screen keyboard. jsdom has no layout, so the cursor, the window and the view in it are given.

const view = Object.assign(new EventTarget(), { height: 678, width: 466, offsetTop: 0, scale: 1 })
const real = { width: window.innerWidth, height: window.innerHeight }
const size = (width: number, height: number) => {
  Object.defineProperty(window, 'innerWidth', { value: width, configurable: true, writable: true })
  Object.defineProperty(window, 'innerHeight', { value: height, configurable: true, writable: true })
}

let shell: FakeShell | undefined
let stop: (() => void) | undefined

beforeAll(installPageShims)
beforeEach(() => {
  localStorage.clear()
  size(466, 678)
  view.height = 678
  // The page's own height: no keyboard shrinks it.
  Object.defineProperty(document.documentElement, 'clientHeight', { value: 678, configurable: true })
  Object.defineProperty(window, 'visualViewport', { value: view, configurable: true })
})
afterEach(async () => {
  await closeEditorPage()
  await act(async () => stop?.())
  shell?.remove()
  stop = shell = undefined
  size(real.width, real.height)
  Reflect.deleteProperty(window, 'visualViewport')
  Reflect.deleteProperty(document.documentElement, 'clientHeight')
})

const reserve = (right: number, left: number) => {
  shell = installFakeShell({
    calls: ['statusbar.share'],
    events: ['insets'],
    controls: 'none',
    platform: 'ios',
    insets: { top: 16, right, bottom: 34, left },
  })
  stop = installWindowEdges()
}

async function openAt(text: '/' | '[[', cursor: { left: number; top: number }) {
  await openEditorPage('')
  const editor = editorOf()
  vi.spyOn(editor.view, 'coordsAtPos').mockReturnValue({ ...cursor, right: cursor.left, bottom: cursor.top + 20 })
  await act(async () => {
    editor.commands.focus('end')
    typeText(editor, text)
  })
  const id = text === '/' ? 'slash-menu' : 'page-link-picker'
  const list = () => document.querySelector<HTMLElement>(`[data-testid="${id}"]`)
  await settle(() => list() !== null, id)
  return list()!.style
}

const px = (v: string) => Number.parseFloat(v)

describe.each(['/', '[['] as const)('the list that %s opens', (text) => {
  it('stays clear of a strip reserved at the right', async () => {
    reserve(84, 0)
    const at = await openAt(text, { left: 400, top: 100 })
    expect(px(at.left) + px(at.maxWidth)).toBeLessThanOrEqual(466 - 89)
    expect(px(at.left)).toBeGreaterThanOrEqual(5)
  })

  it('stays clear of a strip reserved at the left', async () => {
    reserve(0, 84)
    const at = await openAt(text, { left: 20, top: 100 })
    expect(px(at.left)).toBe(89)
    expect(px(at.left) + px(at.maxWidth)).toBeLessThanOrEqual(466 - 5)
  })

  it('keeps 8 px from the sides where nothing is said to be reserved', async () => {
    size(320, 678)
    const at = await openAt(text, { left: 300, top: 100 })
    expect([px(at.left), px(at.maxWidth)]).toEqual([8, 304])
  })
})

// With a keyboard up, `/` is in the sheet above it (KeyboardBar), not at the cursor: these are `[[` alone.
describe('the list that [[ opens with a keyboard up', () => {
  it('goes above the line, no taller than the view, when a keyboard takes the room below', async () => {
    view.height = 378
    const at = await openAt('[[', { left: 40, top: 300 })
    // Its lower edge 6 px over the line, said from the top, which no toolbar of a browser moves.
    expect([px(at.top), at.transform]).toEqual([300 - 6, 'translateY(-100%)'])
    expect(px(at.maxHeight)).toBe(300 - 6 - 8)
  })

  // iOS shrinks `innerHeight` with the keyboard, while what is fixed still counts from the whole page's end.
  it('goes above the line where the keyboard shrinks innerHeight too', async () => {
    size(466, 378)
    view.height = 378
    const at = await openAt('[[', { left: 40, top: 300 })
    expect([px(at.top), at.transform]).toEqual([300 - 6, 'translateY(-100%)'])
    expect(px(at.maxHeight)).toBe(300 - 6 - 8)
  })

  it('stays below the line, ending above the keyboard, when there is more room there', async () => {
    view.height = 378
    const at = await openAt('[[', { left: 40, top: 60 })
    expect(px(at.top)).toBe(86)
    expect(px(at.top) + px(at.maxHeight)).toBeLessThanOrEqual(378 - 8)
  })
})

describe('over a keyboard', () => {
  // A phone on its side: 184 px are left, with the bar above the keyboard at 136.
  const low = async (top: number) => {
    size(852, 393)
    Object.defineProperty(document.documentElement, 'clientHeight', { value: 393, configurable: true })
    view.height = 184
    const at = await openAt('[[', { left: 100, top })
    return { at, list: document.querySelector<HTMLElement>('[data-testid="page-link-picker"]')! }
  }

  it('has the room down to the keyboard where three rows do not fit above the bar over it, and lower rows', async () => {
    const { at, list } = await low(8)
    expect(px(at.top) + px(at.maxHeight)).toBe(184 - 8)
    expect(list.hasAttribute('data-tight')).toBe(true)
  })

  it('ends below the bars at the top of the page', async () => {
    size(1194, 834)
    Object.defineProperty(document.documentElement, 'clientHeight', { value: 834, configurable: true })
    view.height = 354
    await openEditorPage('')
    const strip = document.querySelector<HTMLElement>('.bar-strip.sticky')!
    strip.style.cssText = 'position: sticky; top: 0px'
    strip.getBoundingClientRect = () => new DOMRect(0, 0, 800, 106)
    const editor = editorOf()
    vi.spyOn(editor.view, 'coordsAtPos').mockReturnValue({ left: 100, right: 100, top: 320, bottom: 340 })
    await act(async () => {
      editor.commands.focus('end')
      typeText(editor, '[[')
    })
    const list = () => document.querySelector<HTMLElement>('[data-testid="page-link-picker"]')
    await settle(() => list() !== null, 'the list')
    // Above the line: from where it ends, as high as it gets.
    expect(px(list()!.style.top) - px(list()!.style.maxHeight)).toBeGreaterThanOrEqual(106 + 8)
  })
})
