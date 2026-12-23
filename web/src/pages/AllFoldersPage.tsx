// All the folders of a space on one page: to find one by its path. The sidebar lists only the first few; this is the
// rest. The sidebar's own request reads every folder (GET tree), so the search is done here, and the rows are drawn
// 50 at a time.

import { LIST_COLUMN } from '@/components/layout/frames'
import { useMemo, useState, useRef } from 'react'
import { NavLink } from 'react-router'
import { Folder } from 'lucide-react'
import { useActiveSpace, useTree, useUrls } from '@/api/hooks'
import { ErrorState } from '@/components/common'
import { isLost } from '@/lib/failure'
import { ListSkeleton } from '@/components/skeletons'
import { PageHeading } from '@/components/layout/PageHeading'
import { BarTitle } from '@/components/layout/BarTitle'
import { PAGE_ICONS } from '@/lib/pageIcons'
import { TopBar } from '@/components/layout/TopBar'
import { Button } from '@/components/ui/button'
import { FOLDER_PAGE_SIZE, folderEntries, searchFolders, type FolderEntry } from '@/lib/folderList'
import { ROW, ROW_DATE, ROW_ICON, ROW_LINK, ROW_LIST, ROW_LIST_OUT, ROW_ONE, ROW_TITLE } from '@/lib/listRow'
import { touchField } from '@/lib/touch'
import { useDocumentTitle } from '@/lib/useDocumentTitle'
import { t } from '@/i18n'
import { Rows } from '@/components/ui/motion'

export default function AllFoldersPage() {
  const heading = useRef<HTMLHeadingElement>(null)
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
  else if (tree.isError && (!tree.data || !isLost(tree.error)))
    body = (
      <ErrorState
        place="list"
        error={tree.error}
        message={t.allFolders.loadFailed}
        onRetry={() => void tree.refetch()}
      />
    )
  else if (all.length === 0)
    body = <p className="py-16 text-center text-sm text-muted-foreground">{t.allFolders.empty}</p>
  else
    body = (
      <>
        <input
          type="search"
          data-ghost-text=""
          value={search}
          onChange={(e) => {
            setSearch(e.target.value)
            setShown(FOLDER_PAGE_SIZE)
          }}
          placeholder={t.allFolders.search}
          aria-label={t.allFolders.search}
          className={`w-full rounded-md border border-input bg-background px-3 text-base outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/40 md:text-sm [&::-webkit-search-cancel-button]:hidden ${touchField}`}
        />
        <Rows aria-label={t.allFolders.title} className={`${ROW_LIST} ${ROW_LIST_OUT}`}>
          {rows.slice(0, shown).map((e) => (
            <FolderLine key={e.path} entry={e} to={urls.folder(e.path)} />
          ))}
          {rows.length === 0 && <li className="px-2 py-4 text-sm text-muted-foreground">{t.allFolders.noMatch}</li>}
        </Rows>
        {rows.length > shown && (
          <div className="flex justify-center">
            <Button variant="outline" onClick={() => setShown((n) => n + FOLDER_PAGE_SIZE)}>
              {t.allFolders.showMore(Math.min(FOLDER_PAGE_SIZE, rows.length - shown))}
            </Button>
          </div>
        )}
      </>
    )

  return (
    <>
      <TopBar>
        <BarTitle icon={PAGE_ICONS.folders} of={heading}>
          {t.allFolders.title}
        </BarTitle>
        {tree.data && (
          <span className="pb-fade shrink-0 text-xs text-muted-foreground max-md:hidden">
            {t.allFolders.summary(all.length)}
          </span>
        )}
      </TopBar>
      <div className={`${LIST_COLUMN} space-y-4 pointer-coarse:space-y-3`} data-slot="all-folders-page">
        <PageHeading ref={heading} counted note={tree.data && t.allFolders.summary(all.length)}>
          {t.allFolders.title}
        </PageHeading>
        {body}
      </div>
    </>
  )
}

// One folder in a line: its name, the folders above it at the right where there is room (each truncates, so the line is
// never wider than the screen), and the pages in it.
function FolderLine({ entry, to }: { entry: FolderEntry; to: string }) {
  return (
    <li data-slot="all-folders-row" className={`${ROW} ${ROW_ONE}`}>
      <NavLink to={to} title={entry.path} className={ROW_LINK}>
        <span className={ROW_ICON}>
          <Folder className="fill-current/15" />
        </span>
        <span className={`flex-1 ${ROW_TITLE}`}>{entry.name}</span>
        {entry.parent !== '' && (
          <span className={`${ROW_DATE} hidden max-w-[45%] truncate @xl:block`}>{entry.parent}</span>
        )}
        <span className={ROW_DATE}>{t.allFolders.pages(entry.total)}</span>
      </NavLink>
    </li>
  )
}
