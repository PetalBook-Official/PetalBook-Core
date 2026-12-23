// @vitest-environment jsdom
import { act, useState } from 'react'
import { afterEach, describe, expect, it } from 'vitest'
import { createRoot, type Root } from 'react-dom/client'
import { setWidth } from '@/testing/phoneApp'
import { ResponsiveDialog } from './ResponsiveDialog'

// A form that keeps what is typed in it itself, as the parts of a dialog do.
function Form() {
  const [name, setName] = useState('')
  return <input aria-label="name" value={name} onChange={(e) => setName(e.target.value)} />
}

let ui: Root | undefined
afterEach(async () => {
  await act(async () => ui?.unmount())
  document.body.innerHTML = ''
})

describe('a dialog that is a sheet on a phone', () => {
  it('keeps what was typed and the focus when the window is turned or folded', async () => {
    setWidth(390)
    ui = createRoot(document.body.appendChild(document.createElement('div')))
    await act(async () =>
      ui!.render(
        <ResponsiveDialog open onOpenChange={() => {}} title="Person" footer={<button>Save</button>}>
          <Form />
        </ResponsiveDialog>,
      ),
    )
    const field = document.querySelector<HTMLInputElement>('input')!
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(field, 'Lin')
      field.dispatchEvent(new Event('input', { bubbles: true }))
      field.focus()
    })
    for (const width of [844, 390]) {
      await act(async () => setWidth(width))
      const now = document.querySelector<HTMLInputElement>('input')!
      expect(now.value).toBe('Lin')
      expect(document.activeElement).toBe(now)
    }
  })
})
