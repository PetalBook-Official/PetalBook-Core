import { useEffect, type RefObject } from 'react'

// What can take the focus with Tab.
const TABBABLE =
  'a[href], area[href], button, input, select, textarea, iframe, summary, [tabindex], [contenteditable="true"], audio[controls], video[controls]'

/** The elements Tab reaches inside `root`, in order. */
export function tabbablesIn(root: HTMLElement): HTMLElement[] {
  return [...root.querySelectorAll<HTMLElement>(TABBABLE)].filter((el) => {
    if (el.tabIndex < 0 || (el as HTMLButtonElement).disabled) return false
    if (el.closest('[inert], [hidden]')) return false
    if (el instanceof HTMLInputElement && el.type === 'hidden') return false
    // Drawn at all: a closed part of the page is not reached.
    return typeof el.checkVisibility !== 'function' || el.checkVisibility()
  })
}

/** Makes `panel` modal where it stands, without moving it in the page: while `active`, everything outside it (and
 *  outside `keep`, such as its backdrop) is `inert`, so it cannot be focused, clicked or read, and Tab and Shift-Tab go
 *  round inside it. Live regions (the notices) are left as they are. Whatever is added to the page afterwards (the
 *  menus, lists and dialogs the panel opens, drawn at the end of the page) is not touched, so they work. Moving the
 *  panel in the page would open whatever it holds again; this way a panel can switch between modal and not in place.
 *  For a dialog that can move, use the app's Dialog or Sheet. */
export function useModalScope(
  panel: RefObject<HTMLElement | null>,
  keep: RefObject<HTMLElement | null>[],
  active: boolean,
) {
  useEffect(() => {
    const el = panel.current
    if (!active || !el) return
    const avoid = [el, ...keep.map((r) => r.current), ...document.querySelectorAll<HTMLElement>('[aria-live]')].filter(
      (x): x is HTMLElement => x !== null,
    )
    // Each avoided element and the elements above it: everything else, from the body down, is made inert.
    const path = new Set<Node>()
    for (const a of avoid) for (let n: Node | null = a; n && !path.has(n); n = n.parentNode) path.add(n)
    const marked: Element[] = []
    const walk = (parent: Element) => {
      for (const child of parent.children) {
        if (avoid.includes(child as HTMLElement)) continue
        if (path.has(child)) walk(child)
        else if (child.localName !== 'script' && !child.hasAttribute('inert')) {
          child.setAttribute('inert', '')
          marked.push(child)
        }
      }
    }
    walk(document.body)

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Tab' || e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey) return
      const all = tabbablesIn(el)
      if (all.length === 0) return
      const active = document.activeElement
      const at = all.indexOf(active as HTMLElement)
      // From the panel itself, or from either end, round to the other end; between them the browser moves the focus.
      const fromPanel = active === el
      const next = e.shiftKey
        ? fromPanel || at === 0
          ? all[all.length - 1]
          : null
        : fromPanel || at === all.length - 1
          ? all[0]
          : null
      if (!next) return
      e.preventDefault()
      next.focus()
    }
    el.addEventListener('keydown', onKeyDown)
    return () => {
      el.removeEventListener('keydown', onKeyDown)
      for (const m of marked) m.removeAttribute('inert')
    }
    // `keep` is read when the panel becomes modal.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, panel])
}
