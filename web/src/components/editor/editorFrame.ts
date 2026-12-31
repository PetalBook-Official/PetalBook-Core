import type { RefObject } from 'react'

// Where an editor session runs: the full page of its route, or a side peek beside a listing. In a peek, whatever
// would leave the page goes through the panel instead: it closes, opens the full page, or shows another page in
// itself, and the listing keeps its place.
export type EditorFrame =
  | { kind: 'page' }
  | {
      kind: 'peek'
      onClose: () => void
      // The full page of this page; `openHistory` opens it with its history.
      onExpand: (opts?: { openHistory?: boolean }) => void
      // Another page of the space, in the same panel.
      onOpenPage: (id: string) => void
      // The page made of the text of one that is gone, in its place.
      onPutBack?: (id: string) => void
      // The listing's previous and next page, when the panel has them.
      step?: { prev: boolean; next: boolean; go: (dir: -1 | 1) => void }
      // Tells the panel the page's title as it is typed (the panel is named by it).
      onTitle?: (title: string) => void
      // The panel: it holds the focus while the page is looked at, and the keyboard shell takes its place.
      frameRef: RefObject<HTMLElement | null>
    }

export type PeekFrame = Extract<EditorFrame, { kind: 'peek' }>

export const PAGE_FRAME: EditorFrame = { kind: 'page' }
