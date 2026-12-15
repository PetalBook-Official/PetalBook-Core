// @vitest-environment jsdom
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import { createRoot, type Root } from 'react-dom/client'
import { act, useState } from 'react'
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog'
import { installDomShims } from '@/testing/harness'
import { EXIT_MS, exitGhostSwitch } from './exitGhost'

// A dialog that its owner unmounts the moment it is closed still plays its exit: a copy stays, in the closed state,
// until the animation is over.

beforeAll(() => {
  installDomShims()
  exitGhostSwitch.off = false
})
afterAll(() => void (exitGhostSwitch.off = true))

let m: { container: HTMLElement; root: Root } | undefined
afterEach(async () => {
  if (m) await act(async () => m!.root.unmount())
  m?.container.remove()
  m = undefined
})

function Owner() {
  const [shown, setShown] = useState(true)
  return shown ? (
    <Dialog open onOpenChange={(o) => !o && setShown(false)}>
      <DialogContent>
        <DialogTitle>Hello</DialogTitle>
        <input type="password" defaultValue="hunter2" aria-label="pw" />
        <input type="text" defaultValue="secret name" aria-label="name" />
        <textarea defaultValue="private text" aria-label="notes" />
      </DialogContent>
    </Dialog>
  ) : null
}

const ghosts = () => [...document.querySelectorAll<HTMLElement>('[data-exit-ghost]')]

describe('closing a dialog its owner unmounts', () => {
  it('leaves its popup and backdrop in the closed state until the exit is over, inert and out of the way', async () => {
    const container = document.createElement('div')
    document.body.appendChild(container)
    const root = createRoot(container)
    m = { container, root }
    await act(async () => root.render(<Owner />))
    expect(ghosts()).toHaveLength(0)
    await act(async () => document.querySelector<HTMLElement>('[data-slot="dialog-close"]')!.click())
    // The real popup is gone; its copy plays the exit.
    const left = ghosts()
    expect(left.map((g) => g.dataset.slot).sort()).toEqual(['dialog-content', 'dialog-overlay'])
    for (const g of left) {
      expect(g.hasAttribute('data-open')).toBe(false)
      expect(g.hasAttribute('data-closed')).toBe(true)
      expect(g.hasAttribute('inert')).toBe(true)
      expect(g.style.pointerEvents).toBe('none')
    }
    expect(document.querySelectorAll('[role="dialog"]:not([data-exit-ghost])')).toHaveLength(0)
    await act(async () => void (await new Promise((r) => setTimeout(r, EXIT_MS + 50))))
    expect(ghosts()).toHaveLength(0)
  })

  it('the copy holds nothing typed and is no dialog to the page: no password, no values, no role', async () => {
    const container = document.createElement('div')
    document.body.appendChild(container)
    const root = createRoot(container)
    m = { container, root }
    await act(async () => root.render(<Owner />))
    const real = document.querySelector<HTMLInputElement>('input[aria-label="name"]')!
    real.value = 'typed after opening'
    await act(async () => document.querySelector<HTMLElement>('[data-slot="dialog-close"]')!.click())
    const ghost = document.querySelector<HTMLElement>('[data-slot="dialog-content"][data-exit-ghost]')!
    expect(ghost).not.toBeNull()
    expect(ghost.querySelector('input[type="password"]')).toBeNull()
    for (const f of ghost.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>('input, textarea')) {
      expect(f.value).toBe('')
      expect(f.getAttribute('value')).toBeNull()
      expect(f.textContent).toBe('')
    }
    expect(document.body.innerHTML).not.toContain('hunter2')
    expect(document.body.innerHTML).not.toContain('typed after opening')
    // What the page's shortcuts look for to know a dialog is open.
    expect(document.querySelector('[role="dialog"], [role="alertdialog"], [aria-modal]')).toBeNull()
    await act(async () => void (await new Promise((r) => setTimeout(r, EXIT_MS + 50))))
  })

  it('leaves nothing when the dialog is simply unmounted while closed, or never opened', async () => {
    const container = document.createElement('div')
    document.body.appendChild(container)
    const root = createRoot(container)
    m = { container, root }
    await act(async () =>
      root.render(
        <Dialog open={false}>
          <DialogContent>
            <DialogTitle>Hello</DialogTitle>
          </DialogContent>
        </Dialog>,
      ),
    )
    await act(async () => root.render(null))
    expect(ghosts()).toHaveLength(0)
  })
})
