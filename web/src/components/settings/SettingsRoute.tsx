import { lazy, Suspense, useCallback, useEffect, type ReactNode, useRef } from 'react'
import { SETTINGS_BODY, SETTINGS_DIALOG_SIZE, SETTINGS_NAV_WIDTH } from '@/components/layout/frames'
import { scrollFadeClass, useScrollCurrentIntoView, useScrollFade } from '@/components/ui/scroll-fade'
import { Link, Navigate, useLocation, useMatch, useNavigate } from 'react-router'
import { Dialog as DialogPrimitive } from '@base-ui/react/dialog'
import { ArrowLeft, X } from 'lucide-react'
import { useAccount, useActiveSpace, useSession } from '@/api/hooks'
import { ErrorState } from '@/components/common'
import { can, canWrite } from '@/lib/permissions'
import { SectionSkeleton } from '@/components/skeletons'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { trapTab } from '@/components/ui/focusTrap'
import { useExitGhost } from '@/components/ui/exitGhost'
import { DialogOverlay, DialogPortal, DialogTitle } from '@/components/ui/dialog'
import { useOverlayDocumentTitle } from '@/lib/useDocumentTitle'
import { t } from '@/i18n'
import { GeneralPanel } from './GeneralPanel'
import { ConnectionsPanel } from './ConnectionsPanel'
import { ImportPanel } from './ImportPanel'
import { PreferencesPanel } from './PreferencesPanel'
import { OrganizationsPanel } from './OrganizationsPanel'
import { ProfilePanel } from './ProfilePanel'
import { SecurityPanel } from './SecurityPanel'
import { ProblemDot } from './ProblemDot'
import { SectionIcon, SettingsNote } from './SettingsParts'
import {
  groupsOf,
  hasSpaceParts,
  MY_EXPORTS_HASH,
  resolveSection,
  SECTIONS,
  settingsPath,
  visibleSections,
  type Visibility,
} from './sections'
import { useSettingsLink, type SettingsState } from './useSettings'
import { SyncPanel } from './SyncPanel'
import { useUnavailable } from './useAvailability'
import { MyGroupsPanel } from './MyGroupsPanel'
import { LocalSyncPanel } from './LocalRemote'
import { isLocalMulti } from '@/lib/localSpaces'
import { MembersPanel } from './MembersPanel'

// The page types' editor is a chunk of its own, loaded when its section is opened.
const TypesPanel = lazy(() => import('./TypesPanel'))
// So is the home page's setup, which has the words of the home page with it.
const HomePanel = lazy(() => import('./HomePanel'))
// And the templates', which have the words of templates with them.
const TemplatesPanel = lazy(() => import('./TemplatesPanel'))
// And the API tokens', which have their own words.
const TokensPanel = lazy(() => import('./TokensPanel'))
// Usage has the words of quotas with it.
const UsagePanel = lazy(() => import('./UsagePanel'))
// Publishing has the words of public pages with it.
const PublishingPanel = lazy(() => import('./PublishingPanel'))

// A row of the navigation whose section is not yet known to be offered: the room it takes if it is, so the rest does not
// move when the answer comes.
function NavPending({ id }: { id: string }) {
  return (
    <div data-slot="nav-pending" data-section={id} className="flex h-10 items-center gap-2 px-2.5 md:h-8">
      <Skeleton className="size-4 shrink-0" />
      <Skeleton className="h-3.5 w-16" />
    </div>
  )
}

// What a person does that ends the showing of the part an address names, and how long a page may take to fill in.
const OWN_MOVES = ['wheel', 'touchmove', 'pointerdown', 'keydown'] as const
const SETTLE_MS = 10_000

// The settings surface: one dialog, reached from `/settings/<section>`. It is a
// route so a link, a reload and the old addresses all work; what is behind it is
// not drawn (the address says "settings", not "settings over this page"), and
// closing goes back to where the person came from.
export default function SettingsRoute() {
  const fadeRef = useRef<HTMLElement>(null)
  const ghost = useExitGhost()
  useScrollFade(fadeRef)
  useScrollCurrentIntoView(fadeRef)
  const requested = useMatch('/settings/:section')?.params.section
  const location = useLocation()
  const navigate = useNavigate()
  const session = useSession().data
  // The groups the person administers decide whether the Groups section is offered (the account is read for it
  // only in accounts mode: single-user mode has none).
  const accountQuery = useAccount(session?.mode === 'accounts' && !!session.user)
  const account = accountQuery.data
  const { id: space, spaces, resolving, failed } = useActiveSpace()
  // An address that names the Groups section waits for the account that says whether the person has it.
  const spacesReady = !resolving && !accountQuery.isLoading

  const current = spaces.find((s) => s.id === space)
  const visibility: Visibility = {
    mode: session?.mode,
    localMulti: isLocalMulti(session),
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
  const asked = SECTIONS.find((s) => s.group === 'space' && s.id === requested)?.id
  const unopened = !!session && spacesReady && !current && !!asked && (space !== null || failed !== null)
  const section = unopened ? asked : resolveSection(requested, visibility)
  const notOpened = failed ? (
    <ErrorState message={failed.message} onRetry={failed.retry} />
  ) : (
    <SettingsNote>{t.editor.spaceMissing}</SettingsNote>
  )
  // What this server cannot offer is not listed; its address still opens the section, which says why there is nothing.
  // What is still being asked is a placeholder row, neither listed nor left out: nothing shows and then goes.
  const { off: unavailable, pending } = useUnavailable(shown.map((s) => s.id))
  const listed = shown.filter((s) => !unavailable.includes(s.id))
  useOverlayDocumentTitle(`${t.settingsUi.sections[section]} · ${t.settingsUi.title} · ${t.appName}`)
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
      } else if (tries++ < 10) timer = window.setTimeout(show, 50)
    }
    for (const e of OWN_MOVES) document.addEventListener(e, stop, { capture: true, passive: true })
    show()
    return stop
    // The key: a link to the part the address already names shows it again.
  }, [hash, drawn, section, location.key])

  const inside = useSettingsLink()
  const from = (location.state as SettingsState | null)?.from
  const close = useCallback(() => {
    // Opened from inside the app: the entry before this one is where the person was.
    if (from) navigate(-1)
    else navigate('/', { replace: true })
  }, [from, navigate])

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
  const landing = toExports
    ? 'import'
    : requested === 'general' && location.hash === '#space-export-title' && hasSpaceParts(visibility)
      ? 'import'
      : requested === undefined && query.has('connection_error') && shown.some((s) => s.id === 'connections')
        ? 'connections'
        : requested === undefined && query.has('sso_error') && shown.some((s) => s.id === 'security')
          ? 'security'
          : section
  if (session && spacesReady && requested !== landing)
    return (
      <Navigate
        to={{
          pathname: settingsPath(landing),
          search: location.search,
          hash: toExports ? MY_EXPORTS_HASH : location.hash,
        }}
        state={location.state}
        replace
      />
    )

  // The sections that need a space are only drawn while it can be opened, so
  // `sp` is a real space id whenever one of them is showing.
  const sp = space ?? ''
  let body: ReactNode = <SectionSkeleton />
  // Import & export has the person's own exports too, of every space: they are there all the same.
  if (unopened && section !== 'import') body = notOpened
  else if (session && spacesReady) {
    switch (section) {
      case 'profile':
        body = <ProfilePanel />
        break
      case 'security':
        body = <SecurityPanel />
        break
      case 'tokens':
        body = (
          <Suspense fallback={<SectionSkeleton />}>
            <TokensPanel />
          </Suspense>
        )
        break
      case 'organizations':
        body = <OrganizationsPanel />
        break
      case 'groups':
        body = <MyGroupsPanel />
        break
      case 'connections':
        body = <ConnectionsPanel />
        break
      case 'usage':
        body = (
          <Suspense fallback={<SectionSkeleton />}>
            <UsagePanel />
          </Suspense>
        )
        break
      case 'preferences':
        body = <PreferencesPanel />
        break
      case 'general':
        body = <GeneralPanel space={sp} />
        break
      case 'types':
        body = (
          <Suspense fallback={<SectionSkeleton />}>
            <TypesPanel canManage={can(current, 'manage')} />
          </Suspense>
        )
        break
      case 'templates':
        body = (
          <Suspense fallback={<SectionSkeleton />}>
            <TemplatesPanel canManage={can(current, 'manage')} />
          </Suspense>
        )
        break
      case 'home':
        body = (
          <Suspense fallback={<SectionSkeleton />}>
            <HomePanel canManage={can(current, 'manage')} />
          </Suspense>
        )
        break
      case 'members':
        body = <MembersPanel space={sp} />
        break
      case 'sync':
        body = isLocalMulti(session) ? <LocalSyncPanel space={sp} /> : <SyncPanel space={sp} />
        break
      case 'publishing':
        body = (
          <Suspense fallback={<SectionSkeleton />}>
            <PublishingPanel />
          </Suspense>
        )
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
    <DialogPrimitive.Root open onOpenChange={(open) => !open && close()}>
      <DialogPortal>
        <DialogOverlay />
        <DialogPrimitive.Popup
          data-slot="settings-dialog"
          ref={ghost}
          onKeyDown={trapTab}
          className={`group/depth fixed inset-0 z-50 flex flex-col overflow-hidden bg-background pt-[env(safe-area-inset-top)] pr-[env(safe-area-inset-right)] pb-[env(safe-area-inset-bottom)] pl-[env(safe-area-inset-left)] md:p-0 text-sm text-foreground outline-none duration-100 data-open:animate-in data-open:fade-in-0 data-closed:animate-out data-closed:fill-mode-forwards data-closed:fade-out-0 md:inset-auto md:top-1/2 md:left-1/2 ${SETTINGS_DIALOG_SIZE} md:-translate-x-1/2 md:-translate-y-1/2 md:flex-row md:rounded-xl md:shadow-2xl md:ring-1 md:ring-foreground/10 md:data-open:zoom-in-95 data-nested-dialog-open:brightness-75`}
        >
          <aside
            className={`flex shrink-0 flex-col border-b ${SETTINGS_NAV_WIDTH} md:border-r md:border-b-0 md:bg-sidebar md:text-sidebar-foreground`}
          >
            <div className="flex items-center gap-1 py-1 pr-14 pl-2 md:px-5 md:pt-5 md:pr-14 md:pb-3">
              {/* On a phone the dialog is a screen of its own: a way back, where the thumb expects it. */}
              <DialogPrimitive.Close
                render={<Button variant="ghost" size="icon" className="size-11 shrink-0 md:hidden" />}
              >
                <ArrowLeft />
                <span className="sr-only">{t.settingsUi.back}</span>
              </DialogPrimitive.Close>
              <DialogTitle className="text-base font-semibold">{t.settingsUi.title}</DialogTitle>
            </div>
            <nav
              ref={fadeRef}
              aria-label={t.settingsUi.nav}
              className={`${scrollFadeClass} flex gap-4 px-3 pb-2 phone:pb-row-y md:flex-1 md:flex-col md:gap-4 md:overflow-x-visible md:overflow-y-auto md:px-3 md:pb-4`}
            >
              {groupsOf(listed).map(({ group, sections }) => (
                <div
                  key={group}
                  role="group"
                  aria-label={t.settingsUi.groups[group]}
                  className="flex items-center gap-1 md:block"
                >
                  <div className="hidden px-2 pb-1 text-xs font-medium text-muted-foreground md:block">
                    {t.settingsUi.groups[group]}
                    {group === 'space' && current && <span className="ml-1 font-normal">· {current.name}</span>}
                  </div>
                  <ul className="flex gap-1 md:flex-col md:gap-0.5">
                    {sections.map((s) =>
                      pending.includes(s.id) ? (
                        <li key={s.id} aria-hidden="true">
                          <NavPending id={s.id} />
                        </li>
                      ) : (
                        <li key={s.id}>
                          <Link
                            // A section of the space names it: a new tab has not this one's state.
                            to={settingsPath(s.id, group === 'space' ? sp : undefined)}
                            replace
                            state={inside.state}
                            aria-current={s.id === section ? 'page' : undefined}
                            className={`phone:row-inset flex h-10 items-center md:h-8 gap-2 rounded-md px-2.5 text-sm whitespace-nowrap outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring/50 ${s.id === section ? 'bg-sidebar-accent font-medium text-sidebar-accent-foreground' : 'text-muted-foreground hover:bg-sidebar-accent/60 hover:text-foreground'}`}
                          >
                            <SectionIcon id={s.id} name={session?.user?.name} />
                            {t.settingsUi.sections[s.id]}
                            {s.id === 'general' && <ProblemDot />}
                          </Link>
                        </li>
                      ),
                    )}
                  </ul>
                </div>
              ))}
            </nav>
          </aside>
          <div className="@container/pane flex min-h-0 min-w-0 flex-1 flex-col">
            <header className="flex h-14 shrink-0 items-center border-b px-4 md:px-8 md:pr-14 phone:sr-only">
              <h2 className="truncate text-sm font-semibold">{t.settingsUi.sections[section]}</h2>
            </header>
            <div className="scroll-gutter min-h-0 flex-1 overflow-y-auto overscroll-contain">
              {/* The forms of one space are not another's: a jump in the history may change the space of the open settings. */}
              <div key={sp} ref={bodyRef} className={SETTINGS_BODY}>
                {body}
              </div>
            </div>
          </div>
          {/* The dialog's own corner, not the right pane's header row. */}
          <DialogPrimitive.Close
            render={
              <Button
                variant="ghost"
                size="icon"
                data-slot="settings-close"
                className="absolute top-[calc(0.25rem+env(safe-area-inset-top))] right-[calc(0.5rem+env(safe-area-inset-right))] z-10 md:top-3 md:right-3"
              />
            }
          >
            <X />
            <span className="sr-only">{t.settingsUi.close}</span>
          </DialogPrimitive.Close>
        </DialogPrimitive.Popup>
      </DialogPortal>
    </DialogPrimitive.Root>
  )
}
