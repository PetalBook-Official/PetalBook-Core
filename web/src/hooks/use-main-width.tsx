import { createContext, useContext, useLayoutEffect, useState, useSyncExternalStore, type ReactNode } from 'react'

// The width of the main column, the page beside the sidebar. What the page shows inside it is decided by this width
// (a container query in CSS; here for what is decided in code, such as which rows a list is made of), not by the
// width of the screen, which on a tablet with the sidebar open is wider than the room the page has.
export class MainWidth {
  private listeners = new Set<() => void>()
  private el: HTMLElement | null = null
  // A width read by `attach` that the subscribers have not been told of (one that did not render again with it).
  private unsent = false
  width: number
  constructor(width = Infinity) {
    this.width = width
  }
  subscribe = (fn: () => void) => {
    this.listeners.add(fn)
    return () => void this.listeners.delete(fn)
  }
  set(width: number) {
    if (width === this.width && !this.unsent) return
    this.width = width
    this.unsent = false
    this.listeners.forEach((fn) => fn())
  }
  /** Reads a column it has not read yet, without telling anyone: for the render that is drawing the page now. */
  attach(el: HTMLElement | null, fallback = Infinity) {
    if (!el || el === this.el) return
    this.el = el
    const width = el.clientWidth || fallback
    if (width === this.width) return
    this.width = width
    this.unsent = true
  }
}

// Without a provider (a page on its own, a test) the room is not known and is taken as wide.
const Context = createContext(new MainWidth())

/** Measures `el` (the main column) and tells what is below it. Its width is known before the first frame is painted:
 *  before the column is there the screen's width stands for it (the column is never wider), it is read in the render
 *  in which the column arrives, and a change is read before the browser paints again. */
export function MainWidthProvider({ el, children }: { el: HTMLElement | null; children: ReactNode }) {
  const [store] = useState(() => new MainWidth(typeof window === 'undefined' ? Infinity : window.innerWidth))
  store.attach(el)
  useLayoutEffect(() => {
    if (!el) return
    const read = () => store.set(el.clientWidth || Infinity)
    read()
    if (typeof ResizeObserver === 'undefined') return
    const watch = new ResizeObserver(read)
    watch.observe(el)
    return () => watch.disconnect()
  }, [el, store])
  return <Context.Provider value={store}>{children}</Context.Provider>
}

/** A column inside the main one (a listing beside a side peek), measured the same way: the width the main column
 *  reports for what is inside the column (see MainWidthScope). While it cannot be measured it is as wide as the
 *  column around it. */
export function useColumnWidth(el: HTMLElement | null): MainWidth {
  const outer = useContext(Context)
  const [store] = useState(() => new MainWidth(outer.width))
  store.attach(el, outer.width)
  useLayoutEffect(() => {
    if (!el) return
    const read = () => store.set(el.clientWidth || outer.width)
    read()
    const unsubscribe = outer.subscribe(read)
    if (typeof ResizeObserver === 'undefined') return unsubscribe
    const watch = new ResizeObserver(read)
    watch.observe(el)
    return () => {
      unsubscribe()
      watch.disconnect()
    }
  }, [el, store, outer])
  return store
}

/** Gives what is inside the width of `store` (from useColumnWidth) as the main column's. */
export function MainWidthScope({ store, children }: { store: MainWidth; children: ReactNode }) {
  return <Context.Provider value={store}>{children}</Context.Provider>
}

/** The width of the main column (Infinity while it is not known). */
export function useMainWidth(): number {
  const store = useContext(Context)
  return useSyncExternalStore(
    store.subscribe,
    () => store.width,
    () => Infinity,
  )
}

/** Whether a column measured by useColumnWidth is narrower than `px`. */
export function useWidthBelow(store: MainWidth, px: number): boolean {
  return useSyncExternalStore(
    store.subscribe,
    () => store.width < px,
    () => false,
  )
}

/** Whether the main column is narrower than `px` (false while its width is not known). */
export function useMainBelow(px: number): boolean {
  const store = useContext(Context)
  return useSyncExternalStore(
    store.subscribe,
    () => store.width < px,
    () => false,
  )
}
