import { useLayoutEffect, useRef, useState, type ReactNode, type Ref } from 'react'
import { useNavigate } from 'react-router'
import {
  CircleUserRound,
  Flag,
  FolderMinus,
  HardDrive,
  Layers,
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
import { Rows, Steps } from '@/components/ui/motion'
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
import { LIST_ALL_UP_TO, pinnedSpaces, recentSpaces, SEARCH_SHOWN, searchSpaces } from '@/lib/spaceList'
import { ALL_SPACES_PATH, spaceUrls } from '@/lib/urls'
import { inSearch, intoSearch, ROW, ROWS, ScrollList, SEARCH, Words } from './menuParts'
import { OrgRow, OrgStep } from './TenantSwitcher'
import { useTenant } from './TenantProvider'
import { useSpaceActions, type SpaceAction } from './useSpaceActions'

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
        // The pins stand at the end, one under the other in every row; the check of the one in use is before its pin.
        className={cn(
          ROW,
          'min-w-0 flex-1 pr-17 max-md:pr-18 pointer-coarse:pr-18 [&_[data-slot=dropdown-menu-radio-item-indicator]]:right-10 max-md:[&_[data-slot=dropdown-menu-radio-item-indicator]]:right-11 pointer-coarse:[&_[data-slot=dropdown-menu-radio-item-indicator]]:right-11',
        )}
      >
        <SpaceTile icon={space.icon} />
        <Words name={space.name} note={note} query={query} />
      </DropdownMenuRadioItem>
      <DropdownMenuItem
        closeOnClick={false}
        aria-label={pin}
        title={pin}
        data-slot="space-pin"
        className="absolute top-1/2 right-0 size-8 -translate-y-1/2 justify-center p-0 max-md:size-11 max-md:min-h-11 pointer-coarse:size-11"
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
      <Rows as="div" className={ROWS}>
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
  // The two steps of the menu: the spaces, and switching the organization.
  const [step, setStep] = useState<'spaces' | 'orgs'>('spaces')
  const popup = useRef<HTMLDivElement>(null)
  // The focus goes with the step: to the way back, and back to the row that led there.
  const shownStep = useRef(step)
  // Whether the step was asked for by a key. After a press by a pointer no row is lit: the menu itself has the focus.
  const byKey = useRef(false)
  const go = (to: 'spaces' | 'orgs', key: boolean) => {
    byKey.current = key
    setStep(to)
  }
  useLayoutEffect(() => {
    if (shownStep.current === step) return
    shownStep.current = step
    const row = `[data-slot="${step === 'orgs' ? 'org-back' : 'space-org'}"]`
    const to = byKey.current ? popup.current?.querySelector<HTMLElement>(row) : popup.current
    to?.focus({ preventScroll: true })
  }, [step])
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
        onOpenChange={(on, details) => {
          // Escape goes back a step before it closes.
          if (!on && step === 'orgs' && details.reason === 'escape-key') {
            details.cancel()
            return go('spaces', true)
          }
          setOpen(on)
          // At the next opening, not as this one goes.
          if (!on) return
          setQuery('')
          setStep('spaces')
          shownStep.current = 'spaces'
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
          ref={popup}
          align="start"
          data-menu="space"
          className="flex w-[min(20rem,calc(100vw-1rem))] max-w-(--available-width) min-w-[min(18rem,calc(100vw-1rem))] flex-col *:shrink-0"
          onKeyDownCapture={intoSearch}
          // A space or an organization chosen (by a finger or by Enter, which clicks).
          onClick={(e) => {
            if ((e.target as Element).closest('[role="menuitemradio"]')) trigger.onPick?.()
          }}
        >
          <Steps step={step} depth={step === 'orgs' ? 1 : 0} className="flex min-h-0 shrink! flex-col">
            {step === 'orgs' ? (
              <OrgStep key="orgs" onBack={(key) => go('spaces', key)} />
            ) : (
              <div key="spaces" className={cn(ROWS, 'min-h-0 shrink! *:shrink-0')}>
                {orgs && (
                  <>
                    <OrgRow onOpen={(key) => go('orgs', key)} />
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
                        // Not where the focus goes as the menu opens, which would bring up a keyboard: the arrows lead into it.
                        tabIndex={-1}
                        data-slot="space-search"
                        className={SEARCH}
                      />
                    )}
                    <ScrollList data-slot="space-list" gives={spaces.length > 2}>
                      <DropdownMenuRadioGroup
                        value={id ?? ''}
                        onValueChange={(v) => navigate(spaceUrls(String(v)).home())}
                      >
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
                    </ScrollList>
                  </div>
                )}
                {all && (
                  <DropdownMenuItem className={ROW} onClick={() => navigate(ALL_SPACES_PATH)} data-action="all">
                    <span className="flex size-7 shrink-0 items-center justify-center text-muted-foreground">
                      <Layers />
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
              </div>
            )}
          </Steps>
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
