// @vitest-environment jsdom
import { afterEach, beforeAll, describe, expect, it } from 'vitest'
import { createRoot, type Root } from 'react-dom/client'
import { act, type ReactNode } from 'react'
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog'
import { AlertDialog, AlertDialogContent, AlertDialogTitle } from '@/components/ui/alert-dialog'
import { Sheet, SheetContent, SheetTitle } from '@/components/ui/sheet'
import { installDomShims } from '@/testing/harness'

// A dialog that opens over another one gives the lower one a dim layer and its own backdrop, so the stack has depth.

beforeAll(installDomShims)

let m: { container: HTMLElement; root: Root } | undefined
async function mount(ui: ReactNode) {
  const container = document.createElement('div')
  document.body.appendChild(container)
  const root = createRoot(container)
  await act(async () => root.render(ui))
  m = { container, root }
}
afterEach(async () => {
  if (m) await act(async () => m!.root.unmount())
  m?.container.remove()
  m = undefined
  // What an unmounted dialog leaves to play its exit.
  for (const g of document.querySelectorAll('[data-exit-ghost]')) g.remove()
})

const popup = (slot: string, n: number) => document.querySelectorAll<HTMLElement>(`[data-slot="${slot}"]`)[n]

describe('stacked dialogs', () => {
  it('a dialog over a dialog dims the lower one and draws its own backdrop', async () => {
    await mount(
      <Dialog open>
        <DialogContent>
          <DialogTitle>Lower</DialogTitle>
          <Dialog open>
            <DialogContent>
              <DialogTitle>Upper</DialogTitle>
            </DialogContent>
          </Dialog>
        </DialogContent>
      </Dialog>,
    )
    expect(document.querySelectorAll('[data-slot="dialog-overlay"]').length).toBe(2)
    const lower = popup('dialog-content', 0)
    expect(lower.hasAttribute('data-nested-dialog-open')).toBe(true)
    expect(lower.className).toContain('data-nested-dialog-open:brightness-')
    expect(lower.className).toContain('data-nested-dialog-open:scale-')
    // The top one is not dimmed and stands out with a stronger shadow.
    const upper = popup('dialog-content', 1)
    expect(upper.hasAttribute('data-nested-dialog-open')).toBe(false)
    expect(upper.className).toContain('shadow-')
  })

  it('a lone dialog has no dimming', async () => {
    await mount(
      <Dialog open>
        <DialogContent>
          <DialogTitle>Only</DialogTitle>
        </DialogContent>
      </Dialog>,
    )
    expect(document.querySelectorAll('[data-slot="dialog-overlay"]').length).toBe(1)
    expect(popup('dialog-content', 0).hasAttribute('data-nested-dialog-open')).toBe(false)
  })

  it('a sheet over a dialog and an alert over a dialog do the same', async () => {
    await mount(
      <Dialog open>
        <DialogContent>
          <DialogTitle>Lower</DialogTitle>
          <Sheet open>
            <SheetContent side="bottom">
              <SheetTitle>Sheet</SheetTitle>
              <AlertDialog open>
                <AlertDialogContent>
                  <AlertDialogTitle>Alert</AlertDialogTitle>
                </AlertDialogContent>
              </AlertDialog>
            </SheetContent>
          </Sheet>
        </DialogContent>
      </Dialog>,
    )
    expect(popup('dialog-content', 0).hasAttribute('data-nested-dialog-open')).toBe(true)
    expect(popup('sheet-content', 0).hasAttribute('data-nested-dialog-open')).toBe(true)
    expect(popup('sheet-content', 0).className).toContain('data-nested-dialog-open:brightness-')
    expect(document.querySelectorAll('[data-slot="sheet-overlay"]').length).toBe(1)
    expect(document.querySelectorAll('[data-slot="alert-dialog-overlay"]').length).toBe(1)
  })
})

describe('focus in stacked dialogs', () => {
  const tab = (el: Element, shiftKey = false) =>
    act(
      async () =>
        void el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', shiftKey, bubbles: true, cancelable: true })),
    )

  it('Tab from the last control of the top dialog goes to its first, not to the page behind', async () => {
    await mount(
      <Dialog open>
        <DialogContent showCloseButton={false}>
          <DialogTitle>Lower</DialogTitle>
          <button data-testid="lower-a">a</button>
          <Dialog open>
            <DialogContent showCloseButton={false}>
              <DialogTitle>Upper</DialogTitle>
              <button data-testid="upper-a">a</button>
              <button data-testid="upper-b">b</button>
            </DialogContent>
          </Dialog>
        </DialogContent>
      </Dialog>,
    )
    const q = (id: string) => document.querySelector<HTMLElement>(`[data-testid="${id}"]`)!
    q('upper-b').focus()
    await tab(q('upper-b'))
    expect(document.activeElement).toBe(q('upper-a'))
    q('upper-a').focus()
    await tab(q('upper-a'), true)
    expect(document.activeElement).toBe(q('upper-b'))
    // In the middle Tab is the browser's own.
    const ev = new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true })
    q('upper-a').focus()
    q('upper-a').dispatchEvent(ev)
    expect(ev.defaultPrevented).toBe(false)
  })
})
