// What the sidebar and the All folders page make of the list of folders (GET tree). The whole list is on the client,
// so none of this asks the server.
import type { FolderNode } from './folders'
import { fold } from './spaceList'

// How many folders the sidebar lists at one level before it sends the person to the page of all of them.
export const FOLDERS_SHOWN = 12
// How many the All folders page draws at once.
export const FOLDER_PAGE_SIZE = 50
// How many entries (subfolders first, then pages) the sidebar shows under one open folder; the rest are on the
// folder's own page, behind a "N more" row.
export const SIDEBAR_FOLDER_ENTRIES = 10

// The nodes the sidebar draws at one level: the first FOLDERS_SHOWN, and the one on the way to the folder being
// viewed when it would be cut off (it comes last, as the tag being viewed does). `cut` says something was left out.
export function boundedNodes(
  nodes: FolderNode[],
  activeFolder: string | null,
  limit = FOLDERS_SHOWN,
): { shown: FolderNode[]; cut: boolean } {
  if (nodes.length <= limit) return { shown: nodes, cut: false }
  const shown = nodes.slice(0, limit)
  const open =
    activeFolder === null
      ? undefined
      : nodes.slice(limit).find((n) => activeFolder === n.path || activeFolder.startsWith(n.path + '/'))
  return { shown: open ? [...shown, open] : shown, cut: true }
}

export interface FolderEntry {
  path: string
  name: string
  // The folders above it ("a/b" for "a/b/c"), empty at the top.
  parent: string
  depth: number
  // Pages in it and in every folder below it, as the sidebar counts them.
  total: number
}

const byPath = (a: string, b: string) => a.localeCompare(b, 'zh')

// Every folder but the top one, in the order of the tree, each with the pages in it and below it.
export function folderEntries(folders: { path: string; pages: number }[]): FolderEntry[] {
  const totals = new Map<string, number>()
  for (const f of folders) {
    if (f.path === '') continue
    for (let i = f.path.indexOf('/'); ; i = f.path.indexOf('/', i + 1)) {
      const p = i < 0 ? f.path : f.path.slice(0, i)
      totals.set(p, (totals.get(p) ?? 0) + f.pages)
      if (i < 0) break
    }
  }
  return [...totals.keys()].sort(byPath).map((path) => {
    const slash = path.lastIndexOf('/')
    return {
      path,
      name: path.slice(slash + 1),
      parent: slash < 0 ? '' : path.slice(0, slash),
      depth: path.split('/').length - 1,
      total: totals.get(path) ?? 0,
    }
  })
}

// The folders whose path holds the query (case, accents and width ignored); all of them for an empty one.
export function searchFolders(entries: FolderEntry[], query: string): FolderEntry[] {
  const q = fold(query.trim())
  return q === '' ? entries : entries.filter((e) => fold(e.path).includes(q))
}
