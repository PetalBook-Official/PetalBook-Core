import { useState, type KeyboardEvent, type ReactNode, type Ref } from 'react'
import { useNavigate } from 'react-router'
import {
  CircleUserRound,
  Flag,
  FolderMinus,
  HardDrive,
  LayoutGrid,
  LogIn,
  MonitorDown,
  Pencil,
  Pin,
  Plus,
  Settings,
  Trash2,
  UserRoundPlus,
  type LucideIcon,
} from 'lucide-react'
import { useActiveSpace, useSession } from '@/api/hooks'
import type { SpaceInfo } from '@/api/types'
import {
  DropdownMenu,
  DropdownMenuAction,
  DropdownMenuActions,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuSwitchItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Rows } from '@/components/ui/motion'
import { accountLabel, goToPlace, useOtherPlace } from '@/components/places/usePlaces'
import { ProblemDot } from '@/components/settings/ProblemDot'
import { SpaceTile } from '@/components/spaces/SpaceMark'
import { usePinToggle } from '@/components/spaces/usePinToggle'
import { cn } from 'cn'
import { t } from '@/i18n'
import { settingsItem, spaceSettingsItem } from '@/i18n/menuWords'
import { tpl } from '@/i18n/places'
import { ts } from '@/i18n/storage'
import { useItemsWhileClosed, useWhileClosed } from '@/lib/known'
import { hasFolders, isLocalMulti } from '@/lib/localSpaces'
import { settingsPreload } from '@/lib/preload'
import { isBuiltInRole, spaceRoleName } from '@/lib/roleNames'
import { inLocalPlace } from '@/lib/shell'
import { LIST_ALL_UP_TO, matchRange, pinnedSpaces, recentSpaces, SEARCH_SHOWN, searchSpaces } from '@/lib/spaceList'
import { ALL_SPACES_PATH, spaceUrls } from '@/lib/urls'
import { OrgSection } from './TenantSwitcher'
import { useTenant } from './TenantProvider'
import { useSpaceActions, type SpaceAction } from './useSpaceActions'

// A finger needs more room than a pointer.
const ROW = 'gap-2.5 max-md:min-h-11 pointer-coarse:min-h-11'
const NOTE = 'truncate text-xs text-muted-foreground'

// The menu's search box: a box of its own in the menu, not one of its items.
const SEARCH =
  'my-1 h-9 w-full shrink-0 rounded-md border border-input bg-background px-2.5 text-base outline-none placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring/50 pointer-coarse:h-11 max-md:h-11 md:text-sm'

const items = (within: Element) => [...within.querySelectorAll<HTMLElement>('[role^="menuitem"]')]
const follows = (a: Node, b: Node) => !!(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING)

// The menu goes through its items with the arrows. A search box between them is one stop of the same way: down from
// the item before it and up from the item after it lead into it.
function intoSearch(e: KeyboardEvent<HTMLElement>) {
  if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return
  const menu = e.currentTarget
  const box = menu.querySelector<HTMLInputElement>('input[type="search"]')
  const at = e.target as HTMLElement
  if (!box || at === box) return
  const all = items(menu)
  const before = all.filter((x) => follows(x, box))
  const next = e.key === 'ArrowDown' ? before.at(-1) : all[before.length]
  if (at !== next) return
  e.preventDefault()
  e.stopPropagation()
  box.focus()
}

// In the box the letters are the search's (the menu would find an item by them), and up and down leave it.
function inSearch(e: KeyboardEvent<HTMLInputElement>) {
  if (e.key === 'Escape' || e.key === 'Tab') return
  e.stopPropagation()
  if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return
  const box = e.currentTarget
  const all = items(box.closest('[role="menu"]')!)
  const before = all.filter((x) => follows(x, box))
  const next = e.key === 'ArrowDown' ? all[before.length] : before.at(-1)
  if (!next) return
  e.preventDefault()
  next.focus()
}

// A name with what a search found in it marked.
function Name({ name, query }: { name: string; query: string }) {
  const found = matchRange(name, query)
  return (
    <span className="truncate" data-slot="menu-name">
      {found ? (
        <>
          {name.slice(0, found[0])}
          <mark className="bg-transparent font-semibold text-primary">{name.slice(found[0], found[1])}</mark>
          {name.slice(found[1])}
        </>
      ) : (
        name
      )}
    </span>
  )
}

// What a row says: its name, and a small line under it where there is something to say.
function Words({ name, note, query = '' }: { name: string; note?: ReactNode; query?: string }) {
  return (
    <span className="flex min-w-0 flex-1 flex-col text-left leading-tight">
      <Name name={name} query={query} />
      {note && <span className={NOTE}>{note}</span>}
    </span>
  )
}

// The square before a row that is no space, as large as a space's.
function Tile({ Icon }: { Icon: LucideIcon }) {
  return (
    <span className="flex size-7 shrink-0 items-center justify-center rounded-lg bg-muted text-muted-foreground">
      <Icon />
    </span>
  )
}

const marks = (s: SpaceInfo) => [
  (s.storage?.cache === 'archived' || s.storage?.cache === 'restoring') && ts.restoring.archivedHint,
  s.disabled && t.spaces.disabledMark,
]
const line = (...parts: (string | false | undefined)[]) => parts.filter(Boolean).join(' · ')

// The space in use, at the head of the menu, said by what the client knows of it: whose it is, and where it is kept.
function Head({ space, kept }: { space: SpaceInfo; kept: boolean }) {
  const session = useSession().data
  const onlyHere = (inLocalPlace() || isLocalMulti(session)) && (space.sync ?? 'local') === 'local'
  const whose = onlyHere
    ? tpl.onlyHere
    : space.personal
      ? t.spaces.personalSpace
      : session?.mode !== 'accounts'
        ? ''
        : isBuiltInRole(space.role)
          ? t.spaces.youAre[space.role as keyof typeof t.spaces.youAre]
          : spaceRoleName(space.role, space.permissions, undefined, space.roleName)
  const note = line(whose, ...marks(space), kept && t.spaces.keptNote)
  return (
    <div className="flex items-center gap-3 px-1.5 py-2" data-slot="space-head">
      <SpaceTile icon={space.icon} large />
      <span className="flex min-w-0 flex-col leading-tight">
        <span className="truncate text-base font-semibold">{space.name}</span>
        {/* Both lines of a long one are read, in a menu this narrow. */}
        {note && <span className="line-clamp-2 text-xs text-muted-foreground">{note}</span>}
      </span>
    </div>
  )
}

// One space: chosen by its row, pinned by the button on it. The button is an item of its own, so the arrow keys reach
// it, and it keeps the menu open.
function SpaceRow({ space, query, current }: { space: SpaceInfo; query: string; current: boolean }) {
  const togglePin = usePinToggle()
  const note = line(space.personal && t.spaces.personal, ...marks(space))
  const pin = space.pinned ? t.spaces.unpin(space.name) : t.spaces.pin(space.name)
  return (
    <div className="relative flex" data-slot="space-row">
      <DropdownMenuRadioItem
        value={space.id}
        tone="accent"
        aria-current={current || undefined}
        className={cn(ROW, 'min-w-0 flex-1 pr-20')}
      >
        <SpaceTile icon={space.icon} />
        <Words name={space.name} note={note} query={query} />
      </DropdownMenuRadioItem>
      <DropdownMenuItem
        closeOnClick={false}
        aria-label={pin}
        title={pin}
        data-slot="space-pin"
        className="absolute top-1/2 right-8 size-8 -translate-y-1/2 justify-center p-0 max-md:size-11 max-md:min-h-11 pointer-coarse:size-11"
        onClick={() => togglePin(space)}
      >
        {space.pinned ? <Pin className="fill-current" /> : <Pin className="text-muted-foreground" />}
      </DropdownMenuItem>
    </div>
  )
}

function SpaceGroup({
  title,
  label,
  spaces,
  current,
  query = '',
}: {
  title?: string
  // What a group with no heading is called.
  label?: string
  spaces: SpaceInfo[]
  current: string | null
  query?: string
}) {
  if (spaces.length === 0) return null
  return (
    <DropdownMenuGroup aria-label={label}>
      {title && <DropdownMenuLabel>{title}</DropdownMenuLabel>}
      <Rows as="div">
        {spaces.map((s) => (
          <SpaceRow key={s.id} space={s} query={query} current={s.id === current} />
        ))}
      </Rows>
    </DropdownMenuGroup>
  )
}

// The two buttons under the head: the settings, and adding people or else renaming.
function HeadActions({ settings, other }: { settings?: SpaceAction; other?: SpaceAction }) {
  return (
    <DropdownMenuActions className="px-1.5 pb-1.5">
      {settings && (
        <DropdownMenuAction
          className="max-md:min-h-11"
          aria-label={spaceSettingsItem()}
          disabled={settings.disabled}
          onClick={settings.run}
          data-action="settings"
          {...settingsPreload}
        >
          <Settings />
          <span className="truncate">{settingsItem()}</span>
          <ProblemDot />
        </DropdownMenuAction>
      )}
      {other && (
        <DropdownMenuAction
          className="max-md:min-h-11"
          aria-label={other.key === 'rename' ? other.label : undefined}
          disabled={other.disabled}
          onClick={other.run}
          data-action={other.key}
        >
          {other.key === 'rename' ? <Pencil /> : <UserRoundPlus />}
          <span className="truncate">{other.key === 'rename' ? t.manage.rename : other.label}</span>
        </DropdownMenuAction>
      )}
    </DropdownMenuActions>
  )
}

// The menu that switches between spaces and does what can be done with them, opened by the sidebar's switcher and, on a
// phone, by the capsule on Home (SpaceCapsule). `trigger` is that button: its look, and what stands in it. From the top:
// the organization, the space in use and what is done with it, the others, the other place. Only the list of spaces
// scrolls; in a window too low for the rest, it gives way first and then the whole menu scrolls.
export function SpaceMenu({
  trigger,
  buttonRef,
}: {
  trigger: { slot: string; className: string; children: ReactNode; onPick?: () => void }
  buttonRef?: Ref<HTMLButtonElement>
}) {
  const { id, spaces } = useActiveSpace()
  const session = useSession().data
  const { current: place, places, switching } = useTenant()
  // The organizations are listed once the person has more than their own home.
  const orgs = places.length >= 2
  const here = places.find((p) => p.id === place) ?? places[0]
  const navigate = useNavigate()
  const current = spaces.find((s) => s.id === id)
  const [open, setOpen] = useState(false)
  const { actions: now, invite: canInvite, dialogs } = useSpaceActions({ beforeAsk: () => setOpen(false) })
  const actions = useItemsWhileClosed(open, now)
  const invites = useWhileClosed(open, !!canInvite)
  const invite = invites ? canInvite : undefined
  const action = (key: SpaceAction['key']) => actions.find((a) => a.key === key)
  const [make, keep, remove, report] = [action('new'), action('keep'), action('remove'), action('report')]
  // The other place of an app (docs/design/apps.md §6.8): the account from the pages on this device, those from the
  // account. Nothing comes into the menu while it is open.
  const found = useOtherPlace()
  const other = useWhileClosed(open, !!found) ? found : undefined
  const local = inLocalPlace()
  const OtherIcon = !local ? HardDrive : other?.used ? CircleUserRound : LogIn
  // With many spaces the list is the pinned ones and the last visited, and a search box finds the rest; the page of
  // all of them is one choice away. Up to LIST_ALL_UP_TO the list is every space. One alone is no list: it is the head.
  const many = spaces.length > LIST_ALL_UP_TO
  const listed = spaces.length > 1 || (spaces.length === 1 && spaces[0]!.id !== id)
  const [query, setQuery] = useState('')
  const searching = many && query.trim() !== ''
  const matches = searching ? searchSpaces(spaces, query).slice(0, SEARCH_SHOWN) : []
  const recent = many && !searching ? recentSpaces(spaces, id) : []
  const pinned = many && !searching ? pinnedSpaces(spaces) : []
  // In an organization that page also has the spaces open to everyone in it, however few are one's own.
  const all = many || (here && !here.home)
  // A space of this device and one of the account may have the same name.
  const title = local ? tpl.thisDevice : t.spaces.section

  return (
    <>
      <DropdownMenu
        open={open}
        onOpenChange={(on) => {
          setOpen(on)
          // At the next opening, not as this one goes.
          if (on) setQuery('')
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
          data-slot="space-menu"
          className="flex w-[min(20rem,calc(100vw-1rem))] max-w-(--available-width) min-w-[min(18rem,calc(100vw-1rem))] flex-col *:shrink-0"
          onKeyDownCapture={intoSearch}
          // A space or an organization chosen (by a finger or by Enter, which clicks).
          onClick={(e) => {
            if ((e.target as Element).closest('[role="menuitemradio"]')) trigger.onPick?.()
          }}
        >
          {orgs && (
            <>
              <OrgSection row={ROW} />
              <DropdownMenuSeparator />
            </>
          )}
          {current && (
            <DropdownMenuGroup aria-label={current.name}>
              <Head space={current} kept={!!keep?.checked} />
              <HeadActions settings={action('settings')} other={invite ?? action('rename')} />
              {keep && (
                <DropdownMenuSwitchItem
                  className={ROW}
                  checked={!!keep.checked}
                  disabled={keep.disabled}
                  closeOnClick={false}
                  onClick={keep.run}
                >
                  <span className="flex size-7 shrink-0 items-center justify-center text-muted-foreground">
                    <MonitorDown />
                  </span>
                  <span className="min-w-0 truncate">{keep.label}</span>
                </DropdownMenuSwitchItem>
              )}
            </DropdownMenuGroup>
          )}
          {(listed || all || make) && current && <DropdownMenuSeparator />}
          {listed && (
            <div className="flex min-h-0 shrink! flex-col *:shrink-0">
              {many && (
                <input
                  type="search"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  onKeyDown={inSearch}
                  placeholder={t.spaces.searchCount(spaces.length)}
                  aria-label={t.spaces.searchSpaces}
                  data-slot="space-search"
                  className={SEARCH}
                />
              )}
              <div
                data-slot="space-list"
                className={cn(
                  'max-h-[min(26rem,60dvh)] overflow-y-auto',
                  // Where the window is low it gives way, down to 8rem; two rows are less than that, and stay whole.
                  spaces.length > 2 && 'min-h-32 shrink!',
                )}
              >
                <DropdownMenuRadioGroup value={id ?? ''} onValueChange={(v) => navigate(spaceUrls(String(v)).home())}>
                  {searching ? (
                    <SpaceGroup label={title} spaces={matches} current={id} query={query} />
                  ) : many ? (
                    <>
                      <SpaceGroup title={t.spaces.pinnedMark} spaces={pinned} current={id} />
                      <SpaceGroup title={t.spaces.recentHead} spaces={recent} current={id} />
                    </>
                  ) : (
                    <SpaceGroup title={title} spaces={spaces} current={id} />
                  )}
                </DropdownMenuRadioGroup>
                {searching && matches.length === 0 && (
                  <p className="px-2 py-3 text-sm text-muted-foreground">{t.spaces.noMatchSpaces}</p>
                )}
              </div>
            </div>
          )}
          {all && (
            <DropdownMenuItem className={ROW} onClick={() => navigate(ALL_SPACES_PATH)} data-action="all">
              <span className="flex size-7 shrink-0 items-center justify-center text-muted-foreground">
                <LayoutGrid />
              </span>
              <span className="min-w-0 flex-1 truncate">{t.spaces.allSpaces}</span>
              {many && <span className="text-xs text-muted-foreground tabular-nums">{spaces.length}</span>}
            </DropdownMenuItem>
          )}
          {make && <Act action={make} Icon={Plus} />}
          {other && (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuGroup>
                <DropdownMenuLabel>{local ? tpl.accountHead : tpl.thisDevice}</DropdownMenuLabel>
                <DropdownMenuItem className={ROW} onClick={() => void goToPlace(other)} data-action="place">
                  <Tile Icon={OtherIcon} />
                  <Words
                    name={local ? accountLabel(other) : tpl.pagesOnDevice}
                    note={local ? tpl.toAccount : tpl.noAccount}
                  />
                </DropdownMenuItem>
              </DropdownMenuGroup>
            </>
          )}
          {(remove || report) && (
            <>
              <DropdownMenuSeparator />
              {remove && <Act action={remove} Icon={hasFolders(session) ? FolderMinus : Trash2} />}
              {report && <Act action={report} Icon={Flag} />}
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
      {dialogs}
    </>
  )
}

function Act({ action, Icon }: { action: SpaceAction; Icon: LucideIcon }) {
  return (
    <DropdownMenuItem className={ROW} disabled={action.disabled} onClick={action.run} data-action={action.key}>
      <span className="flex size-7 shrink-0 items-center justify-center text-muted-foreground">
        <Icon />
      </span>
      <span className="min-w-0 truncate">{action.label}</span>
    </DropdownMenuItem>
  )
}
