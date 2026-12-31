// The headings of the page carry the id a link's `#` names them by (the anchors of lib/anchors.ts, the server's
// rule), so an address with `#anchor` can scroll to its heading. The ids are decorations: the document is not touched.

import { Extension, type Editor } from '@tiptap/core'
import { Plugin, PluginKey } from '@tiptap/pm/state'
import { Decoration, DecorationSet } from '@tiptap/pm/view'
import { headingsOfDoc } from '@/lib/anchors'
import { scrollerOf, viewOf } from '@/lib/keepPlace'

export interface HeadingAnchorsStorage {
  // Scrolls the heading with this anchor to the top of the view; false (and nothing moves) when there is none.
  scrollTo: (anchor: string) => boolean
}

export const headingAnchorsOf = (editor: Editor): HeadingAnchorsStorage | undefined =>
  (editor.storage as unknown as { headingAnchors?: HeadingAnchorsStorage }).headingAnchors

const key = new PluginKey<DecorationSet>('headingAnchors')

export const HeadingAnchors = Extension.create<Record<string, never>, HeadingAnchorsStorage>({
  name: 'headingAnchors',

  addStorage() {
    return { scrollTo: () => false }
  },

  onCreate() {
    this.storage.scrollTo = (anchor) => {
      const { view } = this.editor
      const found = headingsOfDoc(view.state.doc).find((h) => h.anchor === anchor)
      const dom = found ? view.nodeDOM(found.pos) : null
      // (Before the view is on the page there is nothing to scroll.)
      if (!(dom instanceof HTMLElement) || !dom.isConnected) return false
      dom.scrollIntoView({ block: 'start' })
      // How far down that is depends on the scroll padding, which is there while the text has the focus (keyboardShell):
      // just below the bars, either way.
      const at = dom.getBoundingClientRect()
      if (at.height > 0) {
        const scroller = scrollerOf(dom)
        const by = { top: at.top - viewOf(scroller).top - 8, behavior: 'instant' } as const
        if (scroller) scroller.scrollBy(by)
        else window.scrollBy(by)
      }
      return true
    }
  },

  addProseMirrorPlugins() {
    const build = (doc: Parameters<typeof headingsOfDoc>[0]) =>
      DecorationSet.create(
        doc,
        headingsOfDoc(doc).map((h) => Decoration.node(h.pos, h.pos + doc.nodeAt(h.pos)!.nodeSize, { id: h.anchor })),
      )
    return [
      new Plugin<DecorationSet>({
        key,
        state: {
          init: (_, state) => build(state.doc),
          // Only a change of the text can change an anchor.
          apply: (tr, set, _old, state) => (tr.docChanged ? build(state.doc) : set),
        },
        props: { decorations: (state) => key.getState(state) },
      }),
    ]
  },
})
