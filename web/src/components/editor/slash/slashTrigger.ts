// Typing `/` in a page (at the start of a block or after a space; `、` at the start of a block, what a Chinese
// input method writes for the key) opens a menu of what to insert or what to turn the block into. This file finds
// the trigger and hands the keys to the menu; the list and what a choice does are SlashMenu.tsx's and commands.ts's.
//
// It follows the picker of `[[` (pageLinkTrigger.ts), with one difference. An Android keyboard composes every word
// it types, so the letters after the slash arrive as composition text: once the menu is open that text still
// filters it. It does not open mid-composition (the text is not settled), and its keys and its choice wait
// for the composition to end, as the picker's.
//
// A `+` button opens the same menu without a slash: nothing is written, so an open menu is never saved, and one that is
// closed leaves the text and the undo history as they were. What is typed from there on filters, and stays when the menu
// is closed, as everything a person typed does.

import { Extension, type Editor } from '@tiptap/core'
import { Plugin, PluginKey, TextSelection, type EditorState, type Transaction } from '@tiptap/pm/state'
import type { EditorView } from '@tiptap/pm/view'

export interface SlashTrigger {
  // From the slash, or where the cursor was when a `+` was pressed, to the cursor: what a choice replaces.
  from: number
  to: number
  // What was typed there.
  query: string
  origin: 'typed' | 'button'
}

export interface SlashStorage {
  trigger: SlashTrigger | null
  listeners: Set<() => void>
  // The menu's handler for a key while it is open; true when it used the key.
  onKey: ((e: KeyboardEvent) => boolean) | null
  setKeyHandler: (fn: ((e: KeyboardEvent) => boolean) | null) => void
  // Closes the menu until it is asked for again (the typed text stays).
  dismiss: () => void
  // A choice is about to be made: the block that was added for the menu is not to go with it.
  settle: (on?: boolean) => void
}

// The menu of a `+` button: where the cursor was, with the text of the line before it. `block`: an empty block was added
// for the menu, and goes with it.
interface Asked {
  from: number
  before: string
  block: boolean
}
const key = new PluginKey<Asked | null>('slashMenu')
// A slash after a space (or at the start of the block) and up to 24 characters without a space.
const TRIGGER = /(?:^|\s)[/／]([^\s￼]{0,24})$/
// A 、 is also a Chinese comma: after it only letters and digits make a query (`、bt`), so that `、表` at the start
// of a line is text, and Enter there is a new line.
const TRIGGER_CJK = /^、([A-Za-z0-9]{0,24})$/

// What a `+` button's menu is filtered by (a slash typed into it all the same is not a part of that). The brackets of the
// page picker open that one instead.
const ASKED = /^[/／、]?((?!.*(?:\[\[|【【))[^\s￼]{0,24})$/

const beforeCursor = (state: EditorState) =>
  state.selection.$from.parent.textBetween(0, state.selection.$from.parentOffset, undefined, '￼')

// Where the button's menu is after a change: gone when the cursor or the text before it is another.
function askedAfter(tr: Transaction, was: Asked | null, state: EditorState): Asked | null {
  const meta = tr.getMeta(key) as { block: boolean } | null | undefined
  const { $from, empty } = state.selection
  if (meta) return { from: $from.pos, before: beforeCursor(state), block: meta.block }
  if (meta === null || !was || !empty || !$from.parent.isTextblock) return null
  const from = tr.mapping.map(was.from, -1)
  if (from < $from.start() || from > $from.pos) return null
  const line = beforeCursor(state)
  const at = from - $from.start()
  return line.slice(0, at) === was.before && ASKED.test(line.slice(at)) ? { ...was, from } : null
}

export const slashOf = (editor: Editor): SlashStorage =>
  (editor.storage as unknown as { slashMenu: SlashStorage }).slashMenu

export const SlashMenuTrigger = Extension.create<Record<string, never>, SlashStorage>({
  name: 'slashMenu',

  addStorage() {
    // (`this`, not a variable: the editor may hand out a copy of the storage.)
    return {
      trigger: null,
      listeners: new Set(),
      onKey: null,
      setKeyHandler(this: SlashStorage, fn: ((e: KeyboardEvent) => boolean) | null) {
        this.onKey = fn
      },
      dismiss: () => {},
      settle: () => {},
    } satisfies SlashStorage
  },

  addProseMirrorPlugins() {
    const storage = this.storage
    const editor = this.editor
    // Where the slash was when the person pressed Esc: not offered again there.
    let dismissedAt = -1
    // The menu that is open came with an empty block.
    let block = false
    let settled = false

    // Closed with nothing typed: the block goes again. Later than the update that closed it: a view does not take
    // transactions in its own update.
    const takeBack = (view: EditorView, from: number) =>
      queueMicrotask(() => {
        if (view.isDestroyed || !view.editable) return
        const { tr } = view.state
        if (from > tr.doc.content.size) return
        const $p = tr.doc.resolve(from)
        if ($p.parent.type.name !== 'paragraph' || $p.parent.content.size > 0 || $p.depth === 0) return
        const item = $p.depth >= 2 ? $p.node($p.depth - 1) : null
        const inItem = item && (item.type.name === 'listItem' || item.type.name === 'taskItem')
        if (inItem && item.childCount === 1) tr.delete($p.before($p.depth - 1), $p.after($p.depth - 1))
        else if (!inItem) tr.delete($p.before(), $p.after())
        view.dispatch(tr.setMeta('addToHistory', false))
      })

    const set = (view: EditorView, next: SlashTrigger | null) => {
      const a = storage.trigger
      if (a === next || (a && next && a.from === next.from && a.to === next.to && a.query === next.query)) return
      storage.trigger = next
      if (a && !next && block && a.query === '' && !settled) takeBack(view, a.from)
      if (!next) settled = false
      storage.listeners.forEach((l) => l())
    }

    const evaluate = (view: EditorView) => {
      // Mid-composition the text is not settled, so a menu does not open; one that is open follows it.
      // (A button's opens: an Android keyboard is composing nearly always.)
      const { state } = view
      const asked = key.getState(state) ?? null
      if (view.composing && !storage.trigger && !asked) return
      const sel = state.selection
      if (!view.editable || !sel.empty) return set(view, null)
      const $from = sel.$from
      if (!$from.parent.isTextblock || $from.parent.type.spec.code || $from.marks().some((m) => m.type.name === 'code'))
        return set(view, null)
      // Only one list is open at a time: the page picker has the brackets.
      const picker = (editor.storage as unknown as { pageLinkPicker?: { trigger: unknown } }).pageLinkPicker
      if (picker?.trigger) return set(view, null)
      const before = beforeCursor(state)
      if (asked) {
        if (!storage.trigger) {
          block = asked.block
          settled = false
        }
        const query = ASKED.exec(before.slice(asked.from - $from.start()))?.[1] ?? ''
        return set(view, { from: asked.from, to: sel.from, query, origin: 'button' })
      }
      const m = TRIGGER.exec(before) ?? TRIGGER_CJK.exec(before)
      if (!m) {
        dismissedAt = -1
        return set(view, null)
      }
      const from = $from.start() + before.length - m[1].length - 1
      if (from === dismissedAt) return set(view, null)
      block = false
      set(view, { from, to: sel.from, query: m[1], origin: 'typed' })
    }

    const close = (view: EditorView) => {
      if (storage.trigger) dismissedAt = storage.trigger.from
      if (key.getState(view.state)) view.dispatch(view.state.tr.setMeta(key, null))
      set(view, null)
    }
    // Nothing typed into a button's menu yet: what would take a letter away closes the menu, and takes none.
    const untouched = () => storage.trigger?.origin === 'button' && storage.trigger.from === storage.trigger.to

    return [
      new Plugin<Asked | null>({
        key,
        state: {
          init: () => null,
          apply: (tr, was, _old, state) => askedAfter(tr, was, state),
        },
        view: (view) => {
          storage.dismiss = () => close(view)
          storage.settle = (on = true) => {
            settled = on
          }
          evaluate(view)
          return {
            update: (v) => evaluate(v),
            // (Also when the editor rebuilds its plugin views: whatever opens is found again by the next one.)
            destroy: () => {
              settled = true
              set(view, null)
            },
          }
        },
        props: {
          handleKeyDown: (view, e) => {
            if (!storage.trigger || !storage.onKey) return false
            // Keys of an input method (Enter that picks a candidate, arrows in its list) are not ours.
            if (view.composing || e.isComposing || e.keyCode === 229) return false
            if (e.key === 'Backspace' && untouched()) {
              close(view)
              return true
            }
            return storage.onKey(e)
          },
          handleDOMEvents: {
            compositionend: (view) => {
              // The editor has read the composed text by the next turn.
              setTimeout(() => !view.isDestroyed && evaluate(view), 0)
              return false
            },
            beforeinput: (view, e) => {
              if (e.inputType !== 'deleteContentBackward' || !e.cancelable || !untouched()) return false
              e.preventDefault()
              close(view)
              return true
            },
            blur: (view) => {
              if (key.getState(view.state)) close(view)
              else set(view, null)
              return false
            },
          },
        },
      }),
    ]
  },
})

// A transaction that opens the menu at its cursor. `block`: it adds an empty block for that, which goes when the menu is
// closed with nothing typed. Neither is a step of Undo.
export const opensSlashMenu = (tr: Transaction, block = false) =>
  tr.setMeta(key, { block }).setMeta('addToHistory', false)

// Opens the menu at the cursor: what the `+` buttons do. Not in code.
export function openSlashMenu(editor: Editor): boolean {
  const { $to, empty } = editor.state.selection
  if (!editor.isEditable || !$to.parent.isTextblock || $to.parent.type.spec.code) return false
  if ($to.marks().some((m) => m.type.name === 'code')) return false
  editor.commands.focus()
  const { tr } = editor.state
  if (!empty) tr.setSelection(TextSelection.create(tr.doc, $to.pos))
  editor.view.dispatch(opensSlashMenu(tr))
  return true
}
