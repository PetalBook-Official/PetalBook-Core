import type { Editor } from '@tiptap/core'
import { t } from '@/i18n'

// A tap into the text of a page that slides in (stillPage), before there is an editor to take it: the editor opens at that
// place. A phone brings its keyboard up only in the moment of a press, so a field that is not seen has the focus from then
// on, and what is typed until the editor is there goes into the text. A press on a button that needs the editor is kept as
// well, and the editor's own button is pressed for it. The last of them counts.
export class StillTap {
  private button: string | null = null
  private at: { x: number; y: number } | null = null
  private field: HTMLTextAreaElement | null = null

  /** `text` is where the text stands, on a page that may be on its way: the place is told from there. */
  press(text: Element, { clientX, clientY }: { clientX: number; clientY: number }) {
    this.button = null
    const box = text.getBoundingClientRect()
    this.at = { x: clientX - box.left, y: clientY - box.top }
    if (!this.field) {
      const field = document.createElement('textarea')
      field.dataset.slot = 'still-field'
      field.tabIndex = -1
      field.setAttribute('aria-label', t.editor.bodyLabel)
      // Where the press is, and with letters of a size that no phone enlarges: nothing scrolls or zooms to show it.
      Object.assign(field.style, {
        position: 'fixed',
        left: `${clientX}px`,
        top: `${clientY}px`,
        width: '1px',
        height: '1px',
        padding: '0',
        border: '0',
        opacity: '0',
        fontSize: '16px',
        pointerEvents: 'none',
      })
      this.field = document.body.appendChild(field)
    }
    this.field.focus({ preventScroll: true })
  }

  /** A button of the still page was pressed: `button` is a selector of the one it stands for. */
  keep(button: string) {
    this.drop()
    this.button = button
  }

  /** The editor is in the page, in the place of the text that was tapped. `shell` is what its bar and its page are in. */
  open(editor: Editor, shell: HTMLElement | null) {
    const pressed = this.button && shell?.querySelector<HTMLElement>(this.button)
    const { at, field } = this
    // (The person has gone on to something else.)
    if (at && field && document.activeElement === field && editor.isEditable) {
      const { view } = editor
      const box = view.dom.getBoundingClientRect()
      const found = view.posAtCoords({ left: box.left + at.x, top: box.top + at.y })
      if (found) editor.commands.setTextSelection(found.pos)
      if (field.value) view.dispatch(view.state.tr.insertText(field.value))
      view.focus()
    }
    this.drop()
    if (pressed) pressed.click()
  }

  drop() {
    this.button = null
    this.at = null
    this.field?.remove()
    this.field = null
  }
}
