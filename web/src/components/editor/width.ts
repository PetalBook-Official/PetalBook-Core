// A page's own width: the header key `page_width` (docs/api.md, "Page width"), set by a save of the header alone, as the
// cover and the icon are, so it is a commit of the page: undone and seen in its history like any other change.

import type { SpaceApi } from '@/api/client'
import type { Page } from '@/api/types'
import { saveHeaderKeys } from '@/editor/headerSave'
import { PAGE_WIDTH_KEY, type PageWidth } from '@/lib/pageWidth'

// Gives the page `width`, or (with null) takes its own away so that the person's default applies again.
export function savePageWidth(client: SpaceApi, space: string, id: string, width: PageWidth | null): Promise<Page> {
  return saveHeaderKeys(client, space, id, [PAGE_WIDTH_KEY], (meta) => {
    if (width) meta[PAGE_WIDTH_KEY] = width
    else delete meta[PAGE_WIDTH_KEY]
  })
}
