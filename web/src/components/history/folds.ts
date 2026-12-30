// Passages in which nothing changed, in one line each that opens them. Only the blocks next to a change stay.

import { Extension } from '@tiptap/core'
import type { Node } from '@tiptap/pm/model'
import { Plugin, PluginKey } from '@tiptap/pm/state'
import { Decoration, DecorationSet } from '@tiptap/pm/view'

const LISTS = ['bulletList', 'orderedList', 'taskList']

export interface Fold {
  from: number
  // Where each of its blocks begins and ends.
  blocks: [number, number][]
  inList: boolean
  // It was pressed: its blocks are shown.
  open?: true
}

function changed(node: Node): boolean {
  if (node.attrs.diff || node.marks.some((m) => m.type.name.startsWith('diff'))) return true
  let found = false
  node.forEach((child) => {
    found ||= changed(child)
  })
  return found
}

// `start`: where the content of `parent` begins.
export function foldsOf(parent: Node, start = 0): Fold[] {
  const all: { node: Node; at: number; changed: boolean }[] = []
  parent.forEach((node, offset) => all.push({ node, at: start + offset, changed: changed(node) }))
  const inList = LISTS.includes(parent.type.name)
  const folds: Fold[] = []
  let run: typeof all = []
  const close = () => {
    // One block takes no more room than the line in its place.
    if (run.length > 1) folds.push({ from: run[0].at, blocks: run.map((x) => [x.at, x.at + x.node.nodeSize]), inList })
    run = []
  }
  all.forEach((x, i) => {
    if (!x.changed && !all[i - 1]?.changed && !all[i + 1]?.changed) return void run.push(x)
    close()
    // (Of a list that is one of another kind now, every sign and number changed.)
    if (x.changed && LISTS.includes(x.node.type.name) && !x.node.attrs.diff) folds.push(...foldsOf(x.node, x.at + 1))
  })
  close()
  return folds
}

const key = new PluginKey<Fold[]>('folds')

export const Folds = Extension.create<{ label: (n: number, inList: boolean) => string }>({
  name: 'folds',
  addOptions: () => ({ label: (n) => String(n) }),
  addProseMirrorPlugins() {
    const { label } = this.options
    const line = (fold: Fold) => () => {
      const box = document.createElement(fold.inList ? 'li' : 'div')
      box.className = 'pb-fold'
      const words = label(fold.blocks.length, fold.inList)
      // The numbers of a list go on behind it.
      if (fold.inList) box.style.counterIncrement = `list-item ${fold.open ? 0 : fold.blocks.length}`
      if (fold.open) {
        // Where the keyboard goes on from when the button has gone.
        box.className = 'pb-fold sr-only'
        box.tabIndex = -1
        box.textContent = words
        box.dataset.opened = String(fold.from)
        return box
      }
      const button = document.createElement('button')
      button.type = 'button'
      button.textContent = words
      button.dataset.fold = String(fold.from)
      box.append(button)
      return box
    }
    return [
      new Plugin<Fold[]>({
        key,
        state: {
          init: (_, state) => foldsOf(state.doc),
          apply: (tr, folds) => {
            const open = tr.getMeta(key) as number | undefined
            if (open !== undefined) return folds.map((f) => (f.from === open ? { ...f, open: true } : f))
            return tr.docChanged ? foldsOf(tr.doc) : folds
          },
        },
        props: {
          decorations: (state) =>
            DecorationSet.create(
              state.doc,
              key.getState(state)!.flatMap((f) => [
                Decoration.widget(f.from, line(f), {
                  side: -1,
                  key: `fold-${f.from}-${f.blocks.length}-${!!f.open}`,
                  stopEvent: () => true,
                }),
                ...(f.open ? [] : f.blocks).map(([from, to]) => Decoration.node(from, to, { class: 'pb-folded' })),
              ]),
            ),
        },
        view: (view) => {
          const click = (e: MouseEvent) => {
            const at = (e.target as HTMLElement).closest<HTMLElement>('[data-fold]')?.dataset.fold
            if (at === undefined) return
            view.dispatch(view.state.tr.setMeta(key, Number(at)))
            view.dom.querySelector<HTMLElement>(`[data-opened="${at}"]`)?.focus({ preventScroll: true })
          }
          view.dom.addEventListener('click', click)
          return { destroy: () => view.dom.removeEventListener('click', click) }
        },
      }),
    ]
  },
})
