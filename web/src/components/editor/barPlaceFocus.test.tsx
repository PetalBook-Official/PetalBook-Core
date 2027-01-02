import { Editor } from '@tiptap/core'
import StarterKit from '@tiptap/starter-kit'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { installFakeShell, type FakeShell } from '@/testing/fakeShell'
import { BAR_AHEAD_MS, TOLD_MS, useBarAhead, useBarPlace } from './barPlace'

// A narrow touch window with the keyboard up: the bar is above it as soon as the page is written in.
vi.mock('@/hooks/use-mobile', () => ({ useIsMobile: () => true, useTouchPhone: () => true }))
const keyboard = vi.hoisted(() => ({ up: true }))
vi.mock('@/hooks/use-visual-viewport', () => ({
  keyboardSeen: () => false,
  useKeyboardOpen: () => keyboard.up,
  useWindowTall: () => true,
}))

let editor: Editor
let root: Root
let page: HTMLElement
beforeAll(() => {
  // jsdom measures no text; the editor does when the cursor is set.
  Range.prototype.getClientRects ??= () => [] as unknown as DOMRectList
  Range.prototype.getBoundingClientRect ??= () => new DOMRect()
})
beforeEach(() => {
  vi.useFakeTimers()
  const element = document.body.appendChild(document.createElement('div'))
  page = document.body.appendChild(document.createElement('div'))
  root = createRoot(page)
  editor = new Editor({ element, extensions: [StarterKit], content: '<p>Text</p>' })
})
afterEach(() => {
  act(() => root.unmount())
  editor.destroy()
  document.body.replaceChildren()
  vi.useRealTimers()
})

function Bar() {
  return useBarPlace(editor, true).place
}

describe('until a keyboard is there', () => {
  let shell: FakeShell | undefined
  beforeEach(() => {
    keyboard.up = false
  })
  afterEach(() => {
    act(() => root.render(null))
    keyboard.up = true
    shell?.remove()
    shell = undefined
  })
  const wait = (ms: number) => act(() => void vi.advanceTimersByTime(ms))
  const write = () => {
    act(() => root.render(<Bar />))
    act(() => editor.view.dom.focus())
    wait(1)
  }
  const app = () => (shell = installFakeShell({ platform: 'ios', place: 'account', events: ['keyboard'] }))
  const says = (height: number) => act(() => shell!.emit('keyboard', { height, duration: 383, curve: 'system' }))

  it('a browser is taken to have one of its own after a while', () => {
    write()
    wait(700)
    expect(page.textContent).toBe('none')
    wait(100)
    expect(page.textContent).toBe('keyboard')
  })

  // After a cold start the message came up to 1.9 s after the focus: the bar went to the bottom, and then to the keyboard.
  it('an app is waited for, which says when one comes', () => {
    app()
    write()
    wait(3000)
    expect(page.textContent).toBe('none')
    keyboard.up = true
    says(336)
    act(() => root.render(<Bar />))
    expect(page.textContent).toBe('keyboard')
  })

  it('an app that says that nothing is covered has the bar at the bottom', () => {
    app()
    write()
    wait(1500)
    says(0)
    wait(700)
    expect(page.textContent).toBe('none')
    wait(100)
    expect(page.textContent).toBe('keyboard')
  })

  it('a key that is not on the screen has it there at once', () => {
    app()
    write()
    wait(1500)
    const key = (code: string) =>
      act(() => void editor.view.dom.dispatchEvent(new KeyboardEvent('keydown', { code, bubbles: true })))
    key('')
    expect(page.textContent).toBe('none')
    key('ShiftLeft')
    expect(page.textContent).toBe('keyboard')
  })

  it('an app that says that there is another keyboard has it there at once, each time', () => {
    shell = installFakeShell({ platform: 'ios', place: 'account', events: ['keyboard', 'keyboard.hardware'] })
    write()
    wait(300)
    expect(page.textContent).toBe('none')
    act(() => shell!.emit('keyboard.hardware', { present: 'yes' }))
    expect(page.textContent).toBe('none')
    act(() => shell!.emit('keyboard.hardware', { present: true }))
    expect(page.textContent).toBe('keyboard')
    act(() => editor.view.dom.blur())
    wait(1)
    expect(page.textContent).toBe('none')
    // (Also for a page that was opened since: the shell need not say it again.)
    act(() => root.render(null))
    write()
    expect(page.textContent).toBe('keyboard')
    // It was taken away: the one on the screen is waited for again.
    act(() => editor.view.dom.blur())
    wait(1)
    act(() => shell!.emit('keyboard.hardware', { present: false }))
    write()
    wait(3000)
    expect(page.textContent).toBe('none')
  })

  it('an app that never says anything has it there in the end', () => {
    app()
    write()
    wait(TOLD_MS)
    expect(page.textContent).toBe('keyboard')
  })
})

it('is there for an editor that had the focus before the page began to listen', () => {
  // A press on the text while the page still slides in gives the editor the focus before that.
  editor.view.dom.focus()
  act(() => root.render(<Bar />))
  act(() => void vi.advanceTimersByTime(10))
  expect(page.textContent).toBe('keyboard')
})

it('is not there for an editor without the focus', () => {
  act(() => root.render(<Bar />))
  act(() => void vi.advanceTimersByTime(10))
  expect(page.textContent).toBe('none')
})

// Drawn as the keyboard comes, the bar takes the first frames of that movement.
it('is made ahead of the keyboard, not while that may be on its way, and anew once it has been up', () => {
  function Ahead({ up }: { up: boolean }) {
    return String(useBarAhead(true, up))
  }
  const show = (up: boolean) => act(() => root.render(<Ahead up={up} />))
  const wait = (ms = BAR_AHEAD_MS) => act(() => void vi.advanceTimersByTime(ms))
  show(false)
  wait(BAR_AHEAD_MS - 1)
  expect(page.textContent).toBe('false')
  editor.view.dom.focus()
  wait(1)
  expect(page.textContent).toBe('false')
  editor.view.dom.blur()
  wait()
  expect(page.textContent).toBe('true')
  show(true)
  expect(page.textContent).toBe('true')
  show(false)
  expect(page.textContent).toBe('false')
  wait()
  expect(page.textContent).toBe('true')
})
