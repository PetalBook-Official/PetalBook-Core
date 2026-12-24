import { Editor } from '@tiptap/core'
import StarterKit from '@tiptap/starter-kit'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { BAR_AHEAD_MS, useBarAhead, useBarPlace } from './barPlace'

// A narrow touch window with the keyboard up: the bar is above it as soon as the page is written in.
vi.mock('@/hooks/use-mobile', () => ({ useIsMobile: () => true, useTouchPhone: () => true }))
vi.mock('@/hooks/use-visual-viewport', () => ({
  keyboardSeen: () => false,
  useKeyboardOpen: () => true,
  useWindowTall: () => true,
}))

let editor: Editor
let root: Root
let page: HTMLElement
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
