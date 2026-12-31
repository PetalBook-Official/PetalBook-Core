import { useLayoutEffect } from 'react'

// A secret that is shown once (a token, a one-time link or code) is on the screen: a shell that keeps pictures of pages
// is told so (`nav.page`'s `private`; docs/design/apps.md §7.6), in the commit that draws it, which is before it is
// painted. Whatever draws one says it with this hook: in a page, in a dialog over one, and in the settings.

// What is closed leaves a copy for as long as its exit takes (exitGhost.ts), and the secret is seen on it.
export const LEFT_MS = 400

let shown = 0
let leaving: ReturnType<typeof setTimeout> | undefined
const told = new Set<() => void>()
const tell = () => told.forEach((f) => f())

/** Whether a secret is on the screen, or on its way off it. */
export const isPrivate = () => shown > 0 || leaving !== undefined
export function onPrivate(f: () => void): () => void {
  told.add(f)
  return () => void told.delete(f)
}

/** While `on`, what is drawn here is not to be pictured. */
export function usePrivate(on = true) {
  useLayoutEffect(() => {
    if (!on) return
    shown++
    clearTimeout(leaving)
    leaving = undefined
    tell()
    return () => {
      if (--shown > 0) return
      leaving = setTimeout(() => {
        leaving = undefined
        tell()
      }, LEFT_MS)
    }
  }, [on])
}
