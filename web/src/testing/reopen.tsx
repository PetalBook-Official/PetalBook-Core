import { act, useState, type ReactNode } from 'react'
import { click } from './harness'

// A dialog the test can close and open again, the way a page does with its own button.
export function Reopen({ children }: { children: (close: () => void) => ReactNode }) {
  const [open, setOpen] = useState(true)
  return (
    <>
      <button type="button" data-testid="reopen" onClick={() => setOpen(true)} />
      {open && children(() => setOpen(false))}
    </>
  )
}

export const reopen = () => click(document.querySelector('[data-testid="reopen"]'))

// Holds back the requests to one address, with `method`, until the test lets them go: for what happens meanwhile.
export function hold(method: string, path: RegExp) {
  let release!: () => void
  const gate = new Promise<void>((done) => (release = done))
  return {
    delay: (m: string, url: string) => (m === method && path.test(url) ? gate : 0),
    release: () => act(async () => release()),
  }
}
