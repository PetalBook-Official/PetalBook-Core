import { Editor } from '@tiptap/core'
import StarterKit from '@tiptap/starter-kit'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { useBarPlace } from './barPlace'

// A narrow touch window with the keyboard up: the bar is above it as soon as the page is written in.
vi.mock('@/hooks/use-mobile', () => ({ useIsMobile: () => true, useTouchPhone: () => true }))
vi.mock('@/hooks/use-visual-viewport', () => ({
  keyboardSeen: () => true,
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
