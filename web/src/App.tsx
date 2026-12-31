import {
  cloneElement,
  useEffect,
  useState,
  useSyncExternalStore,
  type ComponentType,
  type ReactElement,
  type ReactNode,
} from 'react'
import type { RouteKind } from '@/components/skeletons'
import { matchRoutes, Navigate, Outlet, RouterProvider, useLocation, type RouteObject } from 'react-router'
import { MutationCache, QueryCache, QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { ThemeProvider } from '@/providers/theme'
import { Toaster } from '@/components/ui/sonner'
import { RescuedTexts } from '@/components/RescuedTexts'
import { UnsentTexts } from '@/components/UnsentTexts'
import { SignOutQuestion } from '@/components/layout/SignOutQuestion'
import { TooltipProvider } from '@/components/ui/tooltip'
import { toast } from 'sonner'
import {
  ApiError,
  getTermsNeeded,
  onAlreadyDone,
  onForbidden,
  onHold,
  onNextPerson,
  onOtherPerson,
  onTermsNeeded,
  onSignedOut,
  watchAccount,
  onSpaceAccess,
  onUnavailable,
  onViewAsEnded,
  watchPerson,
  watchShownPerson,
} from '@/api/client'
import {
  applyOtherPerson,
  forgetSpace,
  keys,
  lastSpace,
  refreshSpaceAccess,
  tabSpace,
  useSession,
  useSpaces,
} from '@/api/hooks'
import { noConsoleIn } from '@/api/admin'
import { AdminGate } from '@/components/admin/AdminGate'
import { SpaceCrossing } from '@/components/layout/SpaceCrossing'
import { SpaceGate } from '@/components/layout/SpaceGate'
import type { SessionInfo } from '@/api/types'
import { AppShell } from '@/components/layout/AppShell'
import { TitleStrip } from '@/components/layout/AppMenuButton'
import { TopBar } from '@/components/layout/TopBar'
import { BareShell } from '@/components/layout/BareShell'
import { AppPages } from '@/components/layout/AppPages'
import { ErrorState, PageFallback } from '@/components/common'
import type { LucideIcon } from 'lucide-react'
import { PAGE_ICONS } from '@/lib/pageIcons'
import {
  DocumentWaiting,
  HomeWaiting,
  OverCheck,
  OverDrop,
  OverNotifications,
  OverShared,
  OverTodos,
  RouteWaiting,
} from '@/components/layout/RouteWaiting'
import { FolderList, RecentList, SearchList, TagList } from '@/pages/Lists'
import { FirstSpace } from '@/components/layout/FirstSpace'
import { isLocalMulti } from '@/lib/localSpaces'
import { NotFoundPage } from '@/pages/NotFoundPage'
import { RememberAccount } from '@/components/auth/RememberAccount'
import { AuthFallback } from '@/components/auth/AuthFallback'
import { liftCover, useHoldCover } from '@/components/ui/cover'
import { ReverifyHost } from '@/components/auth/ReverifyDialog'
import { openDevicePages, unanswered, useDevicePlace } from '@/components/auth/useDevicePlace'
import { Button } from '@/components/ui/button'
import { te } from '@/i18n/entry'
import { signedOutUrl } from '@/lib/auth'
import { browserAddress, createOrgRouter } from '@/lib/orgAddress'
import { MY_EXPORTS_PATH, settingsPath } from '@/components/settings/sections'
import { isAdminPath } from '@/lib/realm'
import { isSettingsPath } from '@/components/settings/useSettings'
import { tcn } from '@/i18n/connection'
import { AdminRoute, HomePage, PageEditor, SettingsRoute } from '@/lib/preload'
import { chunk, type ReadCode, type Reading } from '@/lib/chunk'
import { installKeepPlace } from '@/lib/keepPlace'
import { SettingsSpacePlace } from '@/components/spaces/SettingsSpacePlace'
import { installPrintLight } from '@/lib/printReady'
import { refreshFeaturesOnRefusal } from '@/lib/features'
import { clientOfTenant } from '@/lib/tenantClient'
import { OfflineBar } from '@/components/OfflineBar'
import { ConnectionLabel } from '@/components/ConnectionLabel'
import { finishesSignIn } from '@/lib/shell'
import { FinishSignIn } from '@/components/auth/FinishSignIn'
import { anyUnsaved } from '@/editor/saveController'
import { textWaits } from '@/editor/unsentTexts'
import { UpdateHost } from '@/components/update/UpdateHost'
import { watchConnection, watchQueries } from '@/lib/connectionWatch'
import { StripOrgAddress, TenantProvider } from '@/components/layout/TenantProvider'
import { installSyncedPrefs } from '@/lib/syncedPrefs'
import { keepsFor } from '@/lib/lastAnswers'
import { t } from '@/i18n'
import { waysBeforeAnswer } from '@/lib/beforeAnswer'
import { pageData } from '@/lib/pageData'
import { tdr } from '@/i18n/drop'
import { tps } from '@/i18n/pageSharing'
import { tn } from '@/i18n/notify'
import { ttd } from '@/i18n/todos'
import { navLabel } from '@/lib/navEntries'
import { useAdoptAccountLanguage } from '@/lib/useAccountLanguage'
import { ViewAsBanner, ViewAsEnded } from '@/components/viewas/Banner'
import { NoticeHost } from '@/components/layout/Notice'
import { ViewRequestPrompt } from '@/components/viewas/ViewRequestPrompt'
import { Announcements } from '@/components/announcements/Announcements'
import { ScopedBanner } from '@/components/organizations/ScopedBanner'
import { viewAsId } from '@/lib/viewAs'
import { ToViewAs } from '@/components/viewas/ToViewAs'
import { ME_PATH } from '@/lib/navEntries'
import { SsoEntry } from '@/pages/auth/SsoEntry'
import {
  MailStopPage,
  ForgotPage,
  RegisterConfirmPage,
  RegisterPage,
  RegisterWaitingPage,
  ResetPasswordPage,
  VerifyEmailPage,
} from '@/pages/auth/mailChunks'

// The pages around signing in and the account are rarely visited and load on their own.
const LoginPage = chunk(() => import('@/pages/auth/LoginPage'))
// For the first draw of a page written for a visitor without a session (main.tsx).
export const readSignInPage = () => LoginPage.quietly()
const SetupPage = chunk(() => import('@/pages/auth/SetupPage'))
const InvitePage = chunk(() => import('@/pages/auth/InvitePage'))
const DisabledAccountPage = chunk(() => import('@/pages/auth/DisabledAccountPage'))
const HeldPage = chunk(() => import('@/pages/auth/HeldPage'))
const TermsPage = chunk(() => import('@/pages/auth/TermsPage'))
const PasswordChangePage = chunk(() => import('@/pages/auth/PasswordChangePage'))
const ConsentPage = chunk(() => import('@/pages/auth/ConsentPage'))
// The print view of a page: the page alone, with no app around it (it is a route outside AppShell).
const PrintPage = chunk(() => import('@/pages/PrintPage'))
const RulesPage = chunk(() => import('@/pages/RulesPage'))
const AccountDeletePage = chunk(() => import('@/pages/auth/AccountDeletePage'))
// A page opened by its link, one shown alone, and the list of those the person opened.
const LinkPage = chunk(() => import('@/pages/shared/LinkPage'))
const SharedRoute = chunk(() => import('@/pages/shared/SharedRoute'))
const SharedWithMePage = chunk(() => import('@/pages/SharedWithMePage'))
const ReportPage = chunk(() => import('@/pages/ReportPage'))
const ImportPage = chunk(() => import('@/pages/ImportPage'))
const CheckPage = chunk(() => import('@/pages/CheckPage'))
const TagsPage = chunk(() => import('@/pages/TagsPage'))
const AllFoldersPage = chunk(() => import('@/pages/AllFoldersPage'))
const AllSpacesPage = chunk(() => import('@/components/spaces/AllSpacesPage'))
// What the last entry of a phone's bar opens: the person, the spaces, the settings, the help.
const MePage = chunk(() => import('@/pages/MePage'))
const NotificationsPage = chunk(() => import('@/components/notifications/NotificationsPage'))
const NoticePage = chunk(() => import('@/components/notifications/NoticePage'))
// The drop area: the person's own place for what to take to another device (not in a space).
const DropPage = chunk(() => import('@/components/drop/DropPage'))
// The person's own to-dos with reminders, across every organization.
const TodosPage = chunk(() => import('@/components/todos/TodosPage'))

// The person's own preferences (table columns and widths, the tour) live in their personal space: this is the store the
// screens read them from, in place of the one that only knows this browser (see lib/syncedPrefs.ts).
const prefs = installSyncedPrefs()

// The most the first screen waits for the person's file: past it the browser's own copy is used, and the file is
// merged in when it comes.
const PREFS_WAIT_MS = 1200

// Reads the person's file once, before the pages that read their preferences are shown.
function PrefsGate({ userId, children }: { userId: string; children: ReactNode }) {
  // A view as a person reads nothing of the person's own: the browser's copy is used, and nothing is written back.
  const viewing = viewAsId() !== null
  // An app that begins with what is on the device has the file as it was last read, and does not wait.
  const [ready, setReady] = useState(
    () => viewing || prefs.status().hydrated || (keepsFor(userId) && prefs.has(userId)),
  )
  useEffect(() => {
    if (viewing) return
    let live = true
    const done = () => live && setReady(true)
    const wait = setTimeout(done, PREFS_WAIT_MS)
    void prefs.hydrate(userId).finally(() => {
      clearTimeout(wait)
      done()
    })
    return () => {
      live = false
      clearTimeout(wait)
    }
  }, [userId, viewing])
  // Straight from the sign-in, its page still lies over this one: it goes now that there is something to see.
  useEffect(() => {
    if (ready) liftCover()
  }, [ready])
  return ready ? children : <PageFallback />
}

// The pages without a session (and those a session is held at) are one card in a quiet frame, there from the start.
const card = (el: ReactElement<Reading>) =>
  cloneElement(el, {
    waiting: <AuthFallback />,
    unread: (retry) => <ErrorState place="screen" message={tcn.part} error={null} onRetry={retry} />,
  })

// No answer comes for the code of a page: said in its place, under its bar (or on the whole screen, with no app around).
const unreadPage: Reading['unread'] = (retry) => (
  <>
    <TopBar />
    <ErrorState place="page" message={tcn.part} error={null} onRetry={retry} />
  </>
)
const unreadScreen: Reading['unread'] = (retry) => (
  <ErrorState place="screen" message={tcn.part} error={null} onRetry={retry} />
)

// A route's chunk is read: its bar with its name, and the page's own shape in its place (RouteWaiting); the plain one for
// a page with no app around it.
const later = (
  Page: ComponentType<Reading>,
  kind?: RouteKind,
  title?: () => string,
  icon?: LucideIcon,
  more?: { back?: boolean; below?: boolean; counted?: boolean; above?: ReactNode },
) => (
  <Page
    waiting={kind ? <RouteWaiting kind={kind} title={title} icon={icon} {...more} /> : <PageFallback />}
    unread={kind ? unreadPage : unreadScreen}
  />
)

// A request refused with 403 feature_off means what is on screen is out of date: the features are read again, and what
// needs the feature goes away.
export const queryClient: QueryClient = new QueryClient({
  queryCache: new QueryCache({ onError: (e) => refreshFeaturesOnRefusal(queryClient, e) }),
  mutationCache: new MutationCache({ onError: (e) => refreshFeaturesOnRefusal(queryClient, e) }),
  defaultOptions: {
    queries: {
      // A query is not held back while the browser says it is offline: the request is made and fails with its own
      // error, which the page shows.
      networkMode: 'always',
      refetchOnWindowFocus: false,
      // What gets no answer is asked for once more by the request itself (api/client), and by nothing else.
      retry: false,
    },
    // Nor is a change: it would be made later, unannounced.
    mutations: { networkMode: 'always' },
  },
})
watchQueries(queryClient)
watchConnection(() => anyUnsaved() || textWaits())

// In accounts mode nothing but the sign-in pages is shown without a session:
// the first run goes to setup, everyone else to sign in, with the path to come
// back to. The session is fetched once and cached; a 401 anywhere flips it to
// signed out (see below), which lands here and sends the person to sign in. The
// editor's drafts are in the browser's storage and are not touched by any of it.
function AuthGate() {
  const session = useSession()
  // Terms that changed since the person agreed (any request refused with terms_required): the page below is shown in
  // place of the app until they agree.
  const termsNeeded = useSyncExternalStore(onTermsNeeded, getTermsNeeded)
  useLocation()
  // A tab that views the app as a person is not that person's browser.
  const own = session.data?.viewAs ? undefined : session.data?.user
  useAdoptAccountLanguage(session.data !== undefined, own?.id ?? null, own?.lang)
  // An app that has them: the pages of this device, where the server cannot be reached.
  const place = useDevicePlace()
  if (session.isPending) {
    // A page that was written for a visitor without a session: the sign-in page is there at once.
    if (pageData()) return <Navigate to={signedOutUrl(browserAddress())} replace />
    return <PageFallback />
  }
  // A tab that views the app as a person shows the person's app under the view's notice, or that the view is over.
  if (viewAsId() !== null) {
    const view = session.data?.viewAs
    const person = session.data?.user
    if (view && person)
      return (
        <PrefsGate key={person.id} userId={person.id}>
          <ViewAsBanner view={view} user={person.id} name={person.name} />
          <SpaceCrossing>
            <Outlet />
          </SpaceCrossing>
        </PrefsGate>
      )
    // A session without the view (the server does not know it) or the view's refusal; a failure to reach the server
    // is shown as any other below.
    if (session.data || (session.error instanceof ApiError && session.error.code === 'view_as_ended'))
      return <ViewAsEnded />
  }
  // Only when there is nothing to go on: a failed refresh in the background
  // (offline for a moment) must not take away the page someone is typing in.
  if (session.isError && !session.data) {
    // With nobody signed in the way on is the sign-in page, which says why it has no form and offers these pages.
    if (place.nobody && unanswered(session.error)) {
      if (place.pending) return <AuthFallback />
      // (An app that knows the ways in without the server has its sign-in page all the same.)
      if (place.local || waysBeforeAnswer(undefined, undefined, true))
        return <Navigate to={signedOutUrl(browserAddress())} replace />
    }
    const { local } = place
    return (
      <ErrorState
        place="screen"
        message={session.error.message}
        onRetry={() => void session.refetch()}
        error={session.error}
        elsewhere={
          local?.used && (
            <Button
              type="button"
              variant="ghost"
              size="lg"
              className="px-5"
              onClick={() => void openDevicePages(local)}
            >
              {te.open}
            </Button>
          )
        }
      />
    )
  }
  const s = session.data
  if (s.mode === 'accounts') {
    if (s.setup) return <Navigate to="/setup" replace />
    if (!s.user) return <Navigate to={signedOutUrl(browserAddress())} replace />
    // An account the site's administrator disabled: its session reaches its account data and signing out, and the
    // page that offers them is all there is.
    if (s.restricted) return card(<DisabledAccountPage />)
    // A person who must have a passkey and has none: nothing but the page to set one up.
    if (s.hold === 'passkey') return card(<HeldPage />)
    // A person who signed in with a temporary password: nothing but the page to choose their own.
    if (s.hold === 'password') return card(<PasswordChangePage />)
    // The terms of the site, or of an organization, changed: nothing but the page to agree to them.
    if (termsNeeded) return card(<TermsPage needed={termsNeeded} />)
    // A sign-in in an app that is not the app's yet.
    if (s.client === 'signin' && finishesSignIn()) return card(<FinishSignIn />)
  }
  // A session for one organization only says so above everything (its refusals elsewhere are not errors to show).
  const scoped = s.user?.scoped ? (s.user.tenants?.find((x) => x.id === s.user?.scoped)?.name ?? '') : ''
  return (
    <PrefsGate key={s.user?.id ?? 'local'} userId={s.user?.id ?? 'local'}>
      {s.user?.scoped && <ScopedBanner org={scoped} />}
      {/* What the tab reads is the current organization's (its own cache; every request names it). */}
      <SpaceCrossing>
        <TenantProvider>
          {/* An administrator's view that asks the person first: the dialog with its two answers. */}
          {s.mode === 'accounts' && s.user && <ViewRequestPrompt />}
          <Outlet />
          <Announcements />
        </TenantProvider>
      </SpaceCrossing>
    </PrefsGate>
  )
}

// `/` goes to the space used last, or the first one.
function ToLastSpace() {
  const spaces = useSpaces()
  const session = useSession()
  const { search, hash } = useLocation()
  // Up to the page it leads to: a copy that lies over it does not go in between.
  useHoldCover(spaces.isPending || !!spaces.data?.spaces.length)
  // It leads to the home of a space: that is what stands here meanwhile.
  if (spaces.isPending) return <HomeWaiting />
  if (spaces.isError && !spaces.data)
    return (
      <>
        <TopBar />
        <ErrorState
          place="page"
          error={spaces.error}
          message={spaces.error.message}
          onRetry={() => void spaces.refetch()}
        />
      </>
    )
  const list = spaces.data.spaces
  const last = lastSpace()
  const space = list.find((s) => s.id === last) ?? list[0]
  if (!space) return isLocalMulti(session.data) ? <FirstSpace /> : <NotFoundPage message={t.editor.spaceMissing} />
  return <Navigate to={`/s/${encodeURIComponent(space.id)}${search}${hash}`} replace />
}

// The sign-in page sends the person back to `/oauth/authorize?...`, an address of
// the server (an MCP client sent the browser there, and the server needed a
// session first). Now there is one: ask the server again, with a page load.
function ToTheServer() {
  const { pathname, search } = useLocation()
  useEffect(() => window.location.replace(pathname + search), [pathname, search])
  return <AuthFallback />
}

// The pages of the app, drawn by AppPages from the address the person was last at: while the settings dialog is open
// they stay where they were behind it (see components/layout/AppPages).
const pages: RouteObject[] = [
  { index: true, element: <ToLastSpace /> },
  // The full page of the notification center; on a phone it is where the bell goes.
  {
    path: 'notifications',
    element: later(NotificationsPage, 'narrow', () => tn.title, PAGE_ICONS.notifications, {
      below: true,
      above: <OverNotifications />,
    }),
  },
  // Where a press on a pushed notice leads: it goes on by itself.
  {
    path: 'notifications/:id',
    element: later(NoticePage, 'narrow', () => tn.title, PAGE_ICONS.notifications, { below: true }),
  },
  { path: ME_PATH.slice(1), element: later(MePage, 'narrow', () => navLabel('me'), PAGE_ICONS.me, { below: true }) },
  // The exports made in the background were a page of their own: they are in the settings now (Import & export).
  { path: 'exports', element: <Navigate to={MY_EXPORTS_PATH} replace /> },
  // The person's drop area (中转站): theirs alone, in no space.
  {
    path: 'drop',
    element: later(DropPage, 'narrow', () => tdr.title, PAGE_ICONS.drop, { above: <OverDrop /> }),
  },
  // The person's to-dos (待办): theirs alone, in no space.
  {
    path: 'todos',
    element: later(TodosPage, 'narrow', () => ttd.title, PAGE_ICONS.todos, { above: <OverTodos /> }),
  },
  {
    path: 'shared',
    element: later(SharedWithMePage, 'narrow', () => tps.shared.title, PAGE_ICONS.shared, {
      above: <OverShared />,
    }),
  },
  // Every space of the person, to find one and to pin it.
  {
    path: 'spaces',
    element: later(AllSpacesPage, 'list', () => t.spaces.allSpaces, PAGE_ICONS.spaces, { counted: true }),
  },
  { path: 'admin/*', element: <AdminGate /> },
  {
    path: 's/:space',
    element: <SpaceGate />,
    children: [
      { index: true, element: <HomePage waiting={<HomeWaiting />} unread={unreadPage} /> },
      { path: 'recent', element: <RecentList /> },
      { path: 'f/*', element: <FolderList /> },
      { path: 't/*', element: <TagList /> },
      { path: 'tags', element: later(TagsPage, 'list', () => t.tags.title, PAGE_ICONS.tags, { counted: true }) },
      // Every folder of the space, searchable: the sidebar lists only the first few.
      {
        path: 'folders',
        element: later(AllFoldersPage, 'list', () => t.allFolders.title, PAGE_ICONS.folders, { counted: true }),
      },
      { path: 'search', element: <SearchList /> },
      { path: 'import', element: later(ImportPage, 'import', () => t.import.title, PAGE_ICONS.import) },
      {
        path: 'check',
        element: later(CheckPage, 'list', () => t.general.checkTitle, PAGE_ICONS.check, {
          counted: true,
          above: <OverCheck />,
        }),
      },
      { path: 'p/:id', element: <PageEditor waiting={<DocumentWaiting />} /> },
      { path: '*', element: <NotFoundPage /> },
    ],
  },
  { path: '*', element: <NotFoundPage /> },
]

// The code of the page at a path, for a move that waits for it (lib/codeGate): what its route draws.
const coded: RouteObject[] = [{ path: 's/:space/p/:id/print', element: <PrintPage /> }, ...pages]
function codeAt(pathname: string): ReadCode | null {
  if (isSettingsPath(pathname)) return SettingsRoute
  // (Where there is no console, its address draws the page that leads nowhere: there is no code to wait for.)
  if (isAdminPath(pathname)) return noConsoleIn(queryClient.getQueryData(keys.session)) ? null : AdminRoute
  const part = (matchRoutes(coded, pathname)?.at(-1)?.route.element as ReactElement | undefined)?.type
  return typeof part === 'function' && 'quietly' in part ? (part as unknown as ReadCode) : null
}

// useBlocker (leave-with-unsaved-text guard) needs a data router. Its addresses carry the organization the tab is in
// (`/o/{slug}/…`, lib/orgAddress): the routes below are the app's own, the same in every organization.
const routes: RouteObject[] = [
  { path: 'login', element: card(<LoginPage />) },
  { path: 'login/sso', element: <SsoEntry /> },
  { path: 'setup', element: card(<SetupPage />) },
  { path: 'invite', element: card(<InvitePage />) },
  { path: 'register', element: card(<RegisterPage />) },
  { path: 'register/confirm', element: card(<RegisterConfirmPage />) },
  { path: 'register/waiting', element: card(<RegisterWaitingPage />) },
  { path: 'verify-email', element: card(<VerifyEmailPage />) },
  { path: 'forgot', element: card(<ForgotPage />) },
  { path: 'reset-password', element: card(<ResetPasswordPage />) },
  { path: 'mail/stop', element: card(<MailStopPage />) },
  { path: 'oauth/authorize', element: <ToTheServer /> },
  { path: 'as/:id', element: <ToViewAs /> },
  // The content rules and where a public page's "Report" link leads: signed in or not (docs/api.md, "Reports and
  // content rules").
  { path: 'rules', element: card(<RulesPage />) },
  { path: 'report', element: card(<ReportPage />) },
  // Where the deletion of an account is asked for without the app: the address given to the app stores.
  { path: 'account/delete', element: card(<AccountDeletePage />) },
  // Sharing one page (docs/api.md): signed in or not, with nothing of the app around it.
  { path: 'l/:link', element: later(LinkPage) },
  { path: 'shared/:space/:id', element: later(SharedRoute) },
  {
    element: <AuthGate />,
    children: [
      // The page an MCP client sends the person to; no app around it.
      { path: 'oauth/consent', element: card(<ConsentPage />) },
      // An address of an organization that the router was given whole (the sign-in page sends the person back to one):
      // the organization is taken off it, and the app goes on at the path inside.
      { path: 'o/*', element: <StripOrgAddress /> },
      // The print view of a page: opened in the same tab, with none of the app's chrome around it (no sidebar, no top bar),
      // behind the same gate as the page (another organization's space, a space switched off or being restored, an
      // administrator's view).
      {
        element: <BareShell />,
        children: [
          // (A layout without a path of its own: with one, `/s/{space}` alone would be this route, and blank.)
          {
            element: <SpaceGate bare />,
            children: [{ path: 's/:space/p/:id/print', element: later(PrintPage) }],
          },
        ],
      },
      {
        element: <AppShell />,
        children: [
          // Every address of the app: the pages, and over them the settings dialog (`/settings` with no section picks
          // the first one) when the address is its own. A route of its own would take the page away behind it.
          {
            path: '*',
            element: (
              <AppPages
                routes={pages}
                dialog={
                  <SettingsSpacePlace>
                    <SettingsRoute />
                  </SettingsSpacePlace>
                }
              />
            ),
          },
        ],
      },
    ],
  },
]
const router = createOrgRouter(routes, codeAt)

export default function App() {
  // A view as a person that the server says is over takes the tab's place (lib/viewAs).
  const [viewEnded, setViewEnded] = useState(false)
  useEffect(() => onViewAsEnded(() => setViewEnded(true)), [])
  // Ctrl/⌘+P on any page prints it in its light colors, whatever the theme.
  useEffect(() => installPrintLight(), [])
  // A window that gets wider or narrower shows the same part of the page.
  useEffect(() => installKeepPlace(), [])
  // A refused origin makes every request fail the same way; one notice that
  // stays until the page is reloaded says why.
  useEffect(() => onForbidden((message) => void toast.error(message, { id: 'forbidden', duration: Infinity })), [])
  // A write that was made before, whose answer is not given again: what is on screen shows it once it is read again.
  useEffect(() => onAlreadyDone((tenant) => void (clientOfTenant(tenant) ?? queryClient).invalidateQueries()), [])
  // The first 401 (the client reports it once) marks the session as gone.
  useEffect(
    () =>
      onSignedOut((endedReason) => {
        prefs.reset()
        // The sign-in page says why from the session it is given.
        queryClient.setQueryData<SessionInfo>(keys.session, (prev) => prev && { ...prev, user: null, endedReason })
      }),
    [],
  )
  // Another person signed in in another tab: this one shows their app, and nothing of the one before.
  useEffect(() => watchPerson(), [])
  useEffect(() => watchAccount(), [])
  useEffect(() => watchShownPerson(() => queryClient.getQueryData<SessionInfo>(keys.session)?.user?.id ?? null), [])
  // The notices of one person and the space they had open here are not those of the next who signs in without a load.
  useEffect(
    () =>
      onNextPerson(() => {
        toast.dismiss()
        forgetSpace(tabSpace())
      }),
    [],
  )
  useEffect(
    () =>
      onOtherPerson((session) => {
        applyOtherPerson(queryClient, session)
        // No id: under one that was just dismissed (onNextPerson) it would go with the earlier notice.
        toast(t.auth.otherPerson(session.user?.name ?? ''), { duration: 10_000 })
      }),
    [],
  )
  // Every request answers 403 `passkey_required` while the session is held: the session says so from then on.
  useEffect(
    () =>
      onHold((hold) => {
        queryClient.setQueryData<SessionInfo>(keys.session, (prev) => prev && { ...prev, hold })
      }),
    [],
  )
  // A request refused because the space was switched off, or the person's role
  // no longer allows it, or a space that is not there: the list says so too, once it
  // is read again (and the space an administrator is viewing, which the list lacks).
  useEffect(
    () =>
      onSpaceAccess(
        (space, notFound, tenant) => void refreshSpaceAccess(clientOfTenant(tenant) ?? queryClient, space, notFound),
      ),
    [],
  )
  // A write refused because the remote cannot be reached says the sync state
  // changed: look again, so the indicator by the space name is not out of date.
  useEffect(
    () =>
      onUnavailable((tenant) => {
        const qc = clientOfTenant(tenant) ?? queryClient
        void qc.invalidateQueries({ queryKey: keys.spaces })
        void qc.invalidateQueries({
          predicate: (q) => q.queryKey[0] === 'space' && q.queryKey[2] === 'remote',
        })
      }),
    [],
  )
  return (
    <ThemeProvider>
      <QueryClientProvider client={queryClient}>
        <TooltipProvider>
          <RememberAccount />
          <ReverifyHost />
          {viewEnded ? <ViewAsEnded /> : <RouterProvider router={router} />}
          <TitleStrip />
          <RescuedTexts />
          <UnsentTexts />
          <SignOutQuestion />
          <OfflineBar onUpdate={() => void router.navigate(settingsPath('about'))} />
          <NoticeHost />
          <ConnectionLabel />
          <Toaster />
          <UpdateHost />
        </TooltipProvider>
      </QueryClientProvider>
    </ThemeProvider>
  )
}
