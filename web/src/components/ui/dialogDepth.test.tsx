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
    expect(lower.querySelector('[data-slot="dialog-dim"]')).not.toBeNull()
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
    expect(popup('dialog-content', 0).querySelector('[data-slot="dialog-dim"]')).not.toBeNull()
    expect(popup('sheet-content', 0).querySelector('[data-slot="sheet-dim"]')).not.toBeNull()
    expect(document.querySelectorAll('[data-slot="sheet-overlay"]').length).toBe(1)
    expect(document.querySelectorAll('[data-slot="alert-dialog-overlay"]').length).toBe(1)
  })
})
