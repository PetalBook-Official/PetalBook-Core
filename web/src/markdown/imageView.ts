// How an image is drawn in the editor, not how it is stored.
//
// The page keeps the address as written (`/assets/<id>/x.jpg`); the browser has
// to be asked for the URL that serves it. A node view maps the address while
// drawing and nothing else: the document, the clipboard HTML (which uses the
// schema's own `renderHTML`) and the Markdown conversion all keep the original.

import Image, { type ImageOptions } from '@tiptap/extension-image'
import { watchPicture } from '@/lib/brokenPicture'
import { lastingAddress } from '@/lib/keptPicture'

export type ResolveSrc = (src: string) => string

export const MappedImage = Image.extend<ImageOptions & { resolveSrc?: ResolveSrc }>({
  // An address that is good in this window alone is never written into a page (lib/keptPicture).
  addAttributes() {
    const attributes = this.parent?.() as Record<string, object>
    return {
      ...attributes,
      src: { default: null, parseHTML: (el: HTMLElement) => lastingAddress(el.getAttribute('src') ?? '') },
    }
  },
  parseHTML() {
    const isLasting = (el: HTMLElement) => (lastingAddress(el.getAttribute('src') ?? '') === null ? false : null)
    return (this.parent?.() ?? []).map((rule) => ({ ...rule, getAttrs: isLasting }))
  },
  addNodeView() {
    const resolve = this.options.resolveSrc
    if (!resolve || typeof document === 'undefined') return null
    return ({ node }) => {
      // The frame holds the picture, and what stands for it when it cannot be shown.
      const frame = document.createElement('span')
      frame.className = 'pb-picture'
      const img = frame.appendChild(document.createElement('img'))
      const set = (name: string, value: unknown) => {
        if (value === null || value === undefined || value === '') img.removeAttribute(name)
        else img.setAttribute(name, String(value))
      }
      const watched = watchPicture(frame, img)
      const paint = (attrs: Record<string, unknown>) => {
        const src = typeof attrs.src === 'string' ? resolve(attrs.src) : null
        // Another change (the description) leaves what is shown as it is: a file is not asked for again.
        if (src !== watched.address()) {
          watched.reset()
          set('src', src)
        }
        set('alt', attrs.alt)
        set('title', attrs.title)
        set('width', attrs.width)
        set('height', attrs.height)
      }
      paint(node.attrs)
      return {
        dom: frame,
        // A press on the button is the button's, not the editor's.
        stopEvent: (e) => e.target instanceof Element && !!e.target.closest('button'),
        // What the box draws is no change of the page.
        ignoreMutation: () => true,
        destroy: () => watched.stop(),
        update: (updated) => {
          if (updated.type !== node.type) return false
          paint(updated.attrs)
          return true
        },
      }
    }
  },
})
