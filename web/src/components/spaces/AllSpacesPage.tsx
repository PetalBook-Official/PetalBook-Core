// Every space of the person on one page: to find one by its name and to pin it. The switcher shows only the pinned
// spaces and the last visited once there are many; this is the rest. The whole list is on the client (GET /api/spaces),
// so the search is done here, and the rows are drawn 50 at a time.

import { LIST_COLUMN } from '@/components/layout/frames'
import { useMemo, useState } from 'react'
import { Link } from 'react-router'
import { Pin } from 'lucide-react'
import { useSpaces } from '@/api/hooks'
import type { SpaceInfo } from '@/api/types'
import { ErrorState } from '@/components/common'
import { ListSkeleton } from '@/components/skeletons'
import { TopBar } from '@/components/layout/TopBar'
import { useTenant } from '@/components/layout/TenantProvider'
import { Button } from '@/components/ui/button'
import { PAGE_SIZE, searchSpaces } from '@/lib/spaceList'
import { touchHeight } from '@/lib/touch'
import { useDocumentTitle } from '@/lib/useDocumentTitle'
import { spaceUrls } from '@/lib/urls'
import { t } from '@/i18n'
import { ts } from '@/i18n/storage'
import { SpaceMark } from './SpaceMark'
import { usePinToggle } from './usePinToggle'

export default function AllSpacesPage() {
  const spaces = useSpaces()
  const { current, places } = useTenant()
  const togglePin = usePinToggle()
  const [search, setSearch] = useState('')
  const [shown, setShown] = useState(PAGE_SIZE)
  useDocumentTitle(`${t.spaces.allSpaces} · ${t.appName}`)
  const all = useMemo(() => spaces.data?.spaces ?? [], [spaces.data])
  const rows = useMemo(() => searchSpaces(all, search), [all, search])
  // The spaces are those of the organisation the app acts in; with several organisations it is named, as the
  // switcher of organisations names it.
  const org = places.length > 1 ? places.find((p) => p.id === current)?.name : undefined

  let body
  if (spaces.isPending) body = <ListSkeleton />
  else if (spaces.isError) body = <ErrorState message={spaces.error.message} onRetry={() => void spaces.refetch()} />
  else
    body = (
      <>
        {org && <p className="truncate text-sm text-muted-foreground">{t.spaces.allSpacesOf(org)}</p>}
        <input
          type="search"
          value={search}
          onChange={(e) => {
            setSearch(e.target.value)
            setShown(PAGE_SIZE)
          }}
          placeholder={t.spaces.searchSpaces}
          aria-label={t.spaces.searchSpaces}
          className={`w-full rounded-md border border-input bg-background px-3 text-base outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/40 md:text-sm [&::-webkit-search-cancel-button]:hidden ${touchHeight}`}
        />
        <ul aria-label={t.spaces.allSpaces} className="divide-y rounded-lg border">
          {rows.slice(0, shown).map((s) => (
            <SpaceRow key={s.id} space={s} onTogglePin={() => togglePin(s)} />
          ))}
          {rows.length === 0 && <li className="p-4 text-sm text-muted-foreground">{t.spaces.noMatchSpaces}</li>}
        </ul>
        {rows.length > shown && (
          <div className="flex justify-center">
            <Button variant="outline" className={touchHeight} onClick={() => setShown((n) => n + PAGE_SIZE)}>
              {t.spaces.showMoreSpaces(Math.min(PAGE_SIZE, rows.length - shown))}
            </Button>
          </div>
        )}
      </>
    )

  return (
    <>
      <TopBar>
        <h1 className="truncate text-sm font-medium">{t.spaces.allSpaces}</h1>
        {spaces.data && (
          <span className="shrink-0 text-xs text-muted-foreground">{t.spaces.allSpacesSummary(all.length)}</span>
        )}
      </TopBar>
      <div className={`${LIST_COLUMN} space-y-4`} data-slot="all-spaces-page">
        {body}
      </div>
    </>
  )
}

// One space in a line: its icon, its name (which truncates; the line never grows wider than the screen), the marks it
// has, and the pin at 44 px on a phone.
function SpaceRow({ space, onTogglePin }: { space: SpaceInfo; onTogglePin: () => void }) {
  const label = space.pinned ? t.spaces.unpin(space.name) : t.spaces.pin(space.name)
  return (
    <li className="flex min-h-11 min-w-0 items-center gap-1 pl-3" data-slot="all-spaces-row">
      <Link
        to={spaceUrls(space.id).home()}
        title={space.name}
        className="flex min-h-11 min-w-0 flex-1 items-center gap-2 text-sm outline-none focus-visible:underline max-md:min-h-11 pointer-coarse:min-h-11"
      >
        <SpaceMark icon={space.icon} className="size-5" />
        <span className="truncate">{space.name}</span>
        {space.personal && <span className="shrink-0 text-xs text-muted-foreground">{t.spaces.personal}</span>}
        {(space.storage?.cache === 'archived' || space.storage?.cache === 'restoring') && (
          <span className="shrink-0 rounded border px-1 text-[0.65rem] leading-4 text-muted-foreground">
            {ts.restoring.archivedHint}
          </span>
        )}
        {space.disabled && (
          <span className="shrink-0 rounded border px-1 text-[0.65rem] leading-4 text-muted-foreground">
            {t.spaces.disabledMark}
          </span>
        )}
      </Link>
      <Button
        variant="ghost"
        size="icon"
        aria-label={label}
        title={label}
        onClick={onTogglePin}
        className="size-11 shrink-0 md:size-9 pointer-coarse:size-11"
      >
        {space.pinned ? <Pin className="size-4 fill-current" /> : <Pin className="size-4 text-muted-foreground" />}
      </Button>
    </li>
  )
}
