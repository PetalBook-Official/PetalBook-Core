// Every space of the person on one page: to find one by its name and to pin it. The switcher shows only the pinned
// spaces and the last visited once there are many; this is the rest. The whole list is on the client (GET /api/spaces),
// so the search is done here, and the rows are drawn 50 at a time.

import { LIST_COLUMN } from '@/components/layout/frames'
import { useMemo, useState, useRef } from 'react'
import { Link, useSearchParams } from 'react-router'
import { BookmarkMinus, Pin } from 'lucide-react'
import { toast } from 'sonner'
import { useAddSpace, useSession, useSpaces } from '@/api/hooks'
import { AdminTabs } from '@/components/admin/AdminTabs'
import { failureText } from '@/lib/failure'
import { viewAsId } from '@/lib/viewAs'
import { tsh } from '@/i18n/sharing'
import { OpenSpaces } from './OpenSpaces'
import type { SpaceInfo } from '@/api/types'
import { ErrorState } from '@/components/common'
import { isLost } from '@/lib/failure'
import { ListSkeleton } from '@/components/skeletons'
import { PageHeading } from '@/components/layout/PageHeading'
import { BarTitle } from '@/components/layout/BarTitle'
import { PAGE_ICONS } from '@/lib/pageIcons'
import { TopBar } from '@/components/layout/TopBar'
import { useTenant } from '@/components/layout/TenantProvider'
import { Button } from '@/components/ui/button'
import { PAGE_SIZE, searchSpaces } from '@/lib/spaceList'
import { ROW, ROW_ICON, ROW_LINK, ROW_LIST, ROW_LIST_OUT, ROW_MARK, ROW_MENU, ROW_ONE, ROW_TITLE } from '@/lib/listRow'
import { touchField } from '@/lib/touch'
import { useDocumentTitle } from '@/lib/useDocumentTitle'
import { spaceUrls } from '@/lib/urls'
import { t } from '@/i18n'
import { ts } from '@/i18n/storage'
import { SpaceInvitations } from './SpaceInvitations'
import { PlainSpace, SpaceMark } from './SpaceMark'
import { usePinToggle } from './usePinToggle'
import { Rows, useOpening } from '@/components/ui/motion'

export default function AllSpacesPage() {
  const heading = useRef<HTMLHeadingElement>(null)
  const spaces = useSpaces()
  const { current, places } = useTenant()
  const togglePin = usePinToggle()
  const [search, setSearch] = useState('')
  const [shown, setShown] = useState(PAGE_SIZE)
  useDocumentTitle(`${t.spaces.allSpaces} · ${t.appName}`)
  const all = useMemo(() => spaces.data?.spaces ?? [], [spaces.data])
  const rows = useMemo(() => searchSpaces(all, search), [all, search])
  // The spaces open to the organization have a tab of their own; the personal home has none, and nothing to open.
  const place = places.find((p) => p.id === current)
  const accounts = useSession().data?.mode === 'accounts'
  const openOrg = accounts && viewAsId() === null && place && !place.home ? place.name : undefined
  const [params] = useSearchParams()
  const tab = openOrg && params.get('tab') === 'open' ? 'open' : 'mine'
  const pane = useOpening<HTMLDivElement>(tab)
  // The spaces are those of the organization the app acts in; with several organizations it is named, as the
  // switcher of organizations names it.
  const org = places.length > 1 ? places.find((p) => p.id === current)?.name : undefined

  let body
  if (spaces.isPending) body = <ListSkeleton toolbar="field" />
  else if (spaces.isError && (!spaces.data || !isLost(spaces.error)))
    body = (
      <ErrorState
        place="list"
        error={spaces.error}
        message={spaces.error.message}
        onRetry={() => void spaces.refetch()}
      />
    )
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
          className={`w-full rounded-md border border-input bg-background px-3 text-base outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/40 md:text-sm [&::-webkit-search-cancel-button]:hidden ${touchField}`}
        />
        <Rows aria-label={t.spaces.allSpaces} className={`${ROW_LIST} ${ROW_LIST_OUT}`}>
          {rows.slice(0, shown).map((s) => (
            <SpaceRow key={s.id} space={s} org={openOrg} onTogglePin={() => togglePin(s)} />
          ))}
          {rows.length === 0 && <li className="px-2 py-4 text-sm text-muted-foreground">{t.spaces.noMatchSpaces}</li>}
        </Rows>
        {rows.length > shown && (
          <div className="flex justify-center">
            <Button variant="outline" onClick={() => setShown((n) => n + PAGE_SIZE)}>
              {t.spaces.showMoreSpaces(Math.min(PAGE_SIZE, rows.length - shown))}
            </Button>
          </div>
        )}
      </>
    )

  return (
    <>
      <TopBar>
        <BarTitle icon={PAGE_ICONS.spaces} of={heading}>
          {t.spaces.allSpaces}
        </BarTitle>
        {spaces.data && tab === 'mine' && (
          <span className="pb-fade shrink-0 text-xs text-muted-foreground max-md:hidden">
            {t.spaces.allSpacesSummary(all.length)}
          </span>
        )}
      </TopBar>
      <div className={`${LIST_COLUMN} space-y-4 pointer-coarse:space-y-3`} data-slot="all-spaces-page">
        <PageHeading
          ref={heading}
          counted={tab === 'mine'}
          note={spaces.data && tab === 'mine' && t.spaces.allSpacesSummary(all.length)}
        >
          {t.spaces.allSpaces}
        </PageHeading>
        <SpaceInvitations />
        {openOrg && (
          <AdminTabs
            replace
            label={t.spaces.allSpaces}
            active={tab}
            tabs={[
              { key: 'mine', label: tsh.mine, to: '?' },
              { key: 'open', label: tsh.openTab, to: '?tab=open' },
            ]}
          />
        )}
        <div ref={pane} className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-4 pointer-coarse:gap-3">
          {tab === 'open' ? <OpenSpaces key="open" org={openOrg!} /> : body}
        </div>
      </div>
    </>
  )
}

// One space in a line: its icon, its name (which truncates; the line never grows wider than the screen), the marks it
// has, and the pin.
function SpaceRow({ space, org, onTogglePin }: { space: SpaceInfo; org?: string; onTogglePin: () => void }) {
  const label = space.pinned ? t.spaces.unpin(space.name) : t.spaces.pin(space.name)
  return (
    <li className={`${ROW} ${ROW_ONE}`} data-slot="all-spaces-row">
      <Link to={spaceUrls(space.id).home()} title={space.name} className={ROW_LINK}>
        <span className={ROW_ICON}>
          <SpaceMark icon={space.icon} className={ROW_MARK} fallback={<PlainSpace className={ROW_MARK} />} />
        </span>
        <span className={ROW_TITLE}>{space.name}</span>
        {org && space.openTo && (
          <span className="max-w-[45%] shrink-0 truncate rounded border px-1 text-[0.65rem] leading-4 text-muted-foreground">
            {tsh.openTo(org)}
          </span>
        )}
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
      {space.added && viewAsId() === null && <RemoveAdded space={space} />}
      <Button variant="ghost" size="icon" aria-label={label} title={label} onClick={onTogglePin} className={ROW_MENU}>
        {space.pinned ? <Pin className="size-4 fill-current" /> : <Pin className="size-4 text-muted-foreground" />}
      </Button>
    </li>
  )
}

// A space added from the open ones is taken out here again; the pin stays at the end of the row.
function RemoveAdded({ space }: { space: SpaceInfo }) {
  const toggle = useAddSpace()
  const label = tsh.removeNamed(space.name)
  return (
    <Button
      variant="ghost"
      size="icon"
      aria-label={label}
      title={label}
      busy={toggle.isPending}
      onClick={() =>
        toggle.mutate(
          { id: space.id, add: false },
          {
            onSuccess: () => void toast.success(tsh.removed(space.name)),
            onError: (e) => void toast.error(t.fmt.labeled(tsh.removeFailed, failureText(e))),
          },
        )
      }
      className={ROW_MENU}
    >
      <BookmarkMinus aria-hidden="true" className="size-4 text-muted-foreground" />
    </Button>
  )
}
