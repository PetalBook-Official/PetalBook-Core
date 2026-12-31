// @vitest-environment jsdom
import { afterEach, beforeAll, describe, expect, it } from 'vitest'
import { createRoot, type Root } from 'react-dom/client'
import { act, type ReactNode } from 'react'
import { AlertDialog, AlertDialogContent, AlertDialogHeader, AlertDialogTitle } from '@/components/ui/alert-dialog'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Sheet, SheetContent, SheetHeader, SheetTitle } from '@/components/ui/sheet'
import { installDomShims } from '@/testing/harness'
// Node's own module: the web app has no Node typings, and the test runs in Node.
// @ts-expect-error TS2591
import { readFileSync } from 'node:fs'

// The title and the close button of a layer stay at its top while what it holds scrolls. jsdom lays nothing out: these
// hold the parts of that in place, and a browser measures it.

beforeAll(installDomShims)

const edges = readFileSync('src/edges.css', 'utf8') as string

let root: Root | undefined
async function mount(ui: ReactNode) {
  root = createRoot(document.body.appendChild(document.createElement('div')))
  await act(async () => root!.render(ui))
}
afterEach(async () => {
  await act(async () => root?.unmount())
  document.body.innerHTML = ''
})

const q = (slot: string) => document.querySelector<HTMLElement>(`[data-slot="${slot}"]`)!
const classes = (slot: string) => q(slot).className.split(' ')

describe('the head of a layer', () => {
  it('sticks in a dialog, on a ground that reaches the top, and the close button with it', async () => {
    await mount(
      <Dialog open>
        <DialogContent sheet>
          <form className="grid gap-4">
            <DialogHeader>
              <DialogTitle>Head</DialogTitle>
            </DialogHeader>
            <input aria-label="field" />
          </form>
        </DialogContent>
      </Dialog>,
    )
    expect(classes('dialog-header')).toEqual(
      expect.arrayContaining(['sticky', 'top-0', 'z-10', 'before:-top-4', 'before:bg-popover']),
    )
    // A sticky thing is held by its row in a grid: neither the dialog nor the form around the head is one.
    expect(classes('dialog-content')).toContain('flex-col')
    expect(classes('dialog-content')).not.toContain('grid')
    expect(edges).toMatch(/:has\(> \[data-slot\$="dialog-header"\]\)[^{]*\{\s*display: flex;\s*flex-direction: column;/)
    // Seen first, and still after what it closes for the keyboard.
    const corner = q('layer-corner')
    expect(corner.contains(q('dialog-close'))).toBe(true)
    expect(corner.className.split(' ')).toEqual(expect.arrayContaining(['sticky', 'order-first', 'h-0']))
    expect(q('dialog-content').lastElementChild).toBe(corner)
  })

  it('sticks in a question and in a sheet', async () => {
    await mount(
      <>
        <AlertDialog open>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Question</AlertDialogTitle>
            </AlertDialogHeader>
          </AlertDialogContent>
        </AlertDialog>
        <Sheet open>
          <SheetContent>
            <SheetHeader>
              <SheetTitle>Panel</SheetTitle>
            </SheetHeader>
          </SheetContent>
        </Sheet>
      </>,
    )
    expect(classes('alert-dialog-header')).toEqual(expect.arrayContaining(['sticky', 'top-0']))
    expect(classes('alert-dialog-content')).not.toContain('grid')
    expect(classes('sheet-header')).toEqual(expect.arrayContaining(['sticky', 'top-0', 'bg-popover']))
    expect(q('layer-corner').contains(q('sheet-close'))).toBe(true)
  })

  // One that a head may lie over is neither seen nor pressed.
  it('has every close button in the corner that stays above the head', () => {
    const files = import.meta.glob('/src/**/*.tsx', { query: '?raw', import: 'default', eager: true }) as Record<
      string,
      string
    >
    const own = Object.entries(files).filter(([, text]) => /absolute top-[\d.]+ right-\(--press-side\)/.test(text))
    expect(own.length).toBeGreaterThan(2)
    for (const [file, text] of own)
      expect(text, file).toMatch(/<CornerRoom>[\s\S]*absolute top-[\d.]+ right-\(--press-side\)[\s\S]*<\/CornerRoom>/)
  })

  it('leaves only the title standing where the room is low', () => {
    // The ground of the head goes with its box, or it covers the dialog.
    expect(edges.match(/dialog-header"\]::before,[^{]*dialog-header"\]::after \{\s*display: none/g)).toHaveLength(2)
    expect(edges).toMatch(/\(height < 30rem\)[\s\S]*dialog-header[\s\S]*display: contents/)
    expect(edges).toMatch(/data-keyboard[^{]*\[data-slot\$="dialog-header"\][^{]*\{\s*display: contents/)
  })

  it('fades what scrolls under it, once something is there, with the one fade there is', async () => {
    await mount(
      <Dialog open>
        <DialogContent sheet>
          <DialogHeader>
            <DialogTitle>Head</DialogTitle>
          </DialogHeader>
          <textarea aria-label="field" />
          <p>words</p>
        </DialogContent>
      </Dialog>,
    )
    const head = q('dialog-header')
    const scroll = (el: Element, top: number) => {
      el.scrollTop = top
      el.dispatchEvent(new Event('scroll'))
    }
    expect(classes('dialog-header')).toContain('pb-fade-under')
    expect(head.hasAttribute('data-scrolled')).toBe(false)
    scroll(q('dialog-content'), 30)
    expect(head.hasAttribute('data-scrolled')).toBe(true)
    scroll(q('dialog-content'), 0)
    expect(head.hasAttribute('data-scrolled')).toBe(false)
    // The bars at the top and a low window's title draw the same one.
    const bars = readFileSync('src/bars.css', 'utf8') as string
    const motion = readFileSync('src/motion.css', 'utf8') as string
    expect(motion.match(/@utility pb-fade-under \{/g)).toHaveLength(1)
    expect(bars).toMatch(/\.bar-strip \{\s*@apply pb-fade-under;/)
    expect(edges).toMatch(/@utility pb-low-title \{[^}]*@apply pb-fade-under;/)
  })
})
