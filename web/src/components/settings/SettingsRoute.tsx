import { OverList } from '@/components/ui/layerHead'
import { useCallback, useEffect, useLayoutEffect, type ReactNode, type RefObject, useRef, useState } from 'react'
import { SETTINGS_BODY, SETTINGS_DIALOG_SIZE, SETTINGS_HEAD, SETTINGS_NAV_WIDTH } from '@/components/layout/frames'
import { FindField, FindHits } from '@/components/find/Find'
import type { Entry } from '@/components/find/types'
import { useFind } from '@/components/find/useFind'
import { useFeature } from '@/lib/features'
import { ScrollDown } from '@/components/ui/scroll-down'
import { useScrollCurrentIntoView } from '@/components/ui/scroll-fade'
import { Link, Navigate, useLocation, useNavigate, useNavigationType } from 'react-router'
import { Dialog as DialogPrimitive } from '@base-ui/react/dialog'
import { ArrowLeft, Book, ChevronDown, LogOut, X } from 'lucide-react'
import { useQuery } from '@tanstack/react-query'
import { api } from '@/api/client'
import { keys, useAccount, useActiveSpace, useSession } from '@/api/hooks'
import { ErrorState } from '@/components/common'
import { isOn, useOrgPlace, usePresence, useStillUnderPointer } from '@/lib/known'
import { can, canWrite } from '@/lib/permissions'
import { useSpaceRights } from '@/lib/spaceRights'
import { SectionSkeleton } from '@/components/skeletons'
import { SECTION_STACK } from '@/lib/density'
import { Button } from '@/components/ui/button'
import { trapTab } from '@/components/ui/focusTrap'
import { makeGhost, useExitGhost } from '@/components/ui/exitGhost'
import { DialogOverlay, DialogPortal, DialogTitle } from '@/components/ui/dialog'
import { PageGate } from '@/components/ui/page-gate'
import { useIsMobile } from '@/hooks/use-mobile'
import { motionOk } from '@/lib/motion'
import { ownStep, swiped } from '@/lib/swiped'
import { useOverlayDocumentTitle } from '@/lib/useDocumentTitle'
import { t } from '@/i18n'
import { ts } from '@/i18n/signin'
import { useSignOut } from '@/components/layout/useSignOut'
import { viewAsId } from '@/lib/viewAs'
import { AddSignInMethod } from './AddSignInMethod'
import { GeneralPanel } from './GeneralPanel'
import { ConnectionsPanel } from './ConnectionsPanel'
import { ImportPanel } from './ImportPanel'
import { PreferencesPanel } from './PreferencesPanel'
import { NotificationSettings } from '@/components/notifications/NotificationSettings'
import { OrganizationsPanel } from './OrganizationsPanel'
import { ProfilePanel } from './ProfilePanel'
import { SecurityPanel } from './SecurityPanel'
import { ProblemDot } from './ProblemDot'
import { SettingsBar, SettingsList } from './SettingsList'
import { PageName, SectionIcon, SettingsNote } from './SettingsParts'
import {
  groupsOf,
  CLOUD,
  groupTitle,
  hasGroupsPart,
  hasHomePart,
  movedFrom,
  hasSpaceParts,
  hasStorageParts,
  isSectionId,
  MY_EXPORTS_HASH,
  resolveSection,
  SECTIONS,
  STORAGE_PART,
  settingsPath,
  settingsPlace,
  visibleSections,
  type BelowId,
  type SectionId,
  type Visibility,
} from './sections'
import { goesOver, shades, useSettingsWay } from './pageWay'
import { outOfSettings, useSettingsLink, type SettingsState } from './useSettings'
import { SyncPanel } from './SyncPanel'
import { useOffered } from './useAvailability'
import { MyGroupsPanel } from './MyGroupsPanel'
import { LocalSyncPanel } from './LocalRemote'
import { isLocalMulti } from '@/lib/localSpaces'
import { MembersPanel } from './MembersPanel'
import { arrive } from '@/components/ui/arrive'
import { Reveal, Rows, useOpening } from '@/components/ui/motion'
import { useQueryClient } from '@tanstack/react-query'
import { whenIdle } from '@/lib/preload'
import { readSection } from './sectionData'
import { chunk } from '@/lib/chunk'

// About has words of its own, read with it.
const AboutPanel = chunk(() => import('./AboutPanel'))
// The page types' editor is a chunk of its own, loaded when its section is opened.
const TypesPanel = chunk(() => import('./TypesPanel'))
// So is the home page's setup, which has the words of the home page with it.
const HomePanel = chunk(() => import('./HomePanel'))
// And the templates', which have the words of templates with them.
const TemplatesPanel = chunk(() => import('./TemplatesPanel'))
// And the API tokens', which have their own words.
const TokensPanel = chunk(() => import('./TokensPanel'))
// The blocked people have words of their own.
const BlockedPanel = chunk(() => import('./BlockedPanel'))
// Publishing has the words of public pages with it.
const PublishingPanel = chunk(() => import('./PublishingPanel'))
// Storage has its own words.
const StoragePanel = chunk(() => import('./StoragePanel'))

// The sections whose code is a chunk of its own: read ahead once the settings are open, and as an entry is pointed at.
const CODE: Partial<Record<SectionId, { ahead: () => void }>> = {
  about: AboutPanel,
  types: TypesPanel,
  general: HomePanel,
  templates: TemplatesPanel,
  tokens: TokensPanel,
  publishing: PublishingPanel,
  security: BlockedPanel,
  storage: StoragePanel,
}

// The sections to list, and the space whose sections are among them: until the spaces are known the one used last, with the
// sections it had.
function useListed(told: Visibility, resolving: boolean) {
  const { space, last, rights } = useSpaceRights()
  const shown = visibleSections({
    ...told,
    ...(last && {
      hasSpace: true,
      canRead: isOn(rights.read),
      canWrite: isOn(rights.write),
      canExport: isOn(rights.export),
      canManage: isOn(rights.manage),
      canMembers: isOn(rights.members),
      disabled: isOn(rights.disabled),
    }),
    spacesPending: resolving,
  })
  const offered = useOffered(
    shown.map((s) => s.id),
    space,
  )
  return { listed: shown.filter((s) => isOn(offered(s.id))), space }
}

// What a person does that ends the showing of the part an address names, and how long a page may take to fill in.
const OWN_MOVES = ['wheel', 'touchmove', 'pointerdown', 'keydown'] as const
const SETTLE_MS = 10_000

// The settings surface: one dialog, reached from `/settings/<section>`. It is a
// route so a link, a reload and the old addresses all work; what is behind it is
// not drawn (the address says "settings", not "settings over this page"), and
// closing goes back to where the person came from.
// In a narrow window `/settings` is the list of the sections, and each is a page over it with an entry of its own in the
// history: back closes the page, then the list.
// A page below a section (`/settings/security/add`) has an entry of its own at any width: back leads to the section, which
// stays under it as it was.
export default function SettingsRoute() {
  const navRef = useRef<HTMLElement>(null)
  useScrollCurrentIntoView(navRef)
  // Narrower than 768 px the settings are a list, and a page of its own over it for each section.
  const narrow = useIsMobile()
  const popup = useSettingsWay(narrow, useNavigationType() === 'POP', useExitGhost())
  const location = useLocation()
  const place = settingsPlace(location.pathname)
  const requested = place?.section
  const navigate = useNavigate()
  const session = useSession().data
  // The groups the person administers decide whether Organizations has them (the account is read for it
  // only in accounts mode: single-user mode has none).
  const accountQuery = useAccount(session?.mode === 'accounts' && !!session.user)
  const account = accountQuery.data
  const { id: space, spaces, resolving, failed } = useActiveSpace()
  // An address that names the groups one administers waits for the account that says whether the person has it.
  // (Asked for again after a failure the section stays: one that came anew would ask once more, and never end.)
  const spacesReady = !resolving && !(accountQuery.isLoading && accountQuery.errorUpdateCount === 0)

  const current = spaces.find((s) => s.id === space)
  const visibility: Visibility = {
    mode: session?.mode,
    localSync: isLocalMulti(session) && session?.local?.sync === true,
    signedIn: !!session?.user,
    administersGroup: account?.groups.some((g) => g.admin) === true,
    hasSpace: !!current,
    canRead: can(current, 'read'),
    canWrite: canWrite(current),
    canExport: current?.canExport,
    canManage: can(current, 'manage'),
    canMembers: can(current, 'members'),
    disabled: current?.disabled === true,
    spacesPending: !spacesReady,
  }
  const shown = visibleSections(visibility)
  // A section of a space that is named and cannot be opened, or could not be asked for, stays where it is and says so:
  // no other space's takes its place. A person who has no space at all goes on to a section they have.
  // What the address names: of a part that had a section of its own, the page that has it.
  const moved = movedFrom(requested)
  const named = moved?.section ?? requested
  const asked = SECTIONS.find((s) => s.group === 'space' && s.id === named)?.id
  const unopened = !!session && spacesReady && !current && !!asked && (space !== null || failed !== null)
  const section = unopened ? asked : resolveSection(named, visibility)
  const notOpened = failed ? (
    <ErrorState error={failed.error} message={failed.message} onRetry={failed.retry} />
  ) : (
    <SettingsNote>{t.editor.spaceMissing}</SettingsNote>
  )
  // What is listed goes by the answers of last time until those of the server are in (lib/known), and what was never
  // known is not listed: nothing shows and then goes. Where an address leads waits for the server's answers, above. What
  // this server cannot offer is not listed either; its address still opens the section, which says why there is nothing.
  const { listed: known, space: listedSpace } = useListed(visibility, resolving)
  // The code of the listed sections is read when the page is idle (lib/chunk leaves it alone where data is saved).
  const listedIds = known.map((s) => s.id).join(' ')
  useEffect(
    () => whenIdle(() => listedIds.split(' ').forEach((id) => CODE[id as SectionId]?.ahead()), 2000),
    [listedIds],
  )
  const qc = useQueryClient()
  // Not for the focus the dialog puts on its first entry as it opens: nobody has moved there.
  const acted = useRef(false)
  const near = (id: SectionId) => {
    const read = () => {
      CODE[id]?.ahead()
      if (space !== null || SECTIONS.find((s) => s.id === id)?.group !== 'space') readSection(qc, id, space ?? '')
    }
    return { onPointerEnter: read, onPointerDown: read, onFocus: () => void (acted.current && read()) }
  }
  // An address with a hash (`#space-export-title`) shows that part of the section once it is drawn.
  const { hash } = location
  const drawn = !!session && spacesReady
  const bodyRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!hash || !drawn) return
    let id = hash.slice(1)
    try {
      id = decodeURIComponent(id)
    } catch {
      // Not an encoded name: used as it is.
    }
    // The dialog is drawn again after an address was forwarded to another section: the part may not be there yet.
    let tries = 0
    let timer: number | undefined
    const scroll = () => document.getElementById(id)?.scrollIntoView({ block: 'start' })
    // Until its lists have loaded the page is short, and the scroll stops before the part is at the top: it is shown again
    // each time the page grows, until the person does something of their own or the page has had its time to load.
    const grown = new ResizeObserver(scroll)
    const stop = () => {
      window.clearTimeout(timer)
      grown.disconnect()
      for (const e of OWN_MOVES) document.removeEventListener(e, stop, true)
    }
    const show = () => {
      if (document.getElementById(id)) {
        scroll()
        if (bodyRef.current) grown.observe(bodyRef.current)
        timer = window.setTimeout(stop, SETTLE_MS)
      } else if (tries++ < SETTLE_MS / 50) timer = window.setTimeout(show, 50)
    }
    for (const e of OWN_MOVES) document.addEventListener(e, stop, { capture: true, passive: true })
    show()
    return stop
    // The key: a link to the part the address already names shows it again.
  }, [hash, drawn, section, location.key, bodyRef])

  const inside = useSettingsLink()
  const multipleEmails = isOn(useFeature('accounts.multipleEmails'))
  // The list of one's tokens is there while tokens are on, and for who still has some (as the page draws it).
  const making = useFeature('tokens.access')
  const mine = useQuery({
    queryKey: keys.tokens,
    queryFn: ({ signal }) => api.tokens(signal),
    staleTime: 15_000,
    enabled: making === 'off',
    retry: false,
  })
  const some = usePresence('tokens.kept', mine.data && mine.data.tokens.length > 0, useOrgPlace(), mine.error)
  const tokensListed = making !== 'off' || isOn(some)
  const opened = location.state as SettingsState | null
  const { from, list: overList, section: overSection } = opened ?? {}
  const out = outOfSettings(opened)
  const close = useCallback(() => {
    // Opened from inside the app: the entry before this one is where the person was, or the one before those of the settings.
    if (from) {
      ownStep()
      navigate(out)
    } else navigate('/', { replace: true })
  }, [from, out, navigate])

  // An address that names no section, or one this person does not have, goes
  // to the section they would get; the query (a failed sign-in link says why in
  // `?sso_error=`) and where to return to are kept.
  // A link that failed comes back to plain `/settings?sso_error=…`: its message is
  // shown where the linked sign-ins are. A GitHub connection for repos that
  // failed comes back to `/settings?connection_error=…`, explained on its own section.
  const query = new URLSearchParams(location.search)
  // The export link of a space in the account data (`/settings/general?space=…#space-export-title`, an address the server
  // writes into the zip) names the section the space's export moved to.
  // My data, the section that had the person's exports, is part of Import & export now.
  const toExports = requested === 'data' && session?.mode === 'accounts' && !!session.user
  // Usage, the section that had what the person's spaces take on the server, is a part of Storage now.
  const toCloud = requested === 'usage' && hasStorageParts(visibility).cloud
  if (toCloud) query.set(STORAGE_PART, CLOUD)
  const landing = toExports
    ? 'import'
    : toCloud
      ? 'storage'
      : requested === 'general' && location.hash === '#space-export-title' && hasSpaceParts(visibility)
        ? 'import'
        : requested === undefined && query.has('connection_error') && shown.some((s) => s.id === 'connections')
          ? 'connections'
          : requested === undefined && query.has('sso_error') && shown.some((s) => s.id === 'security')
            ? 'security'
            : section
  // In a narrow window an address that names no page the person has is the list.
  const toList = narrow && drawn && landing === section && named !== section
  const listShown = narrow && (requested === undefined || toList)
  // While it is not yet known what the person has, the page keeps the name its address says.
  const pageName = t.settingsUi.sections[!drawn && isSectionId(named) ? named : section]
  // The page below the section, by its address as well.
  const below = !listShown && (!drawn || section === named) ? place?.below : undefined
  const belowName = below && BELOW_NAME[below]()
  useOverlayDocumentTitle(`${listShown ? '' : `${belowName ?? pageName} · `}${t.settingsUi.title} · ${t.appName}`)

  const { list, pane, over, leaving, leavingOver, ownRef } = usePageOver(narrow, listShown, section, below)
  const still = useStillUnderPointer(
    narrow ? list : navRef,
    known.map((s) => s.id),
  )
  // The sections of the space are folded away while another is open: they come with the one that is opened in them.
  const inSpace = !listShown && SECTIONS.some((s) => s.id === section && s.group === 'space')
  const [unfolded, setUnfolded] = useState(inSpace)
  const [wasInSpace, setWasInSpace] = useState(inSpace)
  if (wasInSpace !== inSpace) {
    setWasInSpace(inSpace)
    if (inSpace) setUnfolded(true)
  }
  const fold =
    session?.mode === 'accounts' && session.user ? { open: unfolded, turn: () => setUnfolded(!unfolded) } : undefined
  // The settings may be closed while the page behind them still asks about what signing out would lose.
  const signOut = useSignOut()
  const leavingAccount = useRef<AbortController | null>(null)
  useEffect(() => () => leavingAccount.current?.abort(), [])
  const leaveAccount = () => {
    leavingAccount.current = new AbortController()
    void signOut({ signal: leavingAccount.current.signal })
  }
  const canLeave = session?.mode === 'accounts' && !!session.user && !viewAsId()
  const listed = still.map((id) => known.find((s) => s.id === id) ?? SECTIONS.find((s) => s.id === id)!)
  const back = () => {
    ownRef.current = true
    // Opened from what it lies over: that is the entry before this one. Opened by a link, that takes the page's place.
    if (below ? overSection : overList) {
      ownStep()
      navigate(-1)
    } else navigate(below ? settingsPath(section) : '/settings', { replace: true, state: inside.state })
  }

  const find = useFind(
    () => import('./findIndex'),
    () => ({
      ...visibility,
      multipleEmails,
      tokensListed,
      listed: known,
      space: listedSpace ?? undefined,
      spaceName: current?.name,
    }),
  )
  // As a press on the section in the list, and then to the place in it.
  const choose = (hit: Entry) => {
    const state = narrow ? { ...inside.state, list: true, steps: (inside.state.steps ?? 0) + 1 } : inside.state
    navigate(hit.to, { replace: !narrow, state })
    find.show(hit)
  }

  // The dialog stays as the address changes: what is listed already does not go and come again.
  const leads =
    !session || !spacesReady ? null : toList && requested !== undefined ? (
      <Navigate to={{ pathname: '/settings', search: location.search }} state={location.state} replace />
    ) : !toList && requested !== landing ? (
      <Navigate
        to={{
          pathname: settingsPath(landing),
          search: toCloud ? `?${query}` : location.search,
          hash: toExports ? MY_EXPORTS_HASH : location.hash || (moved?.has(visibility) ? moved.hash : ''),
        }}
        state={location.state}
        replace
      />
    ) : null

  // The sections that need a space are only drawn while it can be opened, so
  // `sp` is a real space id whenever one of them is showing.
  const sp = space ?? ''
  let body: ReactNode = <SectionSkeleton />
  // Import & export has the person's own exports too, of every space: they are there all the same.
  if (unopened && section !== 'import') body = notOpened
  else if (session && spacesReady && !leads) {
    switch (section) {
      case 'profile':
        body = <ProfilePanel />
        break
      case 'security':
        body = (
          <div className={`flex flex-col ${SECTION_STACK}`}>
            <SecurityPanel />
            <BlockedPanel waiting={<SectionSkeleton />} />
          </div>
        )
        break
      case 'tokens':
        body = <TokensPanel waiting={<SectionSkeleton />} />
        break
      case 'organizations':
        body = (
          <div className={`flex flex-col ${SECTION_STACK}`}>
            <OrganizationsPanel />
            {hasGroupsPart(visibility) && <MyGroupsPanel />}
          </div>
        )
        break
      case 'connections':
        body = <ConnectionsPanel />
        break
      case 'preferences':
        body = <PreferencesPanel />
        break
      case 'notifications':
        body = <NotificationSettings />
        break
      case 'general':
        body = (
          <div className={`flex flex-col ${SECTION_STACK}`}>
            <GeneralPanel space={sp} />
            {hasHomePart(visibility) && <HomePanel key={sp} waiting={<SectionSkeleton />} canManage />}
          </div>
        )
        break
      case 'types':
        body = <TypesPanel waiting={<SectionSkeleton />} canManage={can(current, 'manage')} />
        break
      case 'templates':
        body = <TemplatesPanel waiting={<SectionSkeleton />} canManage={can(current, 'manage')} />
        break
      case 'members':
        body = <MembersPanel space={sp} />
        break
      case 'sync':
        body = isLocalMulti(session) ? <LocalSyncPanel space={sp} /> : <SyncPanel space={sp} />
        break
      case 'publishing':
        body = <PublishingPanel waiting={<SectionSkeleton />} />
        break
      case 'storage':
        body = <StoragePanel waiting={<SectionSkeleton />} {...hasStorageParts(visibility)} />
        break
      case 'about':
        body = <AboutPanel waiting={<SectionSkeleton />} />
        break
      case 'import':
        body = (
          <>
            {unopened && notOpened}
            <ImportPanel space={sp} canWrite={visibility.canWrite} />
          </>
        )
        break
    }
  }

  return (
    <>
      {leads}
      <DialogPrimitive.Root
        open
        onOpenChange={(open) => {
          if (open) return
          // Escape closes what is on top: the page over the list first.
          if (narrow && !listShown) back()
          else close()
        }}
      >
        <DialogPortal>
          {/* On a phone they are a page: what is dark under them is the slide's (pageWay). */}
          <DialogOverlay page className="max-md:hidden" />
          <DialogPrimitive.Popup
            data-slot="settings-dialog"
            data-layer="window"
            ref={popup}
            // The open section's entry (a ring on another one would read as a second selection), not the field: a
            // phone's keyboard does not come up by itself.
            initialFocus={() => {
              const dialog = document.querySelector<HTMLElement>('[data-slot="settings-dialog"]')
              const first = narrow ? '[data-slot="settings-back"]' : 'nav a[aria-current="page"]'
              // (An entry that is not listed yet takes the focus from the dialog when it comes, below.)
              return dialog?.querySelector<HTMLElement>(first) ?? dialog
            }}
            onKeyDown={trapTab}
            onKeyDownCapture={() => (acted.current = true)}
            onPointerDownCapture={() => (acted.current = true)}
            className={`group/depth fixed inset-0 z-50 flex flex-col overflow-clip bg-background text-sm text-foreground outline-none duration-base ease-enter data-closed:duration-fast data-closed:ease-out data-open:animate-in data-open:fade-in-0 data-closed:animate-out data-closed:fill-mode-forwards data-closed:fade-out-0 md:inset-auto ${SETTINGS_DIALOG_SIZE} md:-translate-x-1/2 md:-translate-y-1/2 md:flex-row md:rounded-xl md:shadow-2xl md:ring-1 md:ring-foreground/10 md:data-open:zoom-in-95 data-nested-dialog-open:brightness-75`}
          >
            {narrow ? (
              <SettingsList
                key="list"
                ref={list}
                under={!listShown}
                // (Not for the account, which only says whether there is one row more: the list is there as the slide begins.)
                ready={!!session && (!resolving || listedSpace !== null)}
                listed={listed}
                user={session?.user}
                space={listedSpace ?? ''}
                spaceName={current?.name}
                state={inside.state}
                onBack={close}
                near={near}
                fold={fold}
                onSignOut={canLeave ? leaveAccount : undefined}
                search={<FindField find={find} onChoose={choose} />}
                found={find.searching && find.ready ? <FindHits find={find} onChoose={choose} /> : null}
              />
            ) : (
              <aside
                key="nav"
                className={`flex shrink-0 flex-col ${SETTINGS_NAV_WIDTH} border-r bg-sidebar text-sidebar-foreground`}
              >
                <OverList className="[--fade-ground:var(--sidebar)]">
                  <div className="flex h-12 items-center gap-1 px-5">
                    <DialogTitle className="text-base font-semibold">{t.settingsUi.title}</DialogTitle>
                  </div>
                  <div className="px-3 pb-1">
                    <FindField find={find} onChoose={choose} />
                  </div>
                </OverList>
                {/* The list keeps its place under what is found. */}
                <div className="relative flex min-h-0 flex-1 flex-col">
                  <ScrollDown
                    as="nav"
                    ref={navRef}
                    aria-label={t.settingsUi.nav}
                    className={`flex-1 px-3 pt-3 pb-4 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden ${find.searching && find.ready ? 'invisible' : ''}`}
                  >
                    <Rows as="div" className="flex flex-col gap-4">
                      {groupsOf(listed).map(({ group, sections }) => (
                        <div key={group} role="group" aria-label={groupTitle(group)}>
                          {group === 'space' && fold ? (
                            <button
                              type="button"
                              data-slot="space-fold"
                              aria-expanded={fold.open}
                              onClick={fold.turn}
                              className="flex h-8 w-full cursor-pointer items-center gap-2 rounded-md px-2.5 text-left text-sm text-muted-foreground outline-none transition-colors hover:bg-sidebar-accent/60 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50"
                            >
                              <Book aria-hidden="true" className="size-4 shrink-0" strokeWidth={1.75} />
                              <span className="shrink-0">{t.remote.spaceSettings}</span>
                              {!fold.open && <ProblemDot />}
                              <span className="min-w-0 flex-1 truncate text-right text-xs">{current?.name}</span>
                              <ChevronDown
                                aria-hidden="true"
                                className={`size-3.5 shrink-0 transition-transform duration-base ease-move ${fold.open ? 'rotate-180' : ''}`}
                              />
                            </button>
                          ) : (
                            <div className="px-2 pb-1 text-xs font-medium text-muted-foreground">
                              {groupTitle(group)}
                              {group === 'space' && current && (
                                <span className="ml-1 font-normal">· {current.name}</span>
                              )}
                            </div>
                          )}
                          <Reveal open={group !== 'space' || !fold || fold.open}>
                            <Rows className={`flex flex-col gap-0.5 ${group === 'space' && fold ? 'pt-0.5' : ''}`}>
                              {sections.map((s) => (
                                <li key={s.id} data-listed={s.id}>
                                  <Link
                                    {...near(s.id)}
                                    // A section of the space names it: a new tab has not this one's state.
                                    to={settingsPath(s.id, group === 'space' ? (listedSpace ?? undefined) : undefined)}
                                    replace
                                    state={inside.state}
                                    // From a page below it the section is a step back.
                                    onClick={(e) => {
                                      if (
                                        !below ||
                                        s.id !== section ||
                                        e.metaKey ||
                                        e.ctrlKey ||
                                        e.shiftKey ||
                                        e.altKey
                                      )
                                        return
                                      e.preventDefault()
                                      back()
                                    }}
                                    aria-current={s.id === section ? 'page' : undefined}
                                    ref={(a) => {
                                      if (
                                        s.id === section &&
                                        !acted.current &&
                                        document.activeElement?.getAttribute('data-slot') === 'settings-dialog'
                                      )
                                        a?.focus()
                                    }}
                                    className={`flex h-8 items-center gap-2 rounded-md px-2.5 text-sm whitespace-nowrap outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring/50 ${s.id === section ? 'bg-sidebar-accent font-medium text-sidebar-accent-foreground' : 'text-muted-foreground hover:bg-sidebar-accent/60 hover:text-foreground'}`}
                                  >
                                    <SectionIcon id={s.id} name={session?.user?.name} />
                                    {t.settingsUi.sections[s.id]}
                                    {s.id === 'general' && <ProblemDot />}
                                  </Link>
                                </li>
                              ))}
                            </Rows>
                          </Reveal>
                        </div>
                      ))}
                      {canLeave && (
                        <button
                          key="sign-out"
                          type="button"
                          data-slot="sign-out"
                          onClick={leaveAccount}
                          className="flex h-8 w-full shrink-0 cursor-pointer items-center gap-2 rounded-md px-2.5 text-left text-sm text-muted-foreground outline-none transition-colors hover:bg-sidebar-accent/60 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50"
                        >
                          <LogOut aria-hidden="true" className="size-4 shrink-0" strokeWidth={1.75} />
                          {t.userMenu.signOut}
                        </button>
                      )}
                    </Rows>
                  </ScrollDown>
                  <FindHits find={find} onChoose={choose} scrolls className="absolute inset-0 px-3 pt-3 pb-4" />
                </div>
              </aside>
            )}
            {!listShown && (
              // The same elements on both sides of 768 px: what was typed in the page stays.
              <div key="panes" className={narrow ? 'contents' : 'relative flex min-h-0 min-w-0 flex-1 flex-col'}>
                <Pane
                  key="pane"
                  ref={pane}
                  leaving={leaving}
                  narrow={narrow}
                  under={!!below}
                  section={section}
                  body={bodyRef}
                  space={sp}
                >
                  {narrow ? (
                    <SettingsBar title={pageName} named={!below} onBack={back} />
                  ) : (
                    <PaneHead>
                      <h2 className="truncate text-sm font-semibold">{pageName}</h2>
                    </PaneHead>
                  )}
                  <PageName.Provider value={pageName}>
                    <PageGate key={section} waiting={<SectionSkeleton />}>
                      {body}
                    </PageGate>
                  </PageName.Provider>
                </Pane>
                {below && (
                  <Pane key={below} ref={over} leaving={leavingOver} narrow={narrow} over section={section} space={sp}>
                    {narrow ? (
                      <SettingsBar title={belowName!} onBack={back} />
                    ) : (
                      <PaneHead>
                        <Button
                          variant="ghost"
                          size="icon-sm"
                          data-slot="settings-back"
                          aria-label={t.settingsUi.back}
                          className="-ml-2 shrink-0"
                          onClick={back}
                        >
                          <ArrowLeft aria-hidden="true" />
                        </Button>
                        <h2
                          data-slot="settings-name"
                          tabIndex={-1}
                          className="truncate text-sm font-semibold outline-none"
                        >
                          {belowName}
                        </h2>
                      </PaneHead>
                    )}
                    <PageName.Provider value={belowName!}>
                      <PageGate waiting={<SectionSkeleton />}>
                        {drawn ? <AddSignInMethod onAdded={back} /> : <SectionSkeleton />}
                      </PageGate>
                    </PageName.Provider>
                  </Pane>
                )}
              </div>
            )}
            {/* The dialog's own corner, not the right pane's header row. */}
            {!narrow && (
              <DialogPrimitive.Close
                key="close"
                render={
                  <Button
                    variant="ghost"
                    size="icon"
                    data-slot="settings-close"
                    className="absolute top-2 right-2 z-10"
                  />
                }
              >
                <X />
                <span className="sr-only">{t.settingsUi.close}</span>
              </DialogPrimitive.Close>
            )}
          </DialogPrimitive.Popup>
        </DialogPortal>
      </DialogPrimitive.Root>
    </>
  )
}

const BELOW_NAME: Record<BelowId, () => string> = { add: () => ts.methods.addTitle }

// The name of a section beside the navigation. It keeps the room of the scrollbar under it, so that both columns are one.
const PaneHead = ({ children }: { children: ReactNode }) => (
  <header className="scroll-gutter h-12 shrink-0 overflow-hidden border-b">
    <div className={`${SETTINGS_HEAD} h-full`}>
      {children}
      {/* The close button lies over this corner. */}
      <span aria-hidden="true" className="w-8 shrink-0" />
    </div>
  </header>
)

// A section, under its name: beside the navigation, or over the list in a narrow window. A page below it lies `over` it at
// any width.
function Pane({
  ref,
  leaving,
  narrow,
  under = false,
  over = false,
  section,
  body: given,
  space,
  children: [head, content],
}: {
  ref: RefObject<HTMLDivElement | null>
  // Takes the picture of a page that goes.
  leaving: RefObject<HTMLElement | null>
  narrow: boolean
  // A page lies over it: it stays as it is, out of reach, and unseen where that page is just there.
  under?: boolean
  over?: boolean
  section: SectionId
  body?: RefObject<HTMLDivElement | null>
  space: string
  children: [ReactNode, ReactNode]
}) {
  const own = useRef<HTMLDivElement>(null)
  const body = given ?? own
  // Another section takes the place of the one before.
  useOpening(section, body)
  useLayoutEffect(() => {
    const el = ref.current
    return () => {
      if (!el || !motionOk()) return
      const copy = makeGhost(el)
      copy.dataset.motionGhost = ''
      const top = el.querySelector(SCROLLER)?.scrollTop ?? 0
      leaving.current = copy
      if (top) copy.dataset.top = `${top}`
    }
  }, [ref, leaving])
  return (
    <div
      ref={ref}
      data-slot="settings-page"
      inert={under}
      className={`@container/pane isolate flex min-h-0 min-w-0 flex-1 flex-col ${narrow || over ? 'absolute inset-0 bg-background' : ''} ${under && !narrow ? 'invisible' : ''}`}
    >
      {head}
      <div
        data-slot="settings-scroll"
        data-pane-scroll=""
        data-under-bar=""
        className="scroll-gutter min-h-0 flex-1 overflow-y-auto overscroll-contain"
      >
        {/* The forms of one space are not another's: a jump in the history may change the space of the open settings. */}
        <div key={space} ref={body} className={SETTINGS_BODY}>
          {content}
        </div>
      </div>
    </div>
  )
}
const SCROLLER = '[data-slot="settings-scroll"]'

// How long the row of the page that was left is marked.
const MARK_MS = 1000

// A page comes from the right over the list, or over the section it is below, and goes the same way as a copy; what is
// come to is in place, and has the focus, from the first frame. In a wide window a page below a section fades in where the
// section was, and that where the page was, as another section does.
function usePageOver(narrow: boolean, listShown: boolean, section: SectionId, below: BelowId | undefined) {
  const list = useRef<HTMLDivElement>(null)
  const pane = useRef<HTMLDivElement>(null)
  const over = useRef<HTMLDivElement>(null)
  const leaving = useRef<HTMLElement | null>(null)
  const leavingOver = useRef<HTMLElement | null>(null)
  // The step back is that of the button in the bar.
  const own = useRef(false)
  // How deep: the list, a section, a page below it.
  const depth = listShown ? 0 : below ? 2 : 1
  const before = useRef<{ depth: number; section: SectionId; below?: BelowId } | null>(null)
  const type = useNavigationType()
  useLayoutEffect(() => {
    const was = before.current
    before.current = { depth, section, below }
    // (Where both go, the one that was on top.)
    const copy = leavingOver.current ?? leaving.current
    leaving.current = leavingOver.current = null
    const drawn = type === 'POP' && !own.current && swiped()
    own.current = false
    if (!was || was.depth === depth || (!narrow && was.section !== section)) return
    const layers = [list.current, pane.current, over.current]
    const top = layers[depth]
    if (!top) return
    const moves = narrow && motionOk() && !drawn
    if (!narrow) arrive([...top.querySelector(SCROLLER)!.firstElementChild!.children])
    const name = top.querySelector<HTMLElement>('[data-slot="settings-name"]')
    if (depth > was.depth) {
      name?.focus({ preventScroll: true })
      const under = layers[depth - 1]
      // (Two steps at once: what is between them was not on the screen to give way.)
      if (moves && under && depth - was.depth === 1) {
        goesOver(top, [under], false)
        shades(false, { over: under })
      }
      return
    }
    const row =
      depth === 0
        ? (top.querySelector<HTMLElement>(`[data-section="${was.section}"]`) ??
          top.querySelector<HTMLElement>('[data-slot="settings-back"]'))
        : top.querySelector<HTMLElement>(`[data-opens="${was.below}"]`)
    // (Not from the navigation beside it, where the person is.)
    if (!document.activeElement?.closest('nav')) {
      row?.focus({ preventScroll: true })
      // Its page may still be waited for.
      if (document.activeElement !== row) name?.focus({ preventScroll: true })
    }
    // It is where it was, unless the page was opened by a link. (A section is at its top then, where its button is.)
    if (depth === 0) row?.scrollIntoView({ block: 'nearest' })
    if (row?.dataset.section) row.dataset.marked = ''
    const timer = window.setTimeout(() => delete row?.dataset.marked, MARK_MS)
    if (moves && copy) {
      top.after(copy)
      const at = copy.dataset.top
      if (at) copy.querySelector(SCROLLER)!.scrollTop = Number(at)
      goesOver(copy, [top], true)
      shades(true, { over: top })
    }
    return () => {
      window.clearTimeout(timer)
      delete row?.dataset.marked
      copy?.remove()
    }
  }, [narrow, depth, section, below, type])
  return { list, pane, over, leaving, leavingOver, ownRef: own }
}
