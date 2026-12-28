import { useState, type ReactNode, type Ref } from 'react'
import { Logo } from '@/components/brand/Logo'
import { NavLink, useNavigate } from 'react-router'
import { ChevronsUpDown, CircleUserRound, HardDrive, LogIn, Pin } from 'lucide-react'
import { syncOf, useActiveSpace } from '@/api/hooks'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuCheckboxItem,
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
import { ts } from '@/i18n/storage'
import { ProblemDot } from '@/components/settings/ProblemDot'
import { SpaceMark } from '@/components/spaces/SpaceMark'
import { SyncIndicator } from './SyncIndicator'
import { OrgSection } from './TenantSwitcher'
import { useTenant } from './TenantProvider'
import { useItemsWhileClosed, useWhileClosed } from '@/lib/known'
import { useSpaceActions } from './useSpaceActions'
import { accountLabel, goToPlace, useOtherPlace } from '@/components/places/usePlaces'
import { inLocalPlace } from '@/lib/shell'
import { tpl } from '@/i18n/places'
import { settingsPreload } from '@/lib/preload'
import { Rows } from '@/components/ui/motion'

// A space with no icon in a list where the others have theirs: the logo, quiet, so that the names line up.
const NO_ICON = (
  <span aria-hidden="true" data-slot="space-logo" className="inline-flex shrink-0 opacity-45 grayscale">
    <Logo className="size-4 rounded-[22%]" />
  </span>
)

// The menu that switches between spaces and does what can be done with them, opened by the sidebar's switcher and, on a
// phone, by the capsule on Home (SpaceCapsule). `trigger` is that button: its look, and what stands in it. The capsule's
// (`capsule`) closes at a choice, gives every space a mark, and lets its list alone give way where the window is low.
export function SpaceMenu({
  trigger,
  buttonRef,
  capsule = false,
}: {
  trigger: { slot: string; className: string; children: ReactNode; onPick?: () => void }
  buttonRef?: Ref<HTMLButtonElement>
  capsule?: boolean
}) {
  const { id, spaces } = useActiveSpace()
  const { current: place, places, switching } = useTenant()
  // The organizations are listed once the person has more than their own home.
  const orgs = places.length >= 2
  const here = places.find((p) => p.id === place) ?? places[0]
  const navigate = useNavigate()
  const current = spaces.find((s) => s.id === id)
  const [open, setOpen] = useState(false)
  const { actions: now, dialogs } = useSpaceActions()
  const actions = useItemsWhileClosed(open, now)
  // The other place of an app (docs/design/apps.md §6.8): the account from the pages on this device, those from the
  // account. Nothing comes into the menu while it is open.
  const found = useOtherPlace()
  const other = useWhileClosed(open, !!found) ? found : undefined
  const local = inLocalPlace()
  const OtherIcon = !local ? HardDrive : other?.used ? CircleUserRound : LogIn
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
      <DropdownMenu
        open={open}
        onOpenChange={(on) => {
          setOpen(on)
          if (!on) setQuery('')
        }}
      >
        <DropdownMenuTrigger
          aria-label={
            orgs && here
              ? t.fmt.labeled(t.spaces.switcherOrg, `${here.name} / ${current?.name ?? ''}`)
              : t.fmt.labeled(
                  t.spaces.switcher,
                  local ? `${tpl.onlyHere} / ${current?.name ?? ''}` : (current?.name ?? ''),
                )
          }
          disabled={switching}
          data-slot={trigger.slot}
          ref={buttonRef}
          className={trigger.className}
        >
          {trigger.children}
        </DropdownMenuTrigger>
        <DropdownMenuContent
          align="start"
          className={cn(
            'max-w-[min(24rem,calc(100vw-1rem))] min-w-[min(18rem,calc(100vw-1rem))]',
            capsule && 'flex max-w-[min(24rem,var(--available-width))] flex-col *:shrink-0',
          )}
          // A space or an organization chosen (by a finger or by Enter, which clicks).
          onClick={(e) => {
            if ((e.target as Element).closest('[role="menuitemradio"]')) trigger.onPick?.()
          }}
        >
          {orgs && (
            <>
              <OrgSection row={row} />
              <DropdownMenuSeparator />
            </>
          )}
          <DropdownMenuGroup className={capsule ? 'flex min-h-0 shrink! flex-col *:shrink-0' : undefined}>
            {orgs && <DropdownMenuLabel>{t.spaces.section}</DropdownMenuLabel>}
            {/* A space of this device and one of the account may have the same name. */}
            {local && <DropdownMenuLabel>{tpl.onlyHere}</DropdownMenuLabel>}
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
                className="mb-1 h-9 w-full rounded-md border border-input bg-background px-2.5 text-base outline-none placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring/50 max-md:pointer-fine:h-11 md:text-sm"
              />
            )}
            <div
              data-slot="space-list"
              className={cn(
                'overflow-y-auto',
                // Where the window is low it gives way, down to 8rem; two rows are less than that, and stay whole.
                !capsule ? 'max-h-[min(26rem,60dvh)]' : shown.length > 2 && 'min-h-32 shrink!',
              )}
            >
              <DropdownMenuRadioGroup value={id ?? ''} onValueChange={(v) => navigate(spaceUrls(String(v)).home())}>
                <Rows as="div">
                  {shown.map((s) => (
                    <div key={s.id} className="flex items-center" data-slot="space-row">
                      <DropdownMenuRadioItem value={s.id} closeOnClick={capsule} className={cn(row, 'min-w-0 flex-1')}>
                        <SpaceMark icon={s.icon} className="size-4" fallback={capsule ? NO_ICON : null} />
                        {/* In the capsule's menu, on a narrow window, what follows a name goes under it where there
                            is no room beside it. */}
                        <span className={capsule ? 'flex min-w-0 flex-1 flex-wrap items-center gap-x-1.5' : 'contents'}>
                          <span className="max-w-full truncate">{s.name}</span>
                          {s.personal && (
                            <span className="text-xs whitespace-nowrap text-muted-foreground">{t.spaces.personal}</span>
                          )}
                          {(s.storage?.cache === 'archived' || s.storage?.cache === 'restoring') && (
                            <span className="rounded border px-1 text-[0.65rem] leading-4 whitespace-nowrap text-muted-foreground">
                              {ts.restoring.archivedHint}
                            </span>
                          )}
                          {s.disabled && (
                            <span className="rounded border px-1 text-[0.65rem] leading-4 whitespace-nowrap text-muted-foreground">
                              {t.spaces.disabledMark}
                            </span>
                          )}
                        </span>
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
                </Rows>
              </DropdownMenuRadioGroup>
              {searching && shown.length === 0 && (
                <p className="px-2 py-3 text-sm text-muted-foreground">{t.spaces.noMatchSpaces}</p>
              )}
            </div>
            {/* In an organization that page also has the spaces open to everyone in it, however few are one's own. */}
            {(many || (here && !here.home)) && (
              <DropdownMenuItem className={row} onClick={() => navigate(ALL_SPACES_PATH)}>
                {t.spaces.allSpaces}
              </DropdownMenuItem>
            )}
            {other && (
              <>
                <DropdownMenuSeparator />
                <DropdownMenuItem className={row} onClick={() => void goToPlace(other)}>
                  <OtherIcon />
                  <span className="min-w-0 truncate">{local ? accountLabel(other) : tpl.pagesOnDevice}</span>
                </DropdownMenuItem>
              </>
            )}
            {actions.length > 0 && <DropdownMenuSeparator />}
            {actions.map(({ key, label, disabled, checked, run }) =>
              checked === undefined ? (
                <DropdownMenuItem
                  key={key}
                  className={row}
                  disabled={disabled}
                  onClick={run}
                  {...(key === 'settings' ? settingsPreload : {})}
                >
                  {label}
                  {key === 'settings' && <ProblemDot className="ml-auto" />}
                </DropdownMenuItem>
              ) : (
                <DropdownMenuCheckboxItem
                  key={key}
                  className={row}
                  checked={checked}
                  disabled={disabled}
                  closeOnClick
                  onClick={run}
                >
                  {label}
                </DropdownMenuCheckboxItem>
              ),
            )}
          </DropdownMenuGroup>
        </DropdownMenuContent>
      </DropdownMenu>
      {dialogs}
    </>
  )
}

// Accounts mode, and the engine of several local spaces: the space in use, the others to switch to, and making,
// renaming or (local only) removing one. The space is in the address, so switching is navigating.
export function SpaceSwitcher() {
  const { id, spaces } = useActiveSpace()
  const { current: place, places } = useTenant()
  const orgs = places.length >= 2
  const here = places.find((p) => p.id === place) ?? places[0]
  const current = spaces.find((s) => s.id === id)
  // What stands above the space's name: the organization, or that these pages are on this device alone.
  const above = orgs ? here?.name : inLocalPlace() ? tpl.onlyHere : undefined

  return (
    <div className="flex items-center gap-1">
      <NavLink
        to={id ? spaceUrls(id).home() : '/'}
        className="flex shrink-0 items-center px-1 max-md:pt-0.5"
        aria-label={t.nav.home}
        data-slot="switcher-logo"
      >
        <Logo />
      </NavLink>
      <SpaceMenu
        trigger={{
          slot: 'switcher',
          className:
            'relative flex min-w-0 flex-1 items-center gap-1 rounded-md px-1.5 py-1 text-left text-sm font-semibold outline-none hover:bg-sidebar-accent focus-visible:ring-2 focus-visible:ring-ring/50 disabled:opacity-60 touch-hit-y',
          children: (
            <>
              <SpaceMark icon={current?.icon} />
              <span className="flex min-w-0 flex-col leading-tight">
                {above && (
                  <span
                    className="truncate text-xs font-normal text-muted-foreground"
                    data-slot={orgs ? 'switcher-org' : 'switcher-place'}
                  >
                    {above}
                  </span>
                )}
                {/* Alone it has the line of the top bar's title, so the two stand level. */}
                <span className={`truncate ${above ? '' : 'md:leading-5'}`}>{current?.name ?? t.appName}</span>
              </span>
              <ProblemDot />
              <ChevronsUpDown className="ml-auto size-3.5 shrink-0 text-muted-foreground" />
            </>
          ),
        }}
      />
      {id && <SyncIndicator space={id} sync={syncOf(current)} />}
    </div>
  )
}
