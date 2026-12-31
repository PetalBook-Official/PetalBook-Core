// The text of a page shared on its own, as the reader's editor draws it (docs/api.md, "Sharing one page, and links").
// The server names nothing of the space in it: a link to a page is `hidden:{code}`, with the page's id as its title
// when the reader can open it, and a file is `/assets/…` or `/_/{code}/{name}`, to be asked for under the shared page.
// A link the reader cannot follow is taken away with all that names it: its words stay, as plain text.

import { sharedFileUrl } from '@/api/client'
import type { DocJSON } from '@/markdown'

export interface SharedAt {
  space: string
  page: string
  openLinks: readonly string[]
  // The address of another page the reader can open.
  pageHref: (space: string, page: string) => string
}

// Where an address of the text leads; null: nowhere the reader may go.
export function sharedHref(at: SharedAt, href: string, title?: string | null): string | null {
  if (href.startsWith('hidden:')) return title && at.openLinks.includes(title) ? at.pageHref(at.space, title) : null
  if (href.startsWith('#')) return href
  if (/^\/(assets|_)\//.test(href)) {
    const cut = href.search(/[?#]/)
    const path = cut < 0 ? href : href.slice(0, cut)
    // `..` would leave the files of this page.
    if (path.split('/').some((s) => /^(\.|%2e){1,2}$/i.test(s))) return null
    return sharedFileUrl(at.space, at.page, decode(path)) + (cut < 0 ? '' : href.slice(cut))
  }
  return /^(https?:|mailto:|tel:)/i.test(href) || href.startsWith('//') ? href : null
}

const decode = (path: string) =>
  path
    .split('/')
    .map((s) => {
      try {
        return decodeURIComponent(s)
      } catch {
        return s
      }
    })
    .join('/')

interface Mark {
  type: string
  attrs?: Record<string, unknown>
}
interface Node {
  type: string
  text?: string
  attrs?: Record<string, unknown>
  marks?: Mark[]
  content?: Node[]
}

function marksOf(at: SharedAt, marks: Mark[]): Mark[] {
  return marks.flatMap((m) => {
    if (m.type !== 'link') return [m]
    const raw = String(m.attrs?.href ?? '')
    const href = sharedHref(at, raw, m.attrs?.title as string | null)
    if (href === null) return []
    // The title of a link to a page is the page's id, which is nothing to show.
    return [{ ...m, attrs: { ...m.attrs, href, ...(raw.startsWith('hidden:') ? { title: null } : {}) } }]
  })
}

function nodeOf(at: SharedAt, node: Node): Node[] {
  const marks = node.marks && marksOf(at, node.marks)
  if (node.type === 'image') {
    const src = String(node.attrs?.src ?? '')
    const shown = /^(data:|blob:)/i.test(src) ? src : sharedHref(at, src)
    // A picture that names something of the space: its description stands in its place.
    if (shown === null) {
      const alt = String(node.attrs?.alt ?? '')
      return alt ? [{ type: 'text', text: alt, ...(marks?.length ? { marks } : {}) }] : []
    }
    return [{ ...node, attrs: { ...node.attrs, src: shown }, ...(marks ? { marks } : {}) }]
  }
  return [
    {
      ...node,
      ...(marks ? { marks } : {}),
      ...(node.content ? { content: node.content.flatMap((n) => nodeOf(at, n)) } : {}),
    },
  ]
}

export const sharedDoc = (at: SharedAt, doc: DocJSON): DocJSON => nodeOf(at, doc as Node)[0] as DocJSON
