// The page that is open was made by a newer version (lib/pageFormat): the row at the top of the window says so
// (components/OfflineBar), for as long as such a page is there. From one of them to the next it stays, also while the
// next one is read.
import { useLayoutEffect, useRef, useSyncExternalStore } from 'react'

// Until another page can have come, and for how long one that is being read is waited for.
export const newerPace = { between: 400, reading: 2_000 }

// Of each open page: whether it is one; undefined: not known yet.
const open = new Map<object, boolean | undefined>()
let said = false
// What is said came or went with a page that is drawn for the first time in this very step.
let withPage = false
let timer: ReturnType<typeof setTimeout> | undefined
const listeners = new Set<() => void>()
function say(next: boolean) {
  if (said === next) return
  said = next
  listeners.forEach((fn) => fn())
}
function look() {
  clearTimeout(timer)
  const pages = [...open.values()]
  if (pages.includes(true)) return say(true)
  if (!said) return
  if (pages.length && !pages.includes(undefined)) return say(false)
  timer = setTimeout(() => say(false), pages.length ? newerPace.reading : newerPace.between)
}

export const newerPage = {
  get: () => said,
  subscribe: (fn: () => void) => {
    listeners.add(fn)
    return () => void listeners.delete(fn)
  },
  /** Whether what is said now is drawn together with its page, which then has its place from the start. */
  withPage: () => withPage,
}

/** Said by whatever shows a page. `page`: which one; `newer`: undefined until it is read. */
export function useNewerPage(page: string, newer: boolean | undefined) {
  const shown = useRef('')
  useLayoutEffect(() => {
    const me = {}
    open.set(me, newer)
    // (React draws what hangs on this before the step ends.)
    if (shown.current !== page && newer !== undefined) withPage = true
    shown.current = page
    look()
    queueMicrotask(() => void (withPage = false))
    return () => {
      open.delete(me)
      look()
    }
  }, [page, newer])
}
export const useNewerPageSaid = () => useSyncExternalStore(newerPage.subscribe, newerPage.get)

// What somebody typed on such a page and could not save is offered in the same row, to be copied. Of each open page: how
// to read it.
const texts = new Map<object, () => string>()
let kept: (() => string) | null = null
const textListeners = new Set<() => void>()
function lookAtTexts() {
  const next = [...texts.values()].at(-1) ?? null
  if (next === kept) return
  kept = next
  textListeners.forEach((fn) => fn())
}
/** Said by the page's editor. Null: there is none. */
export function useNewerText(text: (() => string) | null) {
  const latest = useRef(text)
  useLayoutEffect(() => {
    latest.current = text
  })
  const any = text !== null
  useLayoutEffect(() => {
    if (!any) return
    const me = {}
    texts.set(me, () => latest.current?.() ?? '')
    lookAtTexts()
    return () => {
      texts.delete(me)
      lookAtTexts()
    }
  }, [any])
}
/** It was copied: the row says again what it says without one, until the page is opened anew. */
export function doneWithText(text: () => string) {
  for (const [of, read] of texts) if (read === text) texts.delete(of)
  lookAtTexts()
}
const subscribeTexts = (fn: () => void) => {
  textListeners.add(fn)
  return () => void textListeners.delete(fn)
}
export const useNewerTextSaid = () => useSyncExternalStore(subscribeTexts, () => kept)
