import { expect } from 'vitest'

// A dialog whose title and buttons stay in view while `inside`, between them, scrolls (ui/dialog, `scroll`).
export function expectScrollingBody(dialog: HTMLElement, inside: HTMLElement[], button: HTMLElement) {
  const body = dialog.querySelector<HTMLElement>('[data-slot="dialog-body"]')
  expect(body).not.toBeNull()
  expect(body!.className).toContain('overflow-y-auto')
  for (const el of inside) expect(body!.contains(el)).toBe(true)
  const foot = dialog.querySelector('[data-slot="dialog-footer"]')!
  expect(foot.contains(button)).toBe(true)
  expect(body!.contains(foot)).toBe(false)
  expect(body!.querySelector('[data-slot="dialog-title"]')).toBeNull()
}

// Text with no control in it, in a part that scrolls: it takes the focus, so that the keys can scroll it.
export function expectReadByKeyboard(el: HTMLElement) {
  expect(el.tabIndex).toBe(0)
  expect(el.getAttribute('role')).toBe('group')
  expect(el.getAttribute('aria-label')).toBeTruthy()
}
