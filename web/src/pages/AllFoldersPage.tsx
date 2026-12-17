// All the folders of a space on one page: to find one by its path. The sidebar lists only the first few; this is the
// rest. The sidebar's own request reads every folder (GET tree), so the search is done here, and the rows are drawn
// 50 at a time.

import { LIST_COLUMN } from '@/components/layout/frames'
import { useMemo, useState } from 'react'
import { NavLink } from 'react-router'
import { Folder } from 'lucide-react'
import { useActiveSpace, useTree, useUrls } from '@/api/hooks'
import { ErrorState } from '@/components/common'
import { ListSkeleton } from '@/components/skeletons'
import { TopBar } from '@/components/layout/TopBar'
import { Button } from '@/components/ui/button'
import { FOLDER_PAGE_SIZE, folderEntries, searchFolders, type FolderEntry } from '@/lib/folderList'
import { touchField, touchHeight } from '@/lib/touch'
import { useDocumentTitle } from '@/lib/useDocumentTitle'
import { t } from '@/i18n'

export default function AllFoldersPage() {
  const urls = useUrls()
  const { id: space, spaces } = useActiveSpace()
  const tree = useTree()
  const [search, setSearch] = useState('')
  const [shown, setShown] = useState(FOLDER_PAGE_SIZE)
  useDocumentTitle(`${t.allFolders.title} · ${spaces.find((s) => s.id === space)?.name ?? space ?? ''} · ${t.appName}`)

  const all = useMemo(() => folderEntries(tree.data?.folders ?? []), [tree.data])
  const rows = useMemo(() => searchFolders(all, search), [all, search])

  let body
  if (tree.isPending) body = <ListSkeleton />
  else if (tree.isError) body = <ErrorState message={t.allFolders.loadFailed} onRetry={() => void tree.refetch()} />
  else if (all.length === 0)
    body = <p className="py-16 text-center text-sm text-muted-foreground">{t.allFolders.empty}</p>
  else
    body = (
      <>
        <input
          type="search"
          value={search}
          onChange={(e) => {
            setSearch(e.target.value)
            setShown(FOLDER_PAGE_SIZE)
          }}
          placeholder={t.allFolders.search}
          aria-label={t.allFolders.search}
          className={`w-full rounded-md border border-input bg-background px-3 text-base outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/40 md:text-sm [&::-webkit-search-cancel-button]:hidden ${touchField}`}
        />
        <ul aria-label={t.allFolders.title} className="divide-y rounded-lg border">
          {rows.slice(0, shown).map((e) => (
            <FolderLine key={e.path} entry={e} to={urls.folder(e.path)} />
          ))}
          {rows.length === 0 && <li className="p-4 text-sm text-muted-foreground">{t.allFolders.noMatch}</li>}
        </ul>
        {rows.length > shown && (
          <div className="flex justify-center">
            <Button variant="outline" className={touchHeight} onClick={() => setShown((n) => n + FOLDER_PAGE_SIZE)}>
              {t.allFolders.showMore(Math.min(FOLDER_PAGE_SIZE, rows.length - shown))}
            </Button>
          </div>
        )}
      </>
    )

  return (
    <>
      <TopBar>
        <h1 className="truncate text-sm font-medium">{t.allFolders.title}</h1>
        {tree.data && (
          <span className="shrink-0 text-xs text-muted-foreground">{t.allFolders.summary(all.length)}</span>
        )}
      </TopBar>
      <div className={`${LIST_COLUMN} space-y-4`} data-slot="all-folders-page">
        {body}
      </div>
    </>
  )
}

// One folder in a line: its name over the folders above it (each truncates, so the line is never wider than the
// screen) and the pages in it.
function FolderLine({ entry, to }: { entry: FolderEntry; to: string }) {
  return (
    <li data-slot="all-folders-row" className="min-w-0">
      <NavLink
        to={to}
        title={entry.path}
        className="flex min-h-11 min-w-0 items-center gap-2 px-3 py-1.5 text-sm outline-none hover:bg-muted/50 focus-visible:bg-muted/50"
      >
        <Folder className="size-4 shrink-0 text-muted-foreground" />
        <span className="min-w-0 flex-1">
          <span className="block truncate">{entry.name}</span>
          {entry.parent !== '' && <span className="block truncate text-xs text-muted-foreground">{entry.parent}</span>}
        </span>
        <span className="shrink-0 text-xs text-muted-foreground tabular-nums">{t.allFolders.pages(entry.total)}</span>
      </NavLink>
    </li>
  )
}
