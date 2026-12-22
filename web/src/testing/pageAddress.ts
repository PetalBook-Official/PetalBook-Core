// Where the page of a test is: an app's own address, with its shell, or a browser's. Never imported by the app.

import { installFakeShell } from './fakeShell'

// The two places an app has its page: its own scheme, and the engine's local address.
export const APP_PAGES = ['petalbook://app/', 'http://127.0.0.1:4173/']

const jsdomOf = () => (globalThis as unknown as { jsdom: { reconfigure: (o: { url: string }) => void } }).jsdom

// Puts the page at `url`, in a shell unless told otherwise; returns the way back.
export function pageAt(url: string, { shell = true } = {}): () => void {
  const before = window.location.href
  jsdomOf().reconfigure({ url })
  const fake = shell ? installFakeShell() : null
  return () => {
    fake?.remove()
    jsdomOf().reconfigure({ url: before })
  }
}
