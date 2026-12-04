// A page's cover: the picture across the top of the page and on its card. It is the header key `cover`, an address
// written like a body image's (docs/api.md, "Files"), set by a save of the header alone, like the icon.

import type { Node as PMNode } from '@tiptap/pm/model'
import type { SpaceApi } from '@/api/client'
import type { Page, PageMeta } from '@/api/types'
import { saveHeaderKeys } from '@/editor/headerSave'
import { resolveAddress } from '@/lib/fileAddress'
import { isImagePath } from './pageFiles'

// The cover a header names, or '' for none. Anything but a string is no cover.
export function coverOf(meta: PageMeta | undefined): string {
  const v = meta?.cover
  return typeof v === 'string' ? v.trim() : ''
}

// A path of the space (decoded, from its root) as an address a header can hold: a `%`, `?` or `#` in a name is
// written encoded, so the address reads back as the same file.
export function spaceAddress(path: string): string {
  return path
    .split('/')
    .map((seg) => seg.replace(/[%?#]/g, (c) => encodeURIComponent(c)))
    .join('/')
}

export interface PageImage {
  // The address to write as the cover: the file's path from the root of the space.
  address: string
  // The file's path, for its address in the browser.
  path: string
  alt: string
}

// The pictures of the page's body that are files of the space, once each, in the order they appear. Pictures from
// elsewhere are not offered: a card never shows one (it would be fetched from that host by everyone who browses).
export function pageImages(doc: PMNode, folder: string): PageImage[] {
  const out: PageImage[] = []
  const seen = new Set<string>()
  doc.descendants((node) => {
    if (node.type.name !== 'image') return
    const src = typeof node.attrs.src === 'string' ? node.attrs.src : ''
    const r = resolveAddress(src, folder)
    if (r.kind !== 'file' || r.path === '/' || !isImagePath(r.path) || seen.has(r.path)) return
    seen.add(r.path)
    out.push({
      address: spaceAddress(r.path),
      path: r.path,
      alt: typeof node.attrs.alt === 'string' ? node.attrs.alt : '',
    })
  })
  return out
}

// Sets (or, with '', removes) the cover of a page by a save of its header alone (see saveHeaderKeys): nothing typed
// in an editor open on it is part of that save or lost by it, and nothing saved elsewhere is written over.
export function saveCover(client: SpaceApi, space: string, id: string, cover: string): Promise<Page> {
  return saveHeaderKeys(client, space, id, ['cover'], (meta) => {
    if (cover) meta.cover = cover
    else delete meta.cover
  })
}
