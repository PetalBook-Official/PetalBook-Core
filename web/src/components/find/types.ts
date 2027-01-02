import type { Findable } from './match'
import type { TextOf } from './texts.source'

// Where a hit leads and what it looks for there: an element of its own (`selector`), else the one that says `text`.
export interface Spot {
  text?: string
  selector?: string
}

export interface Entry extends Findable {
  id: string
  // As the page says it.
  title: string
  // Quietly under it: where it is.
  where: string
  to: string
  spot?: Spot
}

// One setting or group of a page that no registry describes.
export interface Anchor<C> {
  at: TextOf
  help?: TextOf
  // The key of further words it is found by (find/words).
  words?: string
  // The same as the page's own condition for showing it; absent, it is always there.
  when?: (context: C) => boolean
  // Added to the address, for a part of a page that has one.
  query?: string
}

export interface Index<C> {
  build: (context: C) => Entry[]
  search: (entries: readonly Entry[], query: string) => Entry[]
  showSpot: (spot: Spot, path: string) => void
}

// A part of a page that is named like the page is the page: one hit, found by the part's description too.
export function once(pages: Entry[], parts: Entry[]): Entry[] {
  const rest = parts.filter((part) => {
    const page = pages.find((p) => p.title === part.title && p.to === part.to)
    if (page) page.descriptions = [...page.descriptions, ...part.descriptions]
    return !page
  })
  return [...pages, ...rest]
}
