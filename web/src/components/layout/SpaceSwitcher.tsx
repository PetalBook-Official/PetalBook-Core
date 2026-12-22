import { useState } from 'react'
import { Logo } from '@/components/brand/Logo'
import { NavLink, useNavigate } from 'react-router'
import { ChevronsUpDown, Pin } from 'lucide-react'
import { rememberSpace, syncOf, useActiveSpace, useRenameSpace, useSession } from '@/api/hooks'
import { can as canDo } from '@/lib/access'
import { can } from '@/lib/permissions'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { ALL_SPACES_PATH, spaceUrls } from '@/lib/urls'
import { LIST_ALL_UP_TO, SEARCH_SHOWN, searchSpaces, switcherSpaces } from '@/lib/spaceList'
import { usePinToggle } from '@/components/spaces/usePinToggle'
import { cn } from 'cn'
import { t } from '@/i18n'
import { tmo } from '@/i18n/moderation'
import { ReportDialog } from '@/components/moderation/ReportDialog'
import { reportableSpace, useReportAvailable } from '@/components/moderation/useReportAvailable'
import { ts } from '@/i18n/storage'
import { settingsPath } from '@/components/settings/sections'
import { ProblemDot } from '@/components/settings/ProblemDot'
import { SpaceMark } from '@/components/spaces/SpaceMark'
import { useOpenSettings, type SettingsState } from '@/components/settings/useSettings'
import { NameDialog } from './NameDialog'
import { isLocalMulti } from '@/lib/localSpaces'
import type { SpaceInfo } from '@/api/types'
import { NewLocalSpaceDialog } from './NewLocalSpaceDialog'
import { NewSpaceDialog } from './NewSpaceDialog'
import { RemoveSpaceDialog } from './RemoveSpaceDialog'
import { SyncIndicator } from './SyncIndicator'
import { OrgSection } from './TenantSwitcher'
import { useTenant } from './TenantProvider'
import { viewAsId } from '@/lib/viewAs'
import { settingsPreload } from '@/lib/preload'

// Accounts mode, and the engine of several local spaces: the space in use, the others to switch to, and making,
// renaming or (local only) removing one. The space is in the address, so switching is navigating.
export function SpaceSwitcher() {
  const { id, spaces } = useActiveSpace()
  const { current: place, places, switching } = useTenant()
  // The organizations are listed once the person has more than their own home.
  const orgs = places.length >= 2
  const here = places.find((p) => p.id === place) ?? places[0]
  const navigate = useNavigate()
  const openSettings = useOpenSettings()
  const rename = useRenameSpace()
  const [dialog, setDialog] = useState<'new' | 'rename' | 'remove' | 'report' | null>(null)
  const current = spaces.find((s) => s.id === id)
  const session = useSession().data
  const local = isLocalMulti(session)
  const reportable = useReportAvailable() && reportableSpace(current)
  // A viewer, or anyone without the key, makes no space (the server refuses it). The one person of a local engine may.
  const canCreate = local || canDo(session?.user, 'tenant.spaces.create')
  // A finger needs more room than a pointer.
  const row = 'max-md:min-h-11 pointer-coarse:min-h-11'
  const togglePin = usePinToggle()
  // With many spaces the list is the pinned ones and the last visited, and a search box finds the rest; the page of
  // all of them is one choice away. Up to LIST_ALL_UP_TO the list is every space, as it always was.
  const many = spaces.length > LIST_ALL_UP_TO
  const [query, setQuery] = useState('')
  const searching = many && query.trim() !== ''
  const shown = !many
    ? spaces
    : searching
      ? searchSpaces(spaces, query).slice(0, SEARCH_SHOWN)
      : switcherSpaces(spaces, id)

  return (
    <>
      <div className="flex items-center gap-1">
        <NavLink
          to={id ? spaceUrls(id).home() : '/'}
          className="flex shrink-0 items-center px-1 pt-0.5"
          aria-label={t.nav.home}
        >
          <Logo />
        </NavLink>
        <DropdownMenu onOpenChange={(open) => !open && setQuery('')}>
          <DropdownMenuTrigger
            aria-label={
              orgs && here
                ? t.fmt.labeled(t.spaces.switcherOrg, `${here.name} / ${current?.name ?? ''}`)
                : t.fmt.labeled(t.spaces.switcher, current?.name ?? '')
            }
            disabled={switching}
            data-slot="switcher"
            className="relative flex min-w-0 flex-1 items-center gap-1 rounded-md px-1.5 py-1 text-left text-sm font-semibold outline-none hover:bg-sidebar-accent focus-visible:ring-2 focus-visible:ring-ring/50 disabled:opacity-60 touch-hit-y"
          >
            <SpaceMark icon={current?.icon} />
            <span className="flex min-w-0 flex-col leading-tight">
              {orgs && here && (
                <span className="truncate text-xs font-normal text-muted-foreground" data-slot="switcher-org">
                  {here.name}
                </span>
              )}
              <span className="truncate">{current?.name ?? t.appName}</span>
            </span>
            <ProblemDot />
            <ChevronsUpDown className="ml-auto size-3.5 shrink-0 text-muted-foreground" />
          </DropdownMenuTrigger>
          <DropdownMenuContent
            align="start"
            className="max-w-[min(24rem,calc(100vw-1rem))] min-w-[min(18rem,calc(100vw-1rem))]"
          >
            {orgs && (
              <>
                <OrgSection row={row} />
                <DropdownMenuSeparator />
              </>
            )}
            <DropdownMenuGroup>
              {orgs && <DropdownMenuLabel>{t.spaces.section}</DropdownMenuLabel>}
              {many && (
                <input
                  type="search"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  // The menu finds an item by the letters typed; here they are the search's.
                  onKeyDown={(e) => {
                    if (e.key !== 'Escape' && e.key !== 'ArrowDown' && e.key !== 'Tab') e.stopPropagation()
                  }}
                  placeholder={t.spaces.searchSpaces}
                  aria-label={t.spaces.searchSpaces}
                  data-slot="space-search"
                  className="mb-1 h-9 w-full rounded-md border border-input bg-background px-2.5 text-base outline-none placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring/50 max-md:h-11 pointer-coarse:h-11 md:text-sm"
                />
              )}
              <div className="max-h-[min(26rem,60dvh)] overflow-y-auto">
                <DropdownMenuRadioGroup value={id ?? ''} onValueChange={(v) => navigate(spaceUrls(String(v)).home())}>
                  {shown.map((s) => (
                    <div key={s.id} className="flex items-center" data-slot="space-row">
                      <DropdownMenuRadioItem value={s.id} className={cn(row, 'min-w-0 flex-1')}>
                        <SpaceMark icon={s.icon} className="size-4" />
                        <span className="truncate">{s.name}</span>
                        {s.personal && <span className="text-xs text-muted-foreground">{t.spaces.personal}</span>}
                        {(s.storage?.cache === 'archived' || s.storage?.cache === 'restoring') && (
                          <span className="rounded border px-1 text-[0.65rem] leading-4 text-muted-foreground">
                            {ts.restoring.archivedHint}
                          </span>
                        )}
                        {s.disabled && (
                          <span className="rounded border px-1 text-[0.65rem] leading-4 text-muted-foreground">
                            {t.spaces.disabledMark}
                          </span>
                        )}
                      </DropdownMenuRadioItem>
                      {/* A separate item, so the arrow keys reach it; it keeps the menu open. */}
                      <DropdownMenuItem
                        closeOnClick={false}
                        aria-label={s.pinned ? t.spaces.unpin(s.name) : t.spaces.pin(s.name)}
                        title={s.pinned ? t.spaces.unpin(s.name) : t.spaces.pin(s.name)}
                        data-slot="space-pin"
                        className={cn(row, 'size-8 shrink-0 justify-center p-0 max-md:size-11 pointer-coarse:size-11')}
                        onClick={() => togglePin(s)}
                      >
                        {s.pinned ? <Pin className="fill-current" /> : <Pin className="text-muted-foreground" />}
                      </DropdownMenuItem>
                    </div>
                  ))}
                </DropdownMenuRadioGroup>
                {searching && shown.length === 0 && (
                  <p className="px-2 py-3 text-sm text-muted-foreground">{t.spaces.noMatchSpaces}</p>
                )}
              </div>
              {many && (
                <DropdownMenuItem className={row} onClick={() => navigate(ALL_SPACES_PATH)}>
                  {t.spaces.allSpaces}
                </DropdownMenuItem>
              )}
              {/* A view as a person makes nothing, and its settings are not the person's to show (lib/viewAs). */}
              {viewAsId() === null && (
                <>
                  <DropdownMenuSeparator />
                  {canCreate && (
                    <DropdownMenuItem className={row} onClick={() => setDialog('new')}>
                      {t.spaces.new}
                    </DropdownMenuItem>
                  )}
                  {/* Renaming is for whoever may manage the space, and is a commit into it: not while it is read only over a quota. */}
                  <DropdownMenuItem
                    className={row}
                    disabled={!can(current, 'manage') || !!current?.readOnly}
                    onClick={() => setDialog('rename')}
                  >
                    {t.spaces.rename}
                  </DropdownMenuItem>
                  {local && (
                    <DropdownMenuItem className={row} disabled={!current} onClick={() => setDialog('remove')}>
                      {t.spaces.removeFromApp}
                    </DropdownMenuItem>
                  )}
                  {/* Everyone sees the settings (the members, at least); what they may change there depends on the permissions. */}
                  <DropdownMenuItem
                    className={row}
                    disabled={!current}
                    onClick={() => id && openSettings('general')}
                    {...settingsPreload}
                  >
                    {t.spaces.settings}
                    <ProblemDot className="ml-auto" />
                  </DropdownMenuItem>
                  {reportable && (
                    <DropdownMenuItem className={row} onClick={() => setDialog('report')}>
                      {tmo.report.space}
                    </DropdownMenuItem>
                  )}
                </>
              )}
            </DropdownMenuGroup>
          </DropdownMenuContent>
        </DropdownMenu>
        {id && <SyncIndicator space={id} sync={syncOf(current)} />}
      </div>
      {local ? (
        <NewLocalSpaceDialog
          open={dialog === 'new'}
          onOpenChange={(o) => !o && setDialog(null)}
          onCreated={(space) => navigate(spaceUrls(space.id).home())}
        />
      ) : (
        <NewSpaceDialog
          open={dialog === 'new'}
          onOpenChange={(o) => !o && setDialog(null)}
          onCreated={(space, then) => {
            const home = spaceUrls(space.id).home()
            if (!then?.openSync) return navigate(home)
            // Made on this server: the address is given in the new space's sync settings.
            rememberSpace(space.id)
            navigate(settingsPath('sync'), { state: { from: home } satisfies SettingsState })
          }}
        />
      )}
      {dialog === 'report' && current && (
        <ReportDialog
          target={{ kind: 'space', space: current.id }}
          subject={current.name}
          onClose={() => setDialog(null)}
        />
      )}
      <RemoveSpaceDialog
        space={dialog === 'remove' && current ? current : null}
        onOpenChange={(o) => !o && setDialog(null)}
        onRemoved={(gone: SpaceInfo) => {
          // The space in use is gone: `/` goes to the one left, or to the page that asks for a first one.
          if (gone.id === id) navigate('/', { replace: true })
        }}
      />
      <NameDialog
        open={dialog === 'rename'}
        onOpenChange={(o) => !o && setDialog(null)}
        title={t.spaces.renameTitle}
        initial={current?.name ?? ''}
        submitLabel={t.spaces.save}
        onSubmit={async (name) => {
          if (current && name !== current.name) await rename.mutateAsync({ id: current.id, name })
        }}
      />
    </>
  )
}
