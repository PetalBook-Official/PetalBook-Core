import { useEffect, type KeyboardEvent, type RefObject } from 'react'

// A toolbar is one stop in the Tab order: the arrow keys move between its controls, Home and End go to the ends, and
// Tab leaves it. The control last used (or the first, before any) is the one in the Tab order, the others are -1.
const CONTROLS = 'button:not(:disabled):not([aria-hidden="true"])'

const controls = (bar: HTMLElement) => Array.from(bar.querySelectorAll<HTMLElement>(CONTROLS))

export function useRovingToolbar(ref: RefObject<HTMLElement | null>) {
  // Every render may have added or taken away controls (a group moved to the menu): the Tab stop is set again after
  // each, and stays on the control that has it while it is still there.
  useEffect(() => {
    const bar = ref.current
    if (!bar) return
    const all = controls(bar)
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
    bar.addEventListener('focusin', onFocus)
    return () => bar.removeEventListener('focusin', onFocus)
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
