// @vitest-environment jsdom
import { act, type ReactNode } from 'react'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import BacklinksPanel from '@/components/editor/BacklinksPanel'
import { DropShortcut } from '@/components/drop/DropShortcut'
import { QuickCaptureProvider } from '@/components/layout/QuickCapture'
import { SearchDialogProvider } from '@/components/search/SearchDialog'
import { SidebarProvider, useSidebar } from '@/components/ui/sidebar'
import { installDomShims, locationText, mount, settle, type FxMounted } from '@/testing/harness'

// A shortcut the page listens for on the window leaves alone a key something nearer has already handled
// (preventDefault): Ctrl+B in the editor is bold, and not the sidebar as well.

beforeAll(installDomShims)

let m: FxMounted | undefined
afterEach(async () => {
  await m?.unmount()
  m = undefined
})

// The key as it reaches the window: from a field that took it, or from one that did not.
const key = async (init: KeyboardEventInit, taken: boolean) => {
  const field = document.createElement('div')
  document.body.appendChild(field)
  if (taken) field.addEventListener('keydown', (e) => e.preventDefault())
  await act(
    async () => void field.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init })),
  )
  await act(async () => void (await new Promise((r) => setTimeout(r, 50))))
  field.remove()
}

const open = async (ui: ReactNode, signIn = false) => {
  m = await mount(ui, {
    entries: ['/s/default/recent'],
    signIn,
    fixtures: { mode: signIn ? 'accounts' : 'single' },
  })
  await act(async () => void (await new Promise((r) => setTimeout(r, 100))))
}
const has = (selector: string) => document.querySelector(selector) !== null

function State() {
  return <output>{useSidebar().state}</output>
}

describe('a key that is already handled', () => {
  it('does not toggle the sidebar', async () => {
    await open(
      <SidebarProvider>
        <State />
      </SidebarProvider>,
    )
    const state = () => document.querySelector('output')!.textContent
    await key({ key: 'b', ctrlKey: true }, true)
    expect(state()).toBe('expanded')
    await key({ key: 'b', metaKey: true }, true)
    expect(state()).toBe('expanded')
    await key({ key: 'b', ctrlKey: true }, false)
    expect(state()).toBe('collapsed')
  })

  it('does not toggle the sidebar from inside an editor, where ⌘B is bold or nothing', async () => {
    await open(
      <SidebarProvider>
        <State />
      </SidebarProvider>,
    )
    // As in a code block: nothing there handles the key.
    const editor = document.createElement('div')
    editor.setAttribute('contenteditable', 'true')
    editor.innerHTML = '<pre><code>x</code></pre>'
    document.body.appendChild(editor)
    for (const init of [{ ctrlKey: true }, { metaKey: true }]) {
      const e = new KeyboardEvent('keydown', { key: 'b', bubbles: true, cancelable: true, ...init })
      await act(async () => void editor.querySelector('code')!.dispatchEvent(e))
      // Nor is it left to the browser, which would format the text itself or open its bookmarks.
      expect(e.defaultPrevented).toBe(true)
      expect(document.querySelector('output')!.textContent).toBe('expanded')
    }
    editor.remove()
  })

  it('does not open the search as well (Ctrl+K is the link box in the editor)', async () => {
    await open(<SearchDialogProvider>page</SearchDialogProvider>)
    await key({ key: 'k', ctrlKey: true }, true)
    expect(has('[data-search-dialog], [data-slot="search-dialog"]')).toBe(false)
    await key({ key: 'k', ctrlKey: true }, false)
    await settle(() => has('[data-slot="search-dialog"]'), 'the search')
  })

  it('does not open the quick note', async () => {
    await open(<QuickCaptureProvider>page</QuickCaptureProvider>)
    await key({ code: 'KeyN', altKey: true, shiftKey: true }, true)
    expect(has('[role="dialog"]')).toBe(false)
    await key({ code: 'KeyN', altKey: true, shiftKey: true }, false)
    await settle(() => has('[role="dialog"]'), 'the quick note')
  })

  it('does not go to the drop area', async () => {
    await open(<DropShortcut />, true)
    await key({ code: 'KeyD', altKey: true, shiftKey: true }, true)
    expect(locationText()).not.toContain('/drop')
    await key({ code: 'KeyD', altKey: true, shiftKey: true }, false)
    await settle(() => locationText().includes('/drop'), 'the drop area')
  })

  it('does not close the backlinks as well (Escape closed something in front)', async () => {
    const close = vi.fn()
    await open(<BacklinksPanel pageId="none" overlay onClose={close} />)
    await key({ key: 'Escape' }, true)
    expect(close).not.toHaveBeenCalled()
    await key({ key: 'Escape' }, false)
    expect(close).toHaveBeenCalledTimes(1)
  })
})
