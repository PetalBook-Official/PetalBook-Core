// What the person has typed into a field of the page and may not have sent, for whoever is about to close the page on
// their behalf (a restart of the desktop app, lib/appUpdate). The page editor sends and guards its own text, and a field
// marked `data-kept` keeps its text by itself: neither is counted.

type Field = HTMLInputElement | HTMLTextAreaElement
export type Typed = Map<Field, string>

const KINDS = ['text', 'email', 'url', 'tel']

function fieldOf(target: EventTarget | null): Field | null {
  if (!(target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement)) return null
  if (target instanceof HTMLInputElement && (!KINDS.includes(target.type) || target.role === 'combobox')) return null
  return target.closest('[data-kept], [data-editor-shell]') ? null : target
}

export function watchTyping(): { unsent: () => Typed; stop: () => void } {
  // What each field held before it was typed in.
  const before = new Map<Field, string>()
  const typed = new Set<Field>()
  const note = (e: Event) => {
    const field = fieldOf(e.target)
    if (!field) return
    if (!before.has(field)) before.set(field, e.type === 'input' ? '' : field.value)
    if (e.type === 'input') typed.add(field)
  }
  const events = ['focusin', 'beforeinput', 'input']
  events.forEach((name) => document.addEventListener(name, note, true))
  return {
    unsent: () => {
      const out: Typed = new Map()
      for (const field of before.keys()) {
        // Gone with its form or its page: there is nothing left to lose.
        if (!field.isConnected) {
          before.delete(field)
          typed.delete(field)
        } else if (typed.has(field) && !field.readOnly && field.value.trim() && field.value !== before.get(field))
          out.set(field, field.value)
      }
      return out
    },
    stop: () => events.forEach((name) => document.removeEventListener(name, note, true)),
  }
}
