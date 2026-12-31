// In an app a link to one of its own places is a control, not an address: held or dragged, the system would lift it out
// of the page with the address it stands for (petalbook://app/s/...). So such a link is not dragged, and index.css takes
// away the preview (`data-app` on <html>). A link that leaves the app keeps both: its address is what the text says. In
// a browser every link stays a link.
import { leadsElsewhere } from './publicAddress'
import { inShell } from './shell'

const link = (target: EventTarget | null) => (target instanceof Element ? target.closest('a[href]') : null)

const leaves = (a: Element) => leadsElsewhere(a.getAttribute('href')!)

// What is lifted is the link itself; a row that is dragged on purpose has a target of its own (`draggable`).
function onDragStart(e: DragEvent) {
  const a = link(e.target)
  if (a && a.getAttribute('draggable') !== 'true' && !leaves(a)) e.preventDefault()
}

// The style asks which links leave when a finger comes down, before the system's own wait is over.
function onTouchStart(e: TouchEvent) {
  const a = link(e.target)
  a?.toggleAttribute('data-away', leaves(a))
}

// Returns how to take it down again.
export function installOwnLinks(): () => void {
  if (!inShell()) return () => {}
  document.documentElement.toggleAttribute('data-app', true)
  document.addEventListener('dragstart', onDragStart, true)
  document.addEventListener('touchstart', onTouchStart, { capture: true, passive: true })
  return () => {
    document.documentElement.removeAttribute('data-app')
    document.removeEventListener('dragstart', onDragStart, true)
    document.removeEventListener('touchstart', onTouchStart, true)
  }
}
