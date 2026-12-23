import { useEffect, useRef, type KeyboardEvent, type RefObject } from 'react'

// A toolbar is one stop in the Tab order: the arrow keys move between its controls, Home and End go to the ends, and
// Tab leaves it. The control last used (or the first, before any) is the one in the Tab order, the others are -1.
// (What is only drawn to be measured, or is leaving, is inert.)
const CONTROLS = 'button:not(:disabled):not([aria-hidden="true"]):not([inert] *)'

const controls = (bar: HTMLElement) => Array.from(bar.querySelectorAll<HTMLElement>(CONTROLS))

export function useRovingToolbar(ref: RefObject<HTMLElement | null>) {
  // The control that had the focus last, while the focus is in the bar (or was taken from it by the control going
  // away: the browser then leaves it on the page body).
  const had = useRef<HTMLElement | null>(null)
  // Every render may have added or taken away controls (a group moved to the menu): the Tab stop is set again after
  // each, and stays on the control that has it while it is still there.
  useEffect(() => {
    const bar = ref.current
    if (!bar) return
    const all = controls(bar)
    // The button that had the focus has gone (it left the row on a resize): the focus goes to the button for what the
    // row has no room for, else to the last control, instead of being lost to the page.
    if (had.current && !had.current.isConnected) {
      had.current = null
      const active = document.activeElement
      if ((!active || active === document.body) && all.length > 0)
        (all.find((el) => el.hasAttribute('data-more')) ?? all[all.length - 1]).focus()
    }
    const current = all.find((el) => el.dataset.roving === 'true') ?? all[0]
    for (const el of all) {
      el.tabIndex = el === current ? 0 : -1
      if (el === current) el.dataset.roving = 'true'
      else delete el.dataset.roving
    }
  })
  useEffect(() => {
    const bar = ref.current
    if (!bar) return
    // Whatever takes the focus (a click, the arrow keys) becomes the Tab stop.
    const onFocus = (e: FocusEvent) => {
      const el = (e.target as HTMLElement | null)?.closest<HTMLElement>('button')
      if (!el || !bar.contains(el) || el.tabIndex === 0) return
      for (const other of controls(bar)) {
        other.tabIndex = other === el ? 0 : -1
        if (other === el) other.dataset.roving = 'true'
        else delete other.dataset.roving
      }
    }
    const onIn = (e: FocusEvent) => {
      had.current = (e.target as HTMLElement | null)?.closest<HTMLElement>('button') ?? null
      onFocus(e)
    }
    // The focus went somewhere else, on purpose: nothing to give back.
    const onOut = (e: FocusEvent) => {
      if (e.relatedTarget) had.current = null
    }
    const onPointer = (e: Event) => {
      if (!bar.contains(e.target as Node)) had.current = null
    }
    bar.addEventListener('focusin', onIn)
    bar.addEventListener('focusout', onOut)
    document.addEventListener('pointerdown', onPointer, true)
    return () => {
      bar.removeEventListener('focusin', onIn)
      bar.removeEventListener('focusout', onOut)
      document.removeEventListener('pointerdown', onPointer, true)
    }
  }, [ref])
}

export function onToolbarKeyDown(e: KeyboardEvent<HTMLElement>) {
  // Menus are drawn elsewhere in the page but their events come up the React tree: only keys on the bar itself.
  const bar = e.currentTarget
  if (!bar.contains(e.target as Node) || e.altKey || e.ctrlKey || e.metaKey) return
  const keys = ['ArrowRight', 'ArrowLeft', 'Home', 'End']
  if (!keys.includes(e.key)) return
  const all = controls(bar)
  if (all.length === 0) return
  const at = all.indexOf((e.target as HTMLElement).closest<HTMLElement>('button')!)
  const next =
    e.key === 'ArrowRight'
      ? at < 0
        ? 0
        : (at + 1) % all.length
      : e.key === 'ArrowLeft'
        ? at < 0
          ? all.length - 1
          : (at - 1 + all.length) % all.length
        : e.key === 'Home'
          ? 0
          : all.length - 1
  e.preventDefault()
  all[next].focus()
}
