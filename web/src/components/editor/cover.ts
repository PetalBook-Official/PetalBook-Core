// A page's cover: the picture across the top of the page and on its card. It is the header key `cover`, an address
// written like a body image's (docs/api.md, "Files"), set by a save of the header alone, like the icon.

import type { Node as PMNode } from '@tiptap/pm/model'
import type { SpaceApi } from '@/api/client'
import type { Page, PageMeta } from '@/api/types'
import { sameData, waitForSaves } from '@/editor/saveController'
import { resolveAddress } from '@/lib/fileAddress'
import { announcePageSaved } from '@/lib/pageEvents'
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

// Sets (or, with '', removes) the cover of a page by a save of its header alone, on the file as it is now: the saves
// of an editor open on it are waited for and the file is read afresh, so nothing typed is part of it and nothing
// saved elsewhere is written over. The editor open on the page is told which key changed (see onPageSaved), and takes
// the new file as the base of what is being typed.
export async function saveCover(client: SpaceApi, space: string, id: string, cover: string): Promise<Page> {
  await waitForSaves(space, id)
  const { draft, ...file } = await client.getPage(id)
  const meta: PageMeta = { ...file.meta }
  if (cover) meta.cover = cover
  else delete meta.cover
  const saved = await client.savePage(id, { baseRev: file.rev, meta, body: file.body })
  // The answer to a save has no draft, and the server leaves the person's draft as it was (docs/api.md), unless it says
  // exactly what was saved: the editor is told of it as it is now, on the new file. Without it the draft the editor
  // knows would look gone, and the cover like someone else's change.
  const kept = draft && !(draft.body === saved.body && sameData(draft.meta, saved.meta)) ? draft : undefined
  const now: Page = kept ? { ...saved, draft: { ...kept, stale: kept.baseRev !== saved.rev } } : saved
  announcePageSaved(space, now, { kind: 'keys', keys: ['cover'] })
  return now
}
