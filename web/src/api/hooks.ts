// TanStack Query hooks over the API client.

import { createContext, useContext, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { useMatch } from 'react-router'
import {
  keepPreviousData,
  useInfiniteQuery,
  useIsMutating,
  useMutation,
  useQuery,
  useQueryClient,
  type InfiniteData,
  type Query,
  type QueryClient,
  type QueryKey,
  skipToken,
} from '@tanstack/react-query'
import { remindersChanged } from '@/lib/reminders'
import { makeNote } from '@/lib/capture'
import { forgetKept } from '@/lib/kept'
import { helpBeforeAnswer } from '@/lib/beforeAnswer'
import { keepHelp, type Help } from '@/lib/lastHelp'
import { linksHere } from '@/lib/siteLinks'
import { readyIcons } from '@/lib/linkIcons'
import { isLost } from '@/lib/failure'
import { keepsAnswers, pageOnDevice } from '@/lib/lastAnswers'
import { asWritten } from '@/lib/ownTexts'
import { openView } from '@/lib/adminView'
import { adoptCurrentTenantId, keepMadeFor } from '@/lib/currentTenant'
import { currentTenantId } from '@/lib/currentTenant'
import { currentPersonId } from '@/lib/currentPerson'
import { appClients, forgetTenantClients, mainClientOf, tenantOfClient } from '@/lib/tenantClient'
import { isOpen } from '@/lib/deviceSides'
import { browserNotifyOn } from '@/lib/browserNotify'
import { draftRef } from '@/editor/draftStore'
import { pageOf, settled } from '@/editor/pageLock'
import { waitForSaves } from '@/editor/saveController'
import { noteWrote, wroteKey } from '@/lib/homePrefs'
import { spaceUrls } from '@/lib/urls'
import type { WriteId } from './writeIds'
import { api, ApiError, setTermsNeeded, spaceApi } from './client'
import { clearPendingMethod } from '@/lib/lastAccount'
import { signOutTo } from '@/lib/auth'
import { finishesSignIn } from '@/lib/shell'
import { levelOf } from '@/lib/ownLevel'
import { parseTagColor } from '../lib/tagColors.ts'
import { byLinkOnly, can, permissionsOf, seesHistory, type SpacePermissions } from '../lib/permissions.ts'
import { can as holds } from '../lib/access.ts'
import { propsOfMeta } from '../lib/pageTypes.ts'
import type {
  Avatar,
  SpaceIcon,
  UserTenant,
  AccountInfo,
  AccountUsage,
  UsageSpaces,
  AssetsPlace,
  AttachmentsChoice,
  SpaceStorage,
  AssetsRemote,
  ConnectAssetsInput,
  MembersResponse,
  CreateSpaceInput,
  BatchPagesInput,
  ChecksResponse,
  FixCheckInput,
  AutoCleanup,
  AutoCleanupInput,
  PublishSection,
  Publishing,
  CleanupAttachmentsInput,
  NotificationList,
  ConnectAnswer,
  ConnectRemoteInput,
  Job,
  DailyPrefs,
  DailySettings,
  Favorite,
  FavoriteList,
  FavoriteRef,
  CreatePageInput,
  GroupsParams,
  ListParams,
  Member,
  Page,
  PageList,
  PageMeta,
  PatchPropsInput,
  Permission,
  ProblemKind,
  PutTemplateInput,
  PutViewsInput,
  Provider,
  Remote,
  SessionInfo,
  SignInAnswer,
  GeneralAccess,
  SpaceSharing,
  SpaceInfo,
  SpaceMove,
  RoleRef,
  SyncState,
  IconColor,
  TagColor,
  TagsResponse,
  TypeInput,
  User,
  ViewList,
  ViewScope,
  OwnLevel,
  StorageMode,
} from './types'
import type { AnnouncementBar } from './announcementTypes'
import { viewAsId } from '../lib/viewAs.ts'
import { pageLabel } from './pageLabel.ts'

// Everything of one space is under ['space', id, …], so switching space never
// shows another space's data and one invalidation covers a space.
export const keys = {
  session: ['session'] as const,
  spaces: ['spaces'] as const,
  account: ['account'] as const,
  providers: ['auth', 'providers'] as const,
  adminSecurity: ['admin', 'security'] as const,
  adminProviders: ['admin', 'providers'] as const,
  providerTemplates: ['admin', 'provider-templates'] as const,
  accountUsage: ['account', 'usage'] as const,
  accountUsageSpaces: ['account', 'usage', 'spaces'] as const,
  accountLinks: ['account', 'links'] as const,
  adminUsage: (tenant: string, over: boolean, near = false) => ['admin', 'usage', tenant, over, near] as const,
  adminGroups: ['admin', 'groups'] as const,
  adminGroupList: (q: string, source: string) => ['admin', 'groups', 'list', q, source] as const,
  adminGroupPeople: (id: string, q: string) => ['admin', 'groups', 'people', id, q] as const,
  adminGroupSpaces: (id: string) => ['admin', 'groups', 'spaces', id] as const,
  adminAudit: (filters: string) => ['admin', 'audit', 'list', filters] as const,
  adminAuditKinds: ['admin', 'audit', 'kinds'] as const,
  userPasskeys: (id: string) => ['users', 'passkeys', id] as const,
  users: ['users'] as const,
  userSearch: (q: string, tenant = '') =>
    tenant ? (['users', 'search', q, tenant] as const) : (['users', 'search', q] as const),
  invites: ['invites'] as const,
  tokens: ['tokens'] as const,
  grants: ['grants'] as const,
  adminSpaces: ['admin', 'spaces'] as const,
  adminSpaceList: (q: string, filter = '') => ['admin', 'spaces', 'list', q, filter] as const,
  adminStorage: ['admin', 'storage'] as const,
  adminStatus: ['admin', 'status'] as const,
  serverWork: ['admin', 'status-work'] as const,
  adminDashboard: ['admin', 'dashboard'] as const,
  tenantCount: ['admin', 'tenant-count'] as const,
  plans: ['admin', 'plans'] as const,
  secrets: (tenant: string) => ['admin', 'secrets', tenant] as const,
  tenantDomains: (tenant: string) => ['admin', 'domains', tenant] as const,
  tenantHosts: (tenant: string) => ['admin', 'hosts', tenant] as const,
  scim: (tenant: string) => ['admin', 'scim', tenant] as const,
  joinRequests: (tenant: string) => ['admin', 'join-requests', tenant] as const,
  feedback: ['admin', 'feedback'] as const,
  reports: ['admin', 'reports'] as const,
  drop: ['drop'] as const,
  tenantProviders: (tenant: string) => ['admin', 'providers', 'tenant', tenant] as const,
  siteDomains: ['admin', 'domains', '-site'] as const,
  adminMail: ['admin', 'mail'] as const,
  tenantMail: (tenant: string) => ['admin', 'mail', 'tenant', tenant] as const,
  tenantDaily: (tenant: string) => ['admin', 'daily', 'tenant', tenant] as const,
  tenantCaptcha: (tenant: string) => ['admin', 'captcha', 'tenant', tenant] as const,
  tenants: ['admin', 'tenants'] as const,
  // Under the tenants, so a rename (a write that reads the tenants again) reads the selector's names again.
  consoleScopes: ['admin', 'tenants', 'scopes'] as const,
  siteSettings: ['admin', 'settings', 'site'] as const,
  tenantSettings: (id: string) => ['admin', 'settings', 'tenant', id] as const,
  mySettings: (space: string) => ['settings', space] as const,
  adminDaily: ['admin', 'daily'] as const,
  adminConnectionList: ['admin', 'connections', 'list'] as const,
  adminForge: (id: string) => ['admin', 'connections', 'host', id] as const,
  adminGitHub: ['admin', 'connections', 'github'] as const,
  orgGitHubProviders: ['admin', 'github', 'providers'] as const,
  // Connections, for everyone: the providers and the caller's connection to each; the accounts to make a repository in; a repository list.
  connections: ['connections'] as const,
  connectionOwners: (provider: string) => ['connections', provider, 'owners'] as const,
  connectionRepos: (provider: string, which: string) => ['connections', provider, 'repos', which] as const,
  // A space an administrator opens without being a member of it.
  soughtSpace: (space: string) => ['spaceSought', space] as const,
  viewedSpace: (space: string) => ['admin', 'spaces', 'view', space] as const,
  // A space open to its organization that is not in the list, and the list of those that are open.
  openedSpace: (space: string) => ['openedSpace', space] as const,
  sharedSpaceIcon: (space: string) => ['sharedSpaceIcon', space] as const,
  openSpaces: ['openSpaces'] as const,
  sharing: (space: string) => ['space', space, 'sharing'] as const,
  space: (space: string) => ['space', space] as const,
  tree: (space: string) => ['space', space, 'tree'] as const,
  tags: (space: string) => ['space', space, 'tags'] as const,
  pages: (space: string) => ['space', space, 'pages'] as const,
  // The first pages of the folders open in the sidebar: apart from `pages`, so a stored draft (which only changes a
  // label in the person's own lists) does not read them all again.
  sidebar: (space: string) => ['space', space, 'sidebar'] as const,
  // The search over every space, for a text.
  searchAll: (q: string) => ['search', 'all', q] as const,
  types: (space: string) => ['space', space, 'types'] as const,
  // The templates of the space with its default templates; one template (with its body) is under it.
  templates: (space: string) => ['space', space, 'templates'] as const,
  template: (space: string, name: string) => ['space', space, 'templates', name] as const,
  // The check page: one listing for each kind (or all of them), read a cursor page at a time.
  // The notification center: the unread count (the bell), and the list for a kind and a filter.
  unread: ['notifications', 'unread'] as const,
  // The announcement bars, which come with the unread count.
  bars: ['notifications', 'bars'] as const,
  notifications: (kind: string, unread: boolean) => ['notifications', 'list', kind, unread] as const,
  checks: (space: string, kind: ProblemKind | '') => ['space', space, 'checks', kind] as const,
  // The table view's listing: kept apart from the list and card listings, which
  // ask for less, and which an edit of a cell does not read again.
  table: (space: string, params: ListParams) => ['space', space, 'pages', 'table', params] as const,
  list: (space: string, params: ListParams) => ['space', space, 'pages', 'list', params] as const,
  // The saved views of a folder or a tag.
  views: (space: string, scope: ViewScope) => ['space', space, 'views', scope] as const,
  // A board's counts and the cards of one of its columns; under `pages`, so a write of a page reads them again.
  groups: (space: string, params: GroupsParams) => ['space', space, 'pages', 'groups', params] as const,
  column: (space: string, params: ListParams) => ['space', space, 'pages', 'board', params] as const,
  // The pages of a calendar's or a timeline's window.
  range: (space: string, params: ListParams) => ['space', space, 'pages', 'range', params] as const,
  // Continuous reading: outside `pages`, since reading again every batch loaded (they hold whole texts) for each
  // change somewhere would be heavy; it is a snapshot that is taken afresh when the reading is opened.
  reading: (space: string, params: ListParams) => ['space', space, 'reading', params] as const,
  page: (space: string, id: string) => ['space', space, 'page', id] as const,
  // Under `pages`, so what writes a page reads them again.
  links: (space: string, id: string) => ['space', space, 'pages', 'links', id] as const,
  headings: (space: string, id: string) => ['space', space, 'pages', 'headings', id] as const,
  backlinks: (space: string, id: string) => ['space', space, 'pages', 'backlinks', id] as const,
  history: (space: string, id: string) => ['space', space, 'history', id, 'list'] as const,
  version: (space: string, id: string, commit: string) => ['space', space, 'history', id, 'version', commit] as const,
  remote: (space: string) => ['space', space, 'remote'] as const,
  connectJob: (space: string) => ['space', space, 'connect-job'] as const,
  spaceMove: (space: string) => ['space', space, 'storage-move'] as const,
  assetsRemote: (space: string) => ['space', space, 'remote', 'assets'] as const,
  missingAssets: (space: string) => ['space', space, 'assets', 'missing'] as const,
  members: (space: string) => ['space', space, 'members'] as const,
  spaceRoles: (space: string) => ['space', space, 'roles'] as const,
  effectiveMembers: (space: string, q: string) => ['space', space, 'members', 'effective', q] as const,
  groupSearch: (q: string) => ['groups', 'search', q] as const,
  // The home page: the day's text (by day, "another" and language), where it comes from, and a person's favorites.
  daily: (space: string, date: string, skip: number, lang: string) =>
    ['space', space, 'daily', date, skip, lang] as const,
  dailySettings: (space: string) => ['space', space, 'dailySettings'] as const,
  dailyPrefs: (space: string) => ['space', space, 'dailyPrefs'] as const,
  favorites: (space: string) => ['space', space, 'favorites'] as const,
}

export const PAGE_SIZE = 50
// The table view reads its rows in batches of this many.
export const TABLE_PAGE_SIZE = 100
export const HISTORY_PAGE_SIZE = 30
// A column of a board is read this many cards at a time.
export const BOARD_PAGE_SIZE = 20
// Continuous reading takes the most the server gives with the bodies.
export const READING_PAGE_SIZE = 20

export const syncOf = (s: SpaceInfo | undefined): SyncState => s?.sync ?? 'local'

// --- session and spaces ------------------------------------------------------

// Fetched once and kept: it only changes when this app signs in or out, or a
// request comes back 401 (see App.tsx), and each of those updates the cache.
//
// One for the tab, whatever organization it acts in: it is read from the site's client even under an organization's
// (lib/tenantClient). Its `current` and permissions are those of the organization the tab acts in (the requests carry it).
// A read that got no answer is made again by lib/connectionWatch, not by every part that is drawn meanwhile.
const unlessLost = <T, K extends QueryKey>(q: Query<T, Error, T, K>) =>
  q.state.data === undefined || !isLost(q.state.error)

export function useSession() {
  const qc = mainClientOf(useQueryClient())
  return useQuery(
    {
      queryKey: keys.session,
      queryFn: ({ signal }) => api.session(signal),
      staleTime: Infinity,
      gcTime: Infinity,
      refetchOnMount: unlessLost,
    },
    qc,
  )
}

// For `retryOnMount`: a failed read is made again by a part drawn when nothing else shows the query (the app is back from
// a verification step), not by one drawn beside the failure. What is drawn once a read has failed asks for it too, and
// more is drawn once it is known: a new read for each of those would hide it again, without end.
function useUnwatched(queryKey: QueryKey): boolean {
  return !useQueryClient().getQueryCache().find({ queryKey, exact: true })?.getObserversCount()
}

// Changes with create and rename, which update the cache themselves. While a
// space follows a remote its sync state moves on the server (it fetches every
// minute), so the list is read again about as often; with only local spaces
// nothing is ever asked twice.
export function useSpaces() {
  return useQuery({
    queryKey: keys.spaces,
    queryFn: ({ signal }) => api.spaces(signal),
    staleTime: Infinity,
    refetchOnMount: unlessLost,
    retryOnMount: useUnwatched(keys.spaces),
    // Someone else may have removed this person from a space, or deleted it: coming
    // back to the window asks once, however long it has been.
    refetchOnWindowFocus: 'always',
    refetchInterval: (q) => (q.state.data?.spaces.some((s) => syncOf(s) !== 'local') ? 60_000 : false),
  })
}

// A request inside a space was refused for access (disabled, no permission) or
// said the space is not there: what the app holds about the space is out of date,
// the list and the space an administrator views alike. A 404 may only be a page
// that is gone, so each of the two looks again at most every few seconds, counted
// from the last time that query asked (answered or failed). A 404 inside that
// window is not dropped, since the viewed space is not read again by itself: one
// recheck waits for the end of the window, whatever number of 404s come meanwhile.
// The window is a setting, not a constant, only so that tests can shorten it.
export const notFoundRecheck = { ms: 5_000 }
const pendingRechecks = new WeakMap<QueryClient, Map<string, ReturnType<typeof setTimeout>>>()
function recheck(qc: QueryClient, key: readonly unknown[], notFound: boolean) {
  const asked = () => {
    const s = qc.getQueryState(key)
    return Math.max(s?.dataUpdatedAt ?? 0, s?.errorUpdatedAt ?? 0)
  }
  const wait = notFoundRecheck.ms - (Date.now() - asked())
  if (!notFound || wait <= 0) {
    void qc.invalidateQueries({ queryKey: key })
    return
  }
  const timers = pendingRechecks.get(qc) ?? new Map<string, ReturnType<typeof setTimeout>>()
  pendingRechecks.set(qc, timers)
  const id = JSON.stringify(key)
  if (timers.has(id)) return
  const seen = asked()
  const arm = (ms: number) =>
    timers.set(
      id,
      setTimeout(() => {
        timers.delete(id)
        // Asked again meanwhile (by anything): that answer is newer than the 404.
        if (asked() !== seen) return
        // A timer may go off a little before the clock (Date.now) says the window is
        // over, since the event loop counts from when it last looked at the time, which
        // after a long task is well before now. Dropping the recheck then would leave
        // the old state up with nothing to ask again, so wait for what is left.
        const left = notFoundRecheck.ms - (Date.now() - seen)
        if (left > 0) arm(left)
        else void qc.invalidateQueries({ queryKey: key })
      }, ms),
    )
  arm(wait)
}
export function refreshSpaceAccess(qc: QueryClient, space: string | null, notFound: boolean) {
  // The viewed space is only ever asked for by an administrator, and is one request.
  if (space) recheck(qc, keys.viewedSpace(space), notFound)
  // Only where it was asked: most spaces are in the list and never were. Not while it is being asked: the refusal may be
  // that request's own answer, and asking again would cancel it and start over without end.
  if (space && qc.getQueryState(keys.openedSpace(space))?.fetchStatus === 'idle')
    recheck(qc, keys.openedSpace(space), notFound)
  recheck(qc, keys.spaces, notFound)
}

const LAST_SPACE_KEY = 'pb.space'
// The space this tab chose last. The storage is shared with other tabs, whose choice must not move what is open here: a tab
// that has chosen none takes the stored one the first time it asks, and keeps it ('' when there was none: the first space).
let tabChoice: string | null = null
export const tabSpace = () => {
  if (tabChoice === null) {
    tabChoice = lastSpace() ?? ''
    tabChoiceOrg = stored(LAST_SPACE_ORG_KEY)
  }
  return tabChoice
}
// The organization that choice was made in, null when it is not known: a space that is only open to its organization is
// in no list that would tell.
const LAST_SPACE_ORG_KEY = 'pb.space.org'
let tabChoiceOrg: string | null = null
const orgNow = () => currentTenantId() ?? ''
export function rememberSpace(id: string) {
  if (viewAsId() !== null) return // a view's space is the person's, not this browser's last one
  tabChoice = id
  tabChoiceOrg = orgNow()
  try {
    localStorage.setItem(LAST_SPACE_KEY, id)
    localStorage.setItem(LAST_SPACE_ORG_KEY, tabChoiceOrg)
  } catch {
    // Blocked storage: the next visit starts from the first space.
  }
}
// A space the person left is not the one used last any more (an administrator could
// still open it, which is not what leaving means).
export function forgetSpace(id: string) {
  if (tabChoice === id) tabChoice = null
  try {
    if (localStorage.getItem(LAST_SPACE_KEY) !== id) return
    localStorage.removeItem(LAST_SPACE_KEY)
    localStorage.removeItem(LAST_SPACE_ORG_KEY)
  } catch {
    // Blocked storage: nothing was kept.
  }
}
export const lastSpace = () => stored(LAST_SPACE_KEY)
function stored(key: string): string | null {
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}

// The space in the address, if the address is inside one.
export function useRouteSpace(): string | null {
  const m = useMatch({ path: '/s/:space', end: false })
  return m?.params.space ?? null
}

// What has no space in its address and must not change under the person (the open settings) holds the one it was opened
// on, in place of the one used last.
export const HeldSpace = createContext<string | null>(null)

// A space that is named and is not in the list this tab has may have been shared with the person since the list was
// read: the list is read once more for that id, so that it is in it, and until that read ends nothing says the space is
// missing. (Its address may answer first, useOpenedSpace; single-user mode and the engine have no such address.) A query, so
// that all who ask share the read and it is made once for each id; an id the list has had is marked as read, for one
// that leaves a list was just looked for.
function useSoughtSpace(id: string | null, list: ReturnType<typeof useSpaces>) {
  const qc = useQueryClient()
  const listed = !!list.data?.spaces.some((s) => s.id === id)
  const seeks = !!id && !!list.data && !listed
  const key = keys.soughtSpace(id ?? '')
  const q = useQuery({
    queryKey: key,
    enabled: seeks,
    staleTime: Infinity,
    gcTime: Infinity,
    retryOnMount: useUnwatched(key),
    queryFn: async () => {
      await qc.refetchQueries({ queryKey: keys.spaces })
      // Another change asked for the list again meanwhile, which ends the read above early: that one is waited for.
      if (qc.getQueryState(keys.spaces)?.fetchStatus === 'fetching')
        await qc.refetchQueries({ queryKey: keys.spaces }, { cancelRefetch: false })
      const read = qc.getQueryState(keys.spaces)
      if (read?.status === 'error') throw read.error
      return true
    },
  })
  // A list read since a failed one has answered too: the read is not made again, which would take an open page away.
  const answered = q.isError && !!list.data && list.dataUpdatedAt > q.errorUpdatedAt
  useEffect(() => {
    const mark = keys.soughtSpace(id ?? '')
    if (id && (answered || (listed && qc.getQueryData(mark) === undefined))) qc.setQueryData(mark, true)
  }, [id, listed, answered, qc])
  return {
    seeking: seeks && q.data === undefined && !q.isError,
    // A list read since the failure has answered. A read of it that failed after one that did not takes nothing away.
    unread: seeks && q.data === undefined && q.isError && q.errorUpdatedAt >= list.dataUpdatedAt ? q : null,
  }
}

// Where a space that the current organization's list does not have is being looked for among the person's other
// organizations (components/spaces/SettingsSpacePlace): until that ends it is not known to be missing.
export const SpaceElsewhere = createContext<{
  space: string
  pending: boolean
  failed: Error | null
  retry: () => void
} | null>(null)

// The space of open settings that is being gone to in another organization: outside the settings, where SpaceElsewhere
// does not reach, it counts as still looked for, so that no page of it is drawn behind them.
let spaceAway: string | null = null
const awayListeners = new Set<() => void>()
function setSpaceAway(space: string | null) {
  spaceAway = space
  awayListeners.forEach((fn) => fn())
}
export function holdSpaceAway(space: string): () => void {
  setSpaceAway(space)
  return () => setSpaceAway(null)
}
const onSpaceAway = (fn: () => void) => {
  awayListeners.add(fn)
  return () => void awayListeners.delete(fn)
}

// The space whose pages are shown: the one in the address, else the one `of` or a HeldSpace names, else (on the
// account pages, which have none) the one this tab used last if it still exists, else the first. A space that is named
// is the one, though the person cannot open it: nothing of another stands in for it. `failed` says that asking for it
// (or for the list) failed, which is not knowing that it is missing.
export function useActiveSpace(of: string | null = null): {
  id: string | null
  spaces: SpaceInfo[]
  resolving: boolean
  failed: { message: string; error: unknown; retry: () => void } | null
} {
  const route = useRouteSpace()
  const list = useSpaces()
  const mine = list.data?.spaces ?? []
  const around = useContext(HeldSpace)
  const named = route ?? of ?? around
  // The tab's choice is only asked when nothing names a space.
  const wanted = named ?? tabSpace()
  // A space that is named (or, without a name, the one used last) and is not
  // the person's own may still be one an administrator can open.
  const listed = mine.some((s) => s.id === wanted)
  const { seeking, unread } = useSoughtSpace(named, list)
  const outside = !!list.data && !!wanted && !listed
  // A space open to the person's organization is opened by its address without being in the list. Whether an
  // administrator may manage it is asked only once it is known not to be one.
  const byOrganization = useOpenedSpace(wanted, outside)
  const answer = byOrganization.isEnabled ? byOrganization.data : null
  // The address answers for a space of any of the person's organizations: one that nothing names (the one used last) is
  // opened by it only where it was used, or the tab would be taken to where it is.
  const opened = answer && !named && tabChoiceOrg !== orgNow() ? null : answer
  const viewed = useViewedSpace(wanted, outside && answer === null)
  const place = useContext(SpaceElsewhere)
  const elsewhere = !listed && place?.space === wanted ? place : null
  const away = useSyncExternalStore(onSpaceAway, () => spaceAway)
  const gone = !listed && !elsewhere && !!wanted && away === wanted
  // A view the server says is open adds the permission to read, and nothing else.
  const open = !!openView(viewed.data?.view)
  // It is not used for a space that is in the list after all, nor while the list is being read for it or could not be:
  // that may yet show the space to be the person's own, and the administrator's way in is not a member's.
  const way = listed || seeking || unread ? undefined : viewed.data
  const seen =
    way && open && !way.permissions.includes('read')
      ? { ...way, permissions: [...way.permissions, 'read' as const] }
      : way
  // Its address answers for a space of another organization too. While the settings are still looking for where it is,
  // or could not go there, it is not opened here (components/spaces/SettingsSpacePlace).
  const notHere = !!elsewhere && (elsewhere.pending || !!elsewhere.failed)
  const other = listed || notHere ? null : (opened ?? seen)
  const spaces = other ? [...mine, other] : mine
  const id = named ?? (wanted && spaces.some((s) => s.id === wanted) ? wanted : (spaces[0]?.id ?? null))
  // What is already there is not lost by a later read of it that fails. (A query that is not asked any more keeps its
  // old error: hence `listed` and `opened`.)
  const asked =
    list.data === undefined
      ? list
      : listed || opened
        ? null
        : answer === undefined
          ? byOrganization
          : viewed.data === undefined
            ? viewed
            : null
  // That the space could not be gone to says more than what asking for it here said.
  const broken = elsewhere?.failed
    ? { error: elsewhere.failed, refetch: elsewhere.retry }
    : asked?.error || listed || opened
      ? asked
      : unread
  const failed = broken?.error
    ? { message: broken.error.message, error: broken.error, retry: () => void broken.refetch() }
    : null
  return {
    id,
    spaces,
    resolving:
      list.isPending ||
      (seeking && !opened) ||
      byOrganization.isLoading ||
      viewed.isLoading ||
      !!elsewhere?.pending ||
      gone,
    failed,
  }
}

// A space the person can open and does not have in their list: one that is open to their organization. Kept in its own
// query, never put into the list. null: it is not such a space (or not any longer).
function useOpenedSpace(space: string | null, wanted: boolean) {
  const session = useSession().data
  const accounts = session?.mode === 'accounts'
  // Held by an emergency proof, the organization's administration is open and nothing of its spaces is.
  const tenant = tenantOfClient(useQueryClient()) ?? currentTenantId()
  const emergency = session?.user?.tenants?.find((x) => x.id === tenant)?.verify?.code === 'emergency_scope'
  return useQuery({
    queryKey: keys.openedSpace(space ?? ''),
    enabled: wanted && accounts && !emergency && !!space,
    staleTime: Infinity,
    refetchOnWindowFocus: 'always',
    retryOnMount: useUnwatched(keys.openedSpace(space ?? '')),
    queryFn: async ({ signal }): Promise<SpaceInfo | null> => {
      try {
        return (await api.openedSpace(space ?? '', signal)).space
      } catch (e) {
        if (e instanceof ApiError && (e.status === 404 || e.status === 403)) return null
        throw e
      }
    },
  })
}

// The icon of a space that "Shared with me" names: that list does not carry it, so it is the one of the spaces' list,
// or else of the space itself. Undefined while it is read. Kept apart from `openedSpace`, which carries what the person may
// do there and is read when the space is opened.
export function useSharedSpaceIcon(space: string): SpaceIcon | null | undefined {
  const list = useSpaces()
  const listed = list.data?.spaces.find((s) => s.id === space)
  const own = useQuery({
    queryKey: keys.sharedSpaceIcon(space),
    enabled: !!list.data && !listed,
    staleTime: 5 * 60_000,
    retry: false,
    queryFn: async ({ signal }) => (await api.openedSpace(space, signal, true)).space.icon ?? null,
  })
  if (list.isLoading || (!listed && own.isLoading)) return undefined
  return (listed ? listed.icon : own.data) ?? null
}

// An administrator may do everything in every space, but a space they are not a
// member of is not in their list. The administration knows it: one request, made
// when someone opens such a space by its address. It carries no role, and every
// permission. It is read again when a request in the space is refused or says it is
// gone (see refreshSpaceAccess) and after what an administrator does to a space;
// never from the administration's lists, whose pages are only as fresh as their
// search was.
function useViewedSpace(space: string | null, wanted: boolean) {
  const session = useSession().data
  const admin = session?.mode === 'accounts' && holds(session.user, 'tenant.data.view')
  return useQuery({
    queryKey: keys.viewedSpace(space ?? ''),
    enabled: wanted && admin,
    staleTime: Infinity,
    retryOnMount: useUnwatched(keys.viewedSpace(space ?? '')),
    queryFn: async ({ signal }): Promise<SpaceInfo | null> => {
      try {
        const s = await api.adminSpace(space ?? '', signal)
        // An administrator who is not a member manages the space and reads it only in a view (docs/api.md, "Viewing a space").
        return {
          id: s.id,
          name: s.name,
          role: '',
          permissions: ['members', 'manage'],
          personal: s.personal,
          sync: s.sync,
          inbox: s.inbox,
          disabled: s.disabled,
          view: s.view,
        }
      } catch (e) {
        // One they may not know of is as missing as one that is not there.
        if (e instanceof ApiError && (e.code === 'not_found' || e.code === 'forbidden')) return null
        throw e
      }
    },
  })
}

// What the caller may do in the space being shown. Nothing while the list of
// spaces is still on its way, and nothing in a disabled space.
export function useSpacePermissions(): SpacePermissions {
  const { id, spaces } = useActiveSpace()
  const space = spaces.find((s) => s.id === id)
  return useMemo(() => permissionsOf(space), [space])
}
export const useCan = (permission: Permission): boolean => useSpacePermissions()[permission]

// Whether the caller may download an export of the space being shown: they can read it and the policy
// (exports.members) lets them. Printing and sending a copy of a page follow it too (lib/sendOut noCopies).
export function useCanExport(): boolean {
  const { id, spaces } = useActiveSpace()
  const space = spaces.find((s) => s.id === id)
  // No route hands a file of the space's pages to who has only its link.
  return can(space, 'read') && space?.canExport !== false && !byLinkOnly(space)
}

// Whether the space being shown is the person's by its link alone (lib/permissions).
export function useByLinkOnly(): boolean {
  const { id, spaces } = useActiveSpace()
  return byLinkOnly(spaces.find((s) => s.id === id))
}

export function useSeesHistory(): boolean {
  const { id, spaces } = useActiveSpace()
  return seesHistory(spaces.find((s) => s.id === id))
}
export { can }

// The same as a string, for the hooks below: '' while the list of spaces is
// still on its way (their queries wait for it).
export function useSpaceId(): string {
  return useActiveSpace().id ?? ''
}

// Where the space being shown is kept, as the list of spaces says it; a server that says nothing keeps all in the space.
export function useSpaceStorage(): SpaceStorage | undefined {
  const { id, spaces } = useActiveSpace()
  return spaces.find((s) => s.id === id)?.storage
}

// Addresses of the space being shown.
export function useUrls() {
  const space = useSpaceId()
  return useMemo(() => spaceUrls(space), [space])
}

// A link comes with its picture.
async function readProviders(tenant: string | undefined, signal?: AbortSignal) {
  const answer = await api.providers(signal, tenant)
  await readyIcons(answer.links)
  return answer
}

// What the sign-in pages draw: the enabled providers and what is available (read again each time a page opens).
// With a tenant (the slug of `?tenant=`) the page is that organization's: its providers and its mode.
export function useAuthProviders(enabled = true, tenant?: string) {
  return useQuery({
    queryKey: tenant ? [...keys.providers, tenant] : keys.providers,
    queryFn: ({ signal }) => readProviders(tenant, signal),
    staleTime: 0,
    gcTime: 0,
    enabled,
  })
}

// `legal.contact` of the page's organization and the site's links, for the pages before the app: read from the same answer
// as the sign-in page's, and not again while it is fresh. Until it is in, what is known without it (lib/beforeAnswer);
// '' and none while unknown or unset.
const NO_LINKS: Help['links'] = []
export function useAuthHelp(tenant?: string, enabled = true): Help {
  const data = useQuery({
    queryKey: tenant ? [...keys.providers, tenant] : keys.providers,
    queryFn: ({ signal }) => readProviders(tenant, signal),
    staleTime: 60_000,
    gcTime: 0,
    retry: false,
    enabled,
  }).data
  useEffect(() => {
    if (data) keepHelp(tenant, data)
  }, [data, tenant])
  // Until the session is known, neither is whose host this is.
  const session = useSession().data
  if (data) return { contact: data.contact ?? '', links: linksHere(data.links ?? NO_LINKS) }
  const before = helpBeforeAnswer(tenant, session?.host?.slug, session === undefined && tenant === undefined)
  return before ? { ...before, links: linksHere(before.links) } : { contact: '', links: NO_LINKS }
}

export function useAuthContact(tenant?: string, enabled = true): string {
  return useAuthHelp(tenant, enabled).contact
}

// What changes when someone signs in or out: nothing cached may carry over to
// another person.
// startOver empties the cache for a new person, all but the session itself: the page is watching that entry, and
// a new one would have nobody watching it until something else happened to draw the page again (on a busy machine,
// nothing did: the page stayed as it was before the sign-in). Reads still on the way for the person before are
// stopped first, so none lands after.
function startOver(qc: QueryClient) {
  const others = { predicate: (q: { queryKey: readonly unknown[] }) => q.queryKey[0] !== keys.session[0] }
  void qc.cancelQueries(others)
  qc.removeQueries(others)
  qc.getMutationCache().clear()
  // What was typed and not sent was the other person's too.
  forgetKept()
}

// Nobody acts in an organization now: every organization's cache is dropped with the person's, and the tab has no
// current organization until the next person's session names one.
function startOverEverywhere(qc: QueryClient) {
  const main = mainClientOf(qc)
  startOver(qc)
  if (main !== qc) startOver(main)
  // A read of the session still on its way was asked for the person before. It is called off before the new session is
  // set, which its answer would else replace.
  void main.cancelQueries({ queryKey: keys.session })
  forgetTenantClients()
  adoptCurrentTenantId(null)
  setTermsNeeded(null)
  return main
}

// Another person signed in in another tab (api/client): the cache starts over, with their session.
export function applyOtherPerson(qc: QueryClient, session: SessionInfo) {
  // As after a sign-in here (applySignIn): what the one before left for the next sign-in or sign-out is over.
  clearPendingMethod()
  signOutTo(null)
  startOverEverywhere(qc).setQueryData<SessionInfo>(keys.session, session)
}

// The person as an answer to one of their own writes says they are now. It may come after another person signed in: it
// is then not the session's.
export function applyUser(qc: QueryClient, user: User) {
  mainClientOf(qc).setQueryData<SessionInfo>(keys.session, (prev) =>
    prev?.user?.id === user.id ? { ...prev, user: { ...prev.user, ...user } } : prev,
  )
}

// A new picture of the person (or the default again): every place that shows them takes it at once, the session's
// user, their account, and the lists of people, which are read again.
export function applyAvatar(qc: QueryClient, id: string, avatar: Avatar) {
  for (const c of new Set([qc, mainClientOf(qc)])) {
    c.setQueryData<AccountInfo>(keys.account, (prev) =>
      prev?.user.id === id ? { ...prev, user: { ...prev.user, avatar } } : prev,
    )
    c.setQueryData<SessionInfo>(keys.session, (prev) =>
      prev?.user?.id === id ? { ...prev, user: { ...prev.user, avatar } } : prev,
    )
    void c.invalidateQueries({ queryKey: keys.users })
  }
}

// A new logo of an organization (or none): the session's list of the person's organizations, the switcher's, takes it
// at once, and the organization's own pages are read again.
export function applyLogo(qc: QueryClient, tenant: string, logo: { url: string } | null) {
  const put = (t: UserTenant) => (t.id === tenant ? { ...t, logo } : t)
  for (const c of new Set([qc, mainClientOf(qc)])) {
    c.setQueryData<SessionInfo>(keys.session, (prev) =>
      prev?.user?.tenants ? { ...prev, user: { ...prev.user, tenants: prev.user.tenants.map(put) } } : prev,
    )
    void c.invalidateQueries({ queryKey: keys.tenants })
  }
}

export function applySession(qc: QueryClient, user: User | null) {
  const main = mainClientOf(qc)
  const prev = main.getQueryData<SessionInfo>(keys.session)
  startOverEverywhere(qc)
  main.setQueryData<SessionInfo>(keys.session, { ...(prev ?? { mode: 'accounts' as const }), user, setup: false })
}

// What a sign-in answers, and a session while it is held, do not say all that GET /api/session does (the user's
// `storageDue`): it is read again behind the page, which keeps what it has meanwhile. A session still held, restricted
// or of an unfinished sign-in in an app would be told no more.
function readSessionAgain(main: QueryClient) {
  const s = main.getQueryData<SessionInfo>(keys.session)
  if (s?.hold || s?.restricted || s?.client === 'signin') return
  void main.invalidateQueries({ queryKey: keys.session })
}

// The hold is over: the session is the person's whole one.
export function applyHoldLifted(qc: QueryClient) {
  const main = mainClientOf(qc)
  main.setQueryData<SessionInfo>(keys.session, (prev) => prev && { ...prev, hold: null })
  readSessionAgain(main)
}

// After a sign-in: the cache starts over for the new person, and the session is the server's answer to the sign-in
// (the user with their permissions, and whether it is held until a passkey is registered): the page goes on without
// waiting for more, and the session is read once more behind it (readSessionAgain). Every
// sign-in that comes here happened on this page, not on a provider's: a provider's page that was left half way is not
// how it happened.
export function applySignIn(qc: QueryClient, answer: SignInAnswer) {
  clearPendingMethod()
  signOutTo(null)
  const main = mainClientOf(qc)
  const prev = main.getQueryData<SessionInfo>(keys.session)
  startOverEverywhere(qc)
  // Why an earlier session ended is not this one's: a later sign-out must not show it again.
  const { endedReason: _ended, ...kept } = prev ?? { mode: 'accounts' as const }
  void _ended
  main.setQueryData<SessionInfo>(keys.session, {
    ...kept,
    user: answer.user,
    hold: answer.hold,
    restricted: answer.restricted === true,
    setup: false,
    // In an app it is the session of a sign-in, which is finished next (components/auth/FinishSignIn).
    client: finishesSignIn() ? 'signin' : undefined,
  })
  readSessionAgain(main)
}

// After a sign-in in an app's sheet: what was noted of the provider on the way there stays, as when a browser comes back
// from one.
export function applyAppSignIn(qc: QueryClient, session: SessionInfo) {
  signOutTo(null)
  startOverEverywhere(qc).setQueryData<SessionInfo>(keys.session, session)
}

// --- space data ----------------------------------------------------------------

// A write here has a key with its space. What is mounted above the pages (the sidebar, its dialogs) stays through a
// change of space, and without the key the next render gives a request still on its way the other space's callbacks:
// its answer would go to that space's cache. With it, the request ends as it was sent (api/spaceWrites.test.ts).

// The requests of a space for what may go on sending after its page has gone: they stay with the organization of the
// page's client.
export function useSpaceApiOf(space: string) {
  const qc = useQueryClient()
  return useMemo(() => spaceApi(space, tenantOfClient(qc)), [space, qc])
}

export function useSpaceApi() {
  return useSpaceApiOf(useSpaceId())
}

// A space that is switched off (or one the list does not show yet) is not asked
// for its folders and tags: every request on it would be refused.
export function useTree() {
  const space = useSpaceId()
  const { read } = useSpacePermissions()
  return useQuery({
    queryKey: keys.tree(space),
    queryFn: ({ signal }) => spaceApi(space).tree(signal),
    staleTime: 15_000,
    enabled: space !== '' && read,
  })
}

export function useTags() {
  const space = useSpaceId()
  const { read } = useSpacePermissions()
  return useQuery({
    queryKey: keys.tags(space),
    queryFn: ({ signal }) => spaceApi(space).tags(signal),
    staleTime: 15_000,
    enabled: space !== '' && read,
  })
}

// Tag name -> color, for every tag that has one. Built from the tags listing
// the sidebar already asks for, so using it costs no request of its own; an
// empty map until that has arrived. Memoized on the data, so it is safe in a
// dependency list.
export function useTagColors(): ReadonlyMap<string, TagColor> {
  const { data } = useTags()
  return useMemo(() => {
    const m = new Map<string, TagColor>()
    for (const t of data?.tags ?? []) {
      const c = parseTagColor(t.color)
      if (c) m.set(t.tag, c.kind === 'preset' ? c.name : c.hex)
    }
    return m
  }, [data])
}

// Sets a tag's color, or removes it with null. The cached listing is changed
// on the spot, so every chip repaints without another request.
export function useSetTagColor() {
  const qc = useQueryClient()
  const space = useSpaceId()
  return useMutation({
    mutationKey: ['space', space],
    mutationFn: ({ tag, color }: { tag: string; color: TagColor | null }) => spaceApi(space).setTagColor(tag, color),
    onSuccess: (res, { tag }) =>
      qc.setQueryData<TagsResponse>(keys.tags(space), (prev) => {
        if (!prev) return prev
        const found = prev.tags.some((t) => t.tag === tag)
        // A tag in no page is not in the listing; nothing to repaint.
        if (!found) return prev
        return {
          tags: prev.tags.map((t) =>
            t.tag === tag ? { tag: t.tag, pages: t.pages, ...(res.color ? { color: res.color } : {}) } : t,
          ),
        }
      }),
  })
}

// What a rename, a merge or a delete of a tag changes in what is shown: the tags, every listing (the pages carry their
// tags), the saved views of tags, favorites of those views, and the pages that are open.
function invalidateTagChange(qc: QueryClient, space: string) {
  return Promise.all([
    invalidateListings(qc, space),
    invalidateFavorites(qc, space),
    qc.invalidateQueries({ queryKey: ['space', space, 'views'] }),
    qc.invalidateQueries({ queryKey: ['space', space, 'page'] }),
  ])
}

// Renames a tag, or merges it into one that exists. `pages` is the count the person confirmed (see the API).
export function useRenameTag() {
  const qc = useQueryClient()
  const space = useSpaceId()
  return useMutation({
    mutationKey: ['space', space],
    mutationFn: (input: { from: string; to: string; pages: number; merge?: boolean }) =>
      spaceApi(space).renameTag(input),
    onSuccess: () => invalidateTagChange(qc, space),
  })
}

export function useDeleteTag() {
  const qc = useQueryClient()
  const space = useSpaceId()
  return useMutation({
    mutationKey: ['space', space],
    mutationFn: ({ tag, pages }: { tag: string; pages: number }) => spaceApi(space).deleteTag(tag, pages),
    onSuccess: () => invalidateTagChange(qc, space),
  })
}

// --- folder pins ---------------------------------------------------------------------------------------------------

// What a change of a folder's pins changes in what is shown: the listings (the pinned section and the mark on rows).
// The page that is open is told directly, not read again: pinning writes no page, so an editor must not be disturbed.
const invalidatePins = (qc: QueryClient, space: string) =>
  Promise.all([
    qc.invalidateQueries({ queryKey: keys.pages(space) }),
    qc.invalidateQueries({ queryKey: keys.sidebar(space) }),
  ])

function markPinned(qc: QueryClient, space: string, id: string, pinned: boolean) {
  qc.setQueryData<Page>(keys.page(space, id), (old) => {
    if (!old) return old
    const next = { ...old }
    if (pinned) next.pinned = true
    else delete next.pinned
    return next
  })
}

// Pins a page of a folder: at the end, or ahead of the pinned page `before`.
export function usePinPage() {
  const qc = useQueryClient()
  const space = useSpaceId()
  return useMutation({
    mutationKey: ['space', space],
    mutationFn: (v: { folder: string; id: string; before?: string }) =>
      spaceApi(space).pinPage(v.folder, v.id, v.before),
    onSuccess: (_r, v) => {
      markPinned(qc, space, v.id, true)
      return invalidatePins(qc, space)
    },
  })
}

export function useUnpinPage() {
  const qc = useQueryClient()
  const space = useSpaceId()
  return useMutation({
    mutationKey: ['space', space],
    mutationFn: (v: { folder: string; id: string }) => spaceApi(space).unpinPage(v.folder, v.id),
    onSuccess: (_r, v) => {
      markPinned(qc, space, v.id, false)
      return invalidatePins(qc, space)
    },
  })
}

// Puts a folder's pinned pages in a new order, based on the rev of the pins the person saw (409 `conflict` otherwise,
// with the pins as they are: `ApiError.body.current`).
export function useOrderPins() {
  const qc = useQueryClient()
  const space = useSpaceId()
  return useMutation({
    mutationKey: ['space', space],
    mutationFn: (v: { folder: string; baseRev: string; pins: string[] }) =>
      spaceApi(space).orderPins(v.folder, v.baseRev, v.pins),
    onSettled: () => invalidatePins(qc, space),
  })
}

// Listings are fetched one cursor page at a time; nothing renders more rows
// than the person has asked for with "load more".
// `keep`: a new sort or filter keeps the rows on screen until the new ones arrive (a table that does not blink).
export function usePageList(params: Omit<ListParams, 'cursor' | 'limit'>, enabled = true, keep = false) {
  const space = useSpaceId()
  const qc = useQueryClient()
  const query = useInfiniteQuery({
    enabled,
    queryKey: keys.list(space, params),
    initialPageParam: '',
    queryFn: ({ pageParam, signal }) =>
      spaceApi(space).listPages({ ...params, limit: PAGE_SIZE, cursor: pageParam || undefined }, signal),
    getNextPageParam: (last) => last.next || undefined,
    staleTime: 10_000,
    ...(keep ? { placeholderData: keepPreviousData } : {}),
  })
  // With pins=first the pinned section comes with the first page only, and a later page is 409 `conflict` when the
  // pins changed since (it would lose a page pinned meanwhile, or show one unpinned meanwhile twice). The listing is
  // then read again from its first page, keeping that page on screen meanwhile. Once for each refusal, and not at
  // all when the first page on hand is already of the rev the server names: that refusal is shown as the error it
  // is, so nothing goes round in a loop. (What is compared is the first page on hand, not the rev last read again
  // for: a reading that was cut short, or pins put back as they were, leave an older first page behind.)
  const restartedFor = useRef<string | null>(null)
  const firstRev = query.data?.pages[0]?.pinsRev ?? ''
  const nextError = query.isFetchNextPageError ? query.error : null
  const movedTo =
    params.pins === 'first' && nextError instanceof ApiError && nextError.code === 'conflict'
      ? String((nextError.body as { current?: { pinsRev?: unknown } } | undefined)?.current?.pinsRev ?? '')
      : null
  useEffect(() => {
    if (movedTo === null) {
      restartedFor.current = null
      return
    }
    if (restartedFor.current === movedTo || firstRev === movedTo) return
    restartedFor.current = movedTo
    const key = keys.list(space, params)
    qc.setQueryData<InfiniteData<PageList, string>>(key, (d) =>
      d ? { pages: d.pages.slice(0, 1), pageParams: d.pageParams.slice(0, 1) } : d,
    )
    void qc.refetchQueries({ queryKey: key, exact: true })
    // The guard above, not the dependencies, keeps this to once: `params` is a new object on every render.
  }, [movedTo, firstRev, qc, space, params])
  return query
}

// The first pages of one folder, for the sidebar's open folder: the folder page's own default order (its pinned pages,
// then the newest), one request, never more than `limit` rows (plus the folder's pins, at most 20). It is only read
// while `enabled` (the folder is open), and sits under `pages`, so every write that reads the listings again reads it too (only while the folder is open: a closed one is read when it opens).
export function useFolderPreview(folder: string, limit: number, enabled: boolean) {
  const space = useSpaceId()
  return useQuery({
    enabled: enabled && space !== '',
    queryKey: [...keys.sidebar(space), folder, limit] as const,
    queryFn: ({ signal }) => spaceApi(space).listPages({ folder, pins: 'first', limit }, signal),
    select: (r) => [...(r.pinned ?? []), ...r.items],
    staleTime: 10_000,
  })
}

// The listing of the table view: rows with their properties and revs, a hundred
// at a time, with the sort and the filter the person chose. It is its own query so
// that the other listings stay as small as they were.
export function useTablePages(params: Omit<ListParams, 'cursor' | 'limit' | 'props'>, enabled = true) {
  const space = useSpaceId()
  const full = { ...params, props: true }
  return useInfiniteQuery({
    enabled: enabled && space !== '',
    queryKey: keys.table(space, full),
    initialPageParam: '',
    queryFn: ({ pageParam, signal }) =>
      spaceApi(space).listPages({ ...full, limit: TABLE_PAGE_SIZE, cursor: pageParam || undefined }, signal),
    getNextPageParam: (last) => last.next || undefined,
    staleTime: 10_000,
    // A new sort or filter keeps the rows on screen until the new ones arrive.
    placeholderData: keepPreviousData,
  })
}

// The editor starts from what the server has right now (the file and the
// draft, if there is one): no cache is kept once nobody is looking at the
// page, and a request still on its way is waited for so what is read here is
// what it produced.
//
// Each read is numbered when it starts, so an editor can tell a read made since
// it opened from a copy left in the cache by another one (see pageReadAfter).
let pageReads = 0
const readNumbers = new WeakMap<Page, number>()
// The number the next read will be above: taken when an editor opens a page.
export const pageReadMark = (): number => pageReads
// Whether `page` came from a read that started after `mark` (and so after the page's saves then pending settled).
export const pageReadAfter = (page: Page, mark: number): boolean => (readNumbers.get(page) ?? 0) > mark

// A page as it was last read, kept for a while after it is left, so that opening it again shows its text at once. For the
// eye alone: an editor starts from a read of its own (pageReadAfter). In the query client, so it goes with the person's.
const SEEN_MS = 5 * 60_000
const seenKey = (space: string, id: string) => [...keys.space(space), 'seen', id] as const
export const seenPage = (qc: QueryClient, space: string, id: string): Page | null =>
  qc.getQueryData<Page>(seenKey(space, id)) ?? null
/** The same, with the time the server gave it. */
export const seenPageAt = (qc: QueryClient, space: string, id: string) => ({
  page: seenPage(qc, space, id),
  at: qc.getQueryState(seenKey(space, id))?.dataUpdatedAt ?? 0,
})
/** Null: what was kept is out of date. */
export function keepSeen(qc: QueryClient, space: string, id: string, page: Page | null) {
  const queryKey = seenKey(space, id)
  qc.removeQueries({ queryKey, exact: true })
  if (page) qc.getQueryCache().build<Page, Error>(qc, { queryKey, gcTime: SEEN_MS }).setData(page)
}

export interface SeenPage {
  page: Page | null
  // When the server gave it.
  at: number
  // An app may have it from an earlier start, which is being looked for (lib/lastAnswers).
  looking: boolean
}
/** A page as it was last read, in this start or, in an app, in one before. */
export function useSeenPage(space: string, id: string, wanted: boolean): SeenPage {
  const qc = useQueryClient()
  const key = `${space}/${id}`
  const [found, setFound] = useState<{ key: string; page: Page | null; at: number } | null>(null)
  const here = wanted ? seenPage(qc, space, id) : null
  const looks = wanted && !here && found?.key !== key && keepsAnswers()
  useEffect(() => {
    if (!looks) return
    let live = true
    void pageOnDevice(tenantOfClient(qc) ?? '', space, id).then(async (kept) => {
      const now = kept && (await asWritten(currentPersonId() ?? 'local', space, kept))
      if (live) setFound({ key, page: now?.page ?? null, at: now?.at ?? 0 })
    })
    return () => void (live = false)
  }, [looks, qc, space, id, key])
  if (here) return { page: here, at: seenPageAt(qc, space, id).at, looking: false }
  const kept = wanted && found?.key === key ? found : null
  return { page: kept?.page ?? null, at: kept?.at ?? 0, looking: looks }
}

export function usePage(space: string, id: string) {
  const qc = useQueryClient()
  return useQuery({
    queryKey: keys.page(space, id),
    queryFn: async ({ signal }) => {
      const n = ++pageReads
      await waitForSaves(space, id)
      // A text left here that is on its way to the server, from this window or another.
      await settled(pageOf(draftRef(currentPersonId() ?? 'local', space, id)))
      const page = await spaceApi(space).getPage(id, signal)
      readNumbers.set(page, n)
      keepSeen(qc, space, id, page)
      return page
    },
    // Every read is its own object, even when nothing changed: its number tells when it was made.
    structuralSharing: false,
    gcTime: 0,
    staleTime: Infinity,
    refetchOnWindowFocus: false,
  })
}

// Where the links of a page lead, for marking the broken ones and for hover text.
export function usePageLinks(id: string, enabled = true) {
  const space = useSpaceId()
  return useQuery({
    enabled: enabled && space !== '' && id !== '',
    queryKey: keys.links(space, id),
    queryFn: ({ signal }) => spaceApi(space).links(id, signal),
    staleTime: 30_000,
  })
}

// The headings of a page, for picking one in a link.
export function usePageHeadings(id: string, enabled = true) {
  const space = useSpaceId()
  return useQuery({
    enabled: enabled && space !== '' && id !== '',
    queryKey: keys.headings(space, id),
    queryFn: ({ signal }) => spaceApi(space).headings(id, signal),
    staleTime: 10_000,
  })
}

// The pages that link to this one, 20 at a time; nothing is asked until `enabled`.
export function useBacklinks(id: string, enabled = true) {
  const space = useSpaceId()
  return useInfiniteQuery({
    enabled: enabled && space !== '' && id !== '',
    queryKey: keys.backlinks(space, id),
    initialPageParam: '',
    queryFn: ({ pageParam, signal }) => spaceApi(space).backlinks(id, pageParam || undefined, signal),
    getNextPageParam: (last) => last.next || undefined,
    staleTime: 10_000,
  })
}

// Pages move between listings, folder counts and tag counts when a file is
// written. Storing a draft does not: lists show the file, but for the person's
// own drafts with their labels (see invalidateDraftLabels).
// The reminders of a phone name pages too. `renamed` false: no page has another name or is gone, or that was said already.
export function invalidateListings(qc: QueryClient, space: string, renamed = true) {
  if (renamed) remindersChanged()
  return Promise.all([
    qc.invalidateQueries({ queryKey: keys.pages(space) }),
    qc.invalidateQueries({ queryKey: keys.tree(space) }),
    qc.invalidateQueries({ queryKey: keys.tags(space) }),
    qc.invalidateQueries({ queryKey: keys.sidebar(space) }),
  ])
}

// A space is asked of the engine in the app from now on, or of the server again (lib/deviceCopies): what is on the screen
// of it is read there. Not the page somebody has open: its editor keeps its side, and looks for itself.
// A first read that is still on its way is given up: it would be waited for, and the request that finds out that there is no
// connection is the one that fails right after the space was moved for it.
export function copyMoved(space: string): void {
  for (const qc of appClients()) {
    const moved = {
      queryKey: ['space', space],
      predicate: ({ queryKey: [, , part, id] }: Query) => !(part === 'page' && isOpen(space, id as string)),
    }
    const first = (q: Query) => moved.predicate(q) && q.state.data === undefined && q.isActive()
    void qc.cancelQueries({ ...moved, predicate: first }).then(() => qc.invalidateQueries(moved))
  }
}
export const copyRenewed = (space: string) => appClients().forEach((qc) => void invalidateListings(qc, space))

// What a person's own listings name a page by while they have a draft of it: the server puts the draft's label (its
// title, else the first line of its body that has text, as plain text and cut) in place of the file's, for them alone.
// This is a key that changes exactly when that label does, by the server's own rule (see pageLabel).
export function draftLabelKey(meta: PageMeta, body: string): string {
  const raw = meta.title
  const title = typeof raw === 'string' || typeof raw === 'number' ? String(raw).trim() : ''
  return title ? `t:${title}` : `b:${pageLabel('', body)}`
}

// A stored or dropped draft changes only the label of its page in the person's listings, the pinned rows, the
// favorites, and the links and backlinks of pages (they sit under the pages key): they are read again (the ones on
// screen) when that label may have changed. Board counts are left alone.
export const invalidateDraftLabels = (qc: QueryClient, space: string) =>
  Promise.all([
    qc.invalidateQueries({ queryKey: keys.pages(space), predicate: (q) => q.queryKey[3] !== 'groups' }),
    invalidateFavorites(qc, space),
  ])

// A favorite names a page, a folder or a view: what moves or goes changes what they say (and whether they are gone).
export const invalidateFavorites = (qc: QueryClient, space: string) =>
  qc.invalidateQueries({ queryKey: keys.favorites(space) })

// The page this window made last: it is opened before any listing says what it is called (editor/PageHead).
let made: { space: string; page: Page } | null = null
export const noteMade = (space: string, page: Page) => void (made = { space, page })
export const lastMade = (space: string, id: string): Page | null =>
  made?.space === space && made.page.id === id ? made.page : null

export function useCreatePage() {
  const qc = useQueryClient()
  const space = useSpaceId()
  const user = useSession().data?.user?.id
  return useMutation({
    mutationKey: ['space', space],
    // `note`: the key of the quick note it is made of (lib/capture), which is one page however often it is sent.
    mutationFn: ({ note, ...input }: CreatePageInput & { note?: string }) => {
      const make = (id?: WriteId) => spaceApi(space).createPage(input, { id })
      return note === undefined ? make() : makeNote(note, input, make)
    },
    onSuccess: (page) => {
      noteMade(space, page)
      // The greeting's "just wrote" goes by what this browser saved, not by the space's recent pages.
      noteWrote(wroteKey(user, space), page.id)
      return invalidateListings(qc, space, false)
    },
  })
}

export function useMovePage() {
  const qc = useQueryClient()
  const space = useSpaceId()
  return useMutation({
    mutationKey: ['space', space],
    mutationFn: ({ id, folder }: { id: string; folder: string }) => spaceApi(space).movePage(id, folder),
    onSuccess: () => Promise.all([invalidateListings(qc, space), invalidateFavorites(qc, space)]),
  })
}

export function useDeletePage() {
  const qc = useQueryClient()
  const space = useSpaceId()
  return useMutation({
    mutationKey: ['space', space],
    mutationFn: (id: string) => spaceApi(space).deletePage(id),
    onSuccess: () => Promise.all([invalidateListings(qc, space), invalidateFavorites(qc, space)]),
  })
}

// Several pages at once (docs/api.md, `pages/batch`): move, delete, set a field, change tags.
export function useBatchPages() {
  const qc = useQueryClient()
  const space = useSpaceId()
  return useMutation({
    mutationKey: ['space', space],
    mutationFn: (input: BatchPagesInput) => spaceApi(space).batchPages(input),
    onSuccess: () => Promise.all([invalidateListings(qc, space), invalidateFavorites(qc, space)]),
  })
}

// A folder moves with its pages, which keep their ids; their paths change, so
// every listing and the tree are read again.
export function useMoveFolder() {
  const qc = useQueryClient()
  const space = useSpaceId()
  return useMutation({
    mutationKey: ['space', space],
    mutationFn: ({ from, to }: { from: string; to: string }) => spaceApi(space).moveFolder(from, to),
    // The views of a folder go with it.
    onSuccess: () =>
      Promise.all([
        invalidateListings(qc, space),
        invalidateFavorites(qc, space),
        qc.invalidateQueries({ queryKey: ['space', space, 'views'] }),
        qc.invalidateQueries({ queryKey: keys.dailySettings(space) }),
      ]),
  })
}

export function useDeleteFolder() {
  const qc = useQueryClient()
  const space = useSpaceId()
  return useMutation({
    mutationKey: ['space', space],
    mutationFn: ({ path, recursive }: { path: string; recursive?: boolean }) =>
      spaceApi(space).deleteFolder(path, recursive),
    onSuccess: () =>
      Promise.all([
        invalidateListings(qc, space),
        invalidateFavorites(qc, space),
        qc.invalidateQueries({ queryKey: ['space', space, 'views'] }),
      ]),
  })
}

export function useCreateFolder() {
  const qc = useQueryClient()
  const space = useSpaceId()
  return useMutation({
    mutationKey: ['space', space],
    mutationFn: (path: string) => spaceApi(space).createFolder(path),
    onSuccess: () => qc.invalidateQueries({ queryKey: keys.tree(space) }),
  })
}

// --- spaces, account, users ----------------------------------------------------

// --- connections ------------------------------------------------------------------

// The providers of this server and the caller's connection to each. Accounts mode only.
export function useConnections(enabled = true) {
  return useQuery({
    queryKey: keys.connections,
    queryFn: ({ signal }) => api.connections(signal),
    enabled,
    staleTime: 15_000,
  })
}

// One provider, from the same query; undefined while loading or when the server has none by that id.
export function useProvider(id: string, enabled = true) {
  return useQuery({
    queryKey: keys.connections,
    queryFn: ({ signal }) => api.connections(signal),
    enabled,
    staleTime: 15_000,
    select: (d): Provider | undefined => d.providers.find((p) => p.id === id),
  })
}

// The accounts a repository can be made in, a page at a time (one call to the platform each).
export function useConnectionOwners(provider: string, enabled = true) {
  return useInfiniteQuery({
    queryKey: keys.connectionOwners(provider),
    initialPageParam: '',
    queryFn: ({ pageParam, signal }) => api.connectionOwners(provider, pageParam || undefined, signal),
    getNextPageParam: (last) => last.next || undefined,
    enabled,
    staleTime: 30_000,
  })
}

// "Check again": asks the platform about the caller's accounts anew, ignoring what the server remembered for a minute.
export function useRecheckOwners(provider: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: () => api.connectionOwners(provider, undefined, undefined, true),
    onSuccess: () => qc.invalidateQueries({ queryKey: keys.connectionOwners(provider) }),
  })
}

// The repositories of an installation (or the caller's own), a page at a time.
export function useConnectionRepos(provider: string, which: { installation: number } | { mine: true } | null) {
  return useInfiniteQuery({
    queryKey: keys.connectionRepos(
      provider,
      which === null ? 'none' : 'installation' in which ? `i${which.installation}` : 'mine',
    ),
    initialPageParam: '',
    queryFn: ({ pageParam, signal }) => api.connectionRepos(provider, which!, pageParam || undefined, signal),
    getNextPageParam: (last) => last.next || undefined,
    enabled: which !== null,
    staleTime: 30_000,
  })
}

// Disconnecting ends every sync that used the connection: the spaces and the remotes read again.
export function useDisconnect() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (provider: string) => api.connectionDisconnect(provider),
    onSuccess: () =>
      Promise.all([
        qc.invalidateQueries({ queryKey: keys.connections }),
        qc.invalidateQueries({ queryKey: keys.spaces }),
        qc.invalidateQueries({ queryKey: ['space'] }),
      ]),
  })
}

// Forgets a reminder of an empty repository ("I deleted it").
export function useDismissLeftover() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ provider, repoId }: { provider: string; repoId: number }) =>
      api.connectionDismissLeftover(provider, repoId),
    onSuccess: () => qc.invalidateQueries({ queryKey: keys.connections }),
  })
}

// A new space goes into the list in the order the server gives: personal first, then by name. The list may have been read
// anew before the answer to the request came, and has it then.
function spaceMade(qc: QueryClient, space: SpaceInfo) {
  qc.setQueryData<{ spaces: SpaceInfo[] }>(keys.spaces, (prev) => ({
    spaces: [...(prev?.spaces ?? []).filter((s) => s.id !== space.id), space].sort(
      (a, b) => Number(b.personal) - Number(a.personal) || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0),
    ),
  }))
}

export function useCreateSpace() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (input: string | CreateSpaceInput) =>
      typeof input === 'string'
        ? api.createSpace(input)
        : api.createSpace(input.name, input.inbox, input.sync, input.mode, input.general),
    onSuccess: (space, input) => {
      spaceMade(qc, space)
      // One more space of theirs.
      void qc.invalidateQueries({ queryKey: keys.accountUsage })
      // A space on a repository answers the reminders of that repository.
      if (typeof input !== 'string' && input.sync) void qc.invalidateQueries({ queryKey: keys.connections })
    },
    // A failed attempt may have left a reminder of the repository it made.
    onError: (_e, input) => {
      if (typeof input !== 'string' && input.sync) void qc.invalidateQueries({ queryKey: keys.connections })
    },
  })
}

export function useRenameSpace() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ id, name }: { id: string; name: string }) => api.renameSpace(id, name),
    onSuccess: (space) => spaceChanged(qc, space),
  })
}

// Pins or unpins a space for the caller. The list is read again afterwards (the order of the pins is the server's); at
// once the list shows the change, so the star does not wait for the answer.
export function usePinSpace() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ id, pinned }: { id: string; pinned: boolean }) => (pinned ? api.pinSpace(id) : api.unpinSpace(id)),
    onMutate: ({ id, pinned }) => {
      qc.setQueryData<{ spaces: SpaceInfo[] }>(keys.spaces, (prev) =>
        prev
          ? {
              spaces: prev.spaces.map((s) =>
                s.id === id ? { ...s, pinned, pinnedAt: pinned ? new Date().toISOString() : null } : s,
              ),
            }
          : prev,
      )
    },
    onSettled: () => void qc.invalidateQueries({ queryKey: keys.spaces }),
  })
}

// The engine of several local spaces: a new space of its own, or an existing folder made one.
export function useCreateLocalSpace() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (input: { name?: string; inbox?: string; path?: string }) => api.createLocalSpace(input),
    onSuccess: (space) => {
      spaceMade(qc, space)
    },
  })
}

// Takes a local space out of the engine. What the app holds of it is dropped, and the list is read again (the engine
// may have made another space the personal one).
export function useRemoveSpace() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ id, deleteFiles }: { id: string; deleteFiles: boolean }) => api.removeSpace(id, deleteFiles),
    onSuccess: (_none, { id }) => {
      forgetSpace(id)
      qc.removeQueries({ queryKey: keys.space(id) })
      qc.setQueryData<{ spaces: SpaceInfo[] }>(keys.spaces, (prev) => ({
        spaces: (prev?.spaces ?? []).filter((s) => s.id !== id),
      }))
      void qc.invalidateQueries({ queryKey: keys.spaces })
      // (Its to-dos went with it.)
      void qc.invalidateQueries({ queryKey: ['todos'] })
      remindersChanged()
    },
  })
}

// Changes the name and/or the inbox folder of a space.
export function useUpdateSpace() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ id, ...patch }: { id: string; name?: string; inbox?: string }) => api.updateSpace(id, patch),
    onSuccess: (space) => spaceChanged(qc, space),
  })
}

// The icon of a space: an emoji or an icon's name, an image, or none (removing). The list takes the new icon at once, so
// the switcher and the settings show it without asking again.
export function useSpaceIcon(id: string) {
  const qc = useQueryClient()
  const applied = (icon: SpaceIcon | null) => applySpaceIcon(qc, id, icon)
  return {
    set: useMutation({
      mutationFn: (input: { emoji: string } | { icon: string; color?: IconColor }) => api.setSpaceIcon(id, input),
      onSuccess: (r) => applied(r.icon),
    }),
    upload: useMutation({
      mutationFn: (file: Blob) => api.setSpaceIconImage(id, file),
      onSuccess: (r) => applied(r.icon),
    }),
    remove: useMutation({
      mutationFn: () => api.removeSpaceIcon(id),
      onSuccess: () => applied(null),
    }),
  }
}

function applySpaceIcon(qc: QueryClient, id: string, icon: SpaceIcon | null) {
  qc.setQueryData<{ spaces: SpaceInfo[] }>(keys.spaces, (prev) => ({
    spaces: (prev?.spaces ?? []).map((s) => (s.id === id ? { ...s, icon } : s)),
  }))
  qc.setQueryData<SpaceInfo | null | undefined>(keys.viewedSpace(id), (prev) => (prev ? { ...prev, icon } : prev))
  qc.setQueryData<SpaceInfo | null | undefined>(keys.openedSpace(id), (prev) => (prev ? { ...prev, icon } : prev))
}

// A space that changed (name, inbox) in the list, and in the cache of the one an
// administrator is viewing without being a member, if that is it.
function spaceChanged(qc: QueryClient, space: SpaceInfo) {
  // (They say in which space a page is.)
  remindersChanged()
  qc.setQueryData<{ spaces: SpaceInfo[] }>(keys.spaces, (prev) => ({
    spaces: (prev?.spaces ?? []).map((s) => (s.id === space.id ? space : s)),
  }))
  qc.setQueryData<SpaceInfo | null | undefined>(keys.viewedSpace(space.id), (prev) => (prev ? space : prev))
  qc.setQueryData<SpaceInfo | null | undefined>(keys.openedSpace(space.id), (prev) => (prev ? space : prev))
}

export function useAccount(enabled = true) {
  return useQuery({
    queryKey: keys.account,
    queryFn: ({ signal }) => api.account(signal),
    staleTime: Infinity,
    enabled,
  })
}

// The sign-ins the caller has linked: a query of its own, replaced when one is linked or unlinked.
export function useAccountLinks(enabled = true) {
  return useQuery({
    queryKey: keys.accountLinks,
    queryFn: ({ signal }) => api.accountLinks(signal),
    staleTime: Infinity,
    enabled,
  })
}

// The caller's own usage. Measurements are made in the background, so a minute is as fresh as it gets.
// `last`: what was said before, shown until it is said anew.
export function useAccountUsage(last?: () => AccountUsage | undefined) {
  return useQuery({
    queryKey: keys.accountUsage,
    queryFn: ({ signal }) => api.accountUsage(signal),
    staleTime: 60_000,
    initialData: last,
    initialDataUpdatedAt: 0,
  })
}
// null: an older server, which does not say it.
export function useAccountUsageSpaces(last?: () => UsageSpaces | null | undefined) {
  return useQuery({
    queryKey: keys.accountUsageSpaces,
    queryFn: ({ signal }) => api.accountUsageSpaces(signal),
    staleTime: 60_000,
    initialData: last,
    initialDataUpdatedAt: 0,
  })
}

// What a person is told about a failed request, for the pages that show errors inline.
export function errorMessage(e: unknown, fallback: string): string {
  if (e instanceof ApiError) return e.code === 'network' ? e.message : e.message || fallback
  return fallback
}

// --- history ---------------------------------------------------------------------

// The versions of one page, newest first, a cursor page at a time. Nothing is
// fetched until `enabled` (the panel is open); the list is read again each time
// it opens, because the page may have been saved since.
export function useHistory(space: string, id: string, enabled: boolean) {
  return useInfiniteQuery({
    queryKey: keys.history(space, id),
    initialPageParam: '',
    queryFn: ({ pageParam, signal }) =>
      spaceApi(space).history(id, { limit: HISTORY_PAGE_SIZE, cursor: pageParam || undefined }, signal),
    getNextPageParam: (last) => last.next || undefined,
    enabled,
    staleTime: 0,
    gcTime: 5 * 60_000,
  })
}

// One version. A commit never changes, so it is kept as it is for as long as
// it is likely to be looked at again, and never refetched.
export function useVersion(space: string, id: string, commit: string | null) {
  return useQuery({
    queryKey: keys.version(space, id, commit ?? ''),
    queryFn: ({ signal }) => spaceApi(space).version(id, commit!, signal),
    enabled: commit !== null,
    staleTime: Infinity,
    gcTime: 30 * 60_000,
  })
}

// --- remote repository -----------------------------------------------------------

// `null` while the space is local (the server answers 404).
// Read ahead of the settings too (components/settings/sectionData): a space without one answers not_found.
export const remoteQuery =
  (space: string) =>
  ({ signal }: { signal: AbortSignal }): Promise<Remote | null> =>
    spaceApi(space).getRemote(signal).catch(noneIfNotFound)

export const dailyPrefsQuery =
  (space: string) =>
  ({ signal }: { signal: AbortSignal }): Promise<DailyPrefs | null> =>
    spaceApi(space).dailyPrefs(signal).catch(noneIfNotFound)

function noneIfNotFound(e: unknown): null {
  if (e instanceof ApiError && e.code === 'not_found') return null
  throw e
}

export function useRemote(space: string, enabled = true) {
  return useQuery({
    queryKey: keys.remote(space),
    queryFn: remoteQuery(space),
    enabled: enabled && space !== '',
    staleTime: 10_000,
  })
}

// What the server says about the remote also says what the space list shows
// next to the space name.
function useRemoteCache(space: string) {
  const qc = useQueryClient()
  return (remote: Remote | null) => {
    qc.setQueryData(keys.remote(space), remote)
    qc.setQueryData<{ spaces: SpaceInfo[] }>(
      keys.spaces,
      (prev) =>
        prev && {
          spaces: prev.spaces.map((s) => (s.id === space ? { ...s, sync: remote ? remote.state : 'local' } : s)),
        },
    )
    qc.setQueryData<SpaceInfo | null | undefined>(
      keys.viewedSpace(space),
      (prev) => prev && { ...prev, sync: remote ? remote.state : 'local' },
    )
  }
}

// For a mutation whose variables hold a secret (a token). A finished mutation is
// otherwise kept in the cache, variables included, for minutes; with this it is
// dropped as soon as nothing shows it.
export const secretMutation = { gcTime: 0 } as const

// A refused change of where the space is kept: something may have begun elsewhere (a connection, a move), or the change
// came through and only its answer did not. What the page shows of it is read again before the refusal is told, so that
// both are true together; a read that takes long is not waited for.
const LOOK_MS = 3000
async function lookAgain(qc: QueryClient, space: string, e: unknown) {
  const reads = [
    qc.invalidateQueries({ queryKey: keys.connectJob(space) }),
    qc.invalidateQueries({ queryKey: keys.spaceMove(space) }),
  ]
  if (e instanceof ApiError && (e.lost || e.code === 'conflict' || e.code === 'move_cooldown'))
    reads.push(qc.invalidateQueries({ queryKey: keys.remote(space) }))
  let timer: ReturnType<typeof setTimeout> | undefined
  await Promise.race([Promise.all(reads), new Promise((ok) => (timer = setTimeout(ok, LOOK_MS)))])
  clearTimeout(timer)
}

export function useConnectRemote(space: string) {
  const put = useRemoteCache(space)
  const qc = useQueryClient()
  return useMutation({
    ...secretMutation,
    mutationKey: connectingKey(space),
    mutationFn: (input: ConnectRemoteInput) => spaceApi(space).connectRemote(input),
    onSuccess: (r) => connectAnswered(qc, space, r, put),
    onError: (e) => lookAgain(qc, space, e),
  })
}
// The connection that failed, once more (docs/api.md, `POST /api/spaces/{space}/remote/job/retry`).
export function useRetryConnect(space: string) {
  const put = useRemoteCache(space)
  const qc = useQueryClient()
  return useMutation({
    mutationKey: connectingKey(space),
    mutationFn: (startAgain?: boolean) => spaceApi(space).retryConnect(startAgain),
    onSuccess: (r) => connectAnswered(qc, space, r, put),
    onError: (e) => lookAgain(qc, space, e),
  })
}
const connectingKey = (space: string) => ['space', space, 'connect'] as const
// A connection is being asked for here, and the server has not said yet whether it is a matter of seconds.
export const useConnecting = (space: string) => useIsMutating({ mutationKey: connectingKey(space) }) > 0

async function connectAnswered(qc: QueryClient, space: string, r: ConnectAnswer, put: (remote: Remote | null) => void) {
  // What is on its way about an earlier connection is over with this one, and so is its failure.
  await qc.cancelQueries({ queryKey: keys.connectJob(space) })
  qc.setQueryData<Job | null>(keys.connectJob(space), 'job' in r ? r.job : null)
  if ('job' in r) return
  put(r)
  void qc.invalidateQueries({ queryKey: keys.connectJob(space) })
  // A space that had nothing takes the remote's pages; one that was behind moves forward.
  void invalidateListings(qc, space)
}
export interface EffectiveStorage {
  mode: StorageMode
  usable: boolean
  places: StorageMode[]
  level?: OwnLevel
  cooldownHours?: number
}
// Where this person's organization stores new spaces now (the effective `storage.mode`), and whether that place can be
// used, with every place that the rules allow and that can be used. Null while it is read, or when the server says nothing.
// `level` is how far the administrators ask for repositories of people's own, `cooldownHours` how long a space waits
// after a move; each is undefined when the server does not say it.
export function useEffectiveStorageMode(enabled = true) {
  return useQuery({
    queryKey: ['settings', 'effective-storage-mode'],
    enabled,
    staleTime: 30_000,
    queryFn: async ({ signal }): Promise<EffectiveStorage | null> => {
      const all = (await api.settings(undefined, signal)).settings
      const found = all.find((x) => x.key === 'storage.mode')
      if (!found) return null
      const mode = found.effective
      if (mode !== 'server' && mode !== 'own' && mode !== 'tenant' && mode !== 'site') return null
      const places = (['server', 'own', 'tenant', 'site'] as const).filter(
        (m) => !!found.allowed?.includes(m) && !found.missing?.includes(m),
      )
      const hours = all.find((x) => x.key === 'storage.moveCooldownHours')?.effective
      return {
        mode,
        usable: places.includes(mode),
        places,
        level: levelOf(all),
        cooldownHours: typeof hours === 'number' ? hours : undefined,
      }
    },
  })
}
// Moving the space: the answer is a job, or the owner's way into connecting; the lists that show where it is look again.
export function useMoveStorage(space: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ mode, attachments }: { mode: StorageMode; attachments?: AttachmentsChoice }) =>
      spaceApi(space).moveStorage(mode, attachments),
    onSuccess: async (r) => {
      if ('job' in r) {
        const move: SpaceMove = { job: r.job }
        // What was asked before this move is not to be answered over it.
        await qc.cancelQueries({ queryKey: keys.spaceMove(space) })
        qc.setQueryData(keys.spaceMove(space), move)
      }
      void qc.invalidateQueries({ queryKey: keys.adminSpaces })
      void qc.invalidateQueries({ queryKey: keys.adminStorage })
    },
    onError: (e) => lookAgain(qc, space, e),
  })
}
export function useDisconnectRemote(space: string) {
  const put = useRemoteCache(space)
  const qc = useQueryClient()
  return useMutation({
    mutationFn: () => spaceApi(space).disconnectRemote(),
    onSuccess: () => put(null),
    onError: (e) => lookAgain(qc, space, e),
  })
}
export function useSyncRemote(space: string) {
  const put = useRemoteCache(space)
  const qc = useQueryClient()
  return useMutation({
    mutationFn: () => spaceApi(space).syncRemote(),
    onSuccess: (remote) => {
      put(remote)
      // The engine's sync may have brought pages in (or conflict copies): the lists look again.
      if (remote.result && remote.result.state !== 'equal') void invalidateListings(qc, space)
    },
    // A sync that failed has left the state it hit (offline, an error to fix) in the engine's list and its remote.
    onError: () => {
      void qc.invalidateQueries({ queryKey: keys.remote(space) })
      void qc.invalidateQueries({ queryKey: keys.spaces })
    },
  })
}
export function useAcceptRemote(space: string) {
  const put = useRemoteCache(space)
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (commit: string) => spaceApi(space).acceptRemote(commit),
    onSuccess: (remote) => {
      put(remote)
      // Pages, lists and counts may all have moved with the remote's history.
      void invalidateListings(qc, space)
    },
  })
}

// --- the attachment repository ------------------------------------------------------

// The attachment repository of a space, or null when it has none. While a move
// runs it is asked again every second, for the progress. Where the attachments
// are is said by the space, which is asked again when a move has ended.
export function useAssetsRemote(space: string, enabled = true) {
  const qc = useQueryClient()
  return useQuery({
    queryKey: keys.assetsRemote(space),
    queryFn: async ({ signal }): Promise<AssetsRemote | null> => {
      try {
        const before = qc.getQueryData<AssetsRemote | null>(keys.assetsRemote(space))?.move
        const v = await spaceApi(space).getAssetsRemote(signal)
        const ended = before && before.state !== 'done' && before.state !== 'failed' ? v.move?.state : undefined
        if (ended === 'done') void qc.invalidateQueries({ queryKey: keys.spaces })
        // A move lists what it went without, at its switch or before it stops.
        if (ended === 'done' || ended === 'failed') void qc.invalidateQueries({ queryKey: keys.missingAssets(space) })
        return v
      } catch (e) {
        if (e instanceof ApiError && e.code === 'not_found') return null
        throw e
      }
    },
    enabled: enabled && space !== '',
    staleTime: 10_000,
    refetchInterval: (q) => {
      const m = q.state.data?.move
      return m && (m.state === 'copying' || m.state === 'switching') ? 1000 : false
    },
  })
}
function useAssetsCache(space: string) {
  const qc = useQueryClient()
  return (v: AssetsRemote | null) => {
    qc.setQueryData(keys.assetsRemote(space), v)
    qc.setQueryData<{ spaces: SpaceInfo[] }>(
      keys.spaces,
      (prev) =>
        prev && {
          spaces: prev.spaces.map((s) =>
            // Those on the server's disk are there until they have moved.
            s.id === space && s.storage && s.storage.assets !== 'disk'
              ? { ...s, storage: { ...s.storage, assets: v ? 'repository' : 'space' } }
              : s,
          ),
        },
    )
  }
}
// The attachments are held by a connection or a move of the space, which may have begun elsewhere.
function lookAgainAtAssets(qc: QueryClient, space: string, e: unknown) {
  void qc.invalidateQueries({ queryKey: keys.assetsRemote(space) })
  return lookAgain(qc, space, e)
}

// The attachments the server has no copy of, 100 at a time.
export function useMissingAssets(space: string, enabled = true) {
  return useInfiniteQuery({
    queryKey: keys.missingAssets(space),
    initialPageParam: '',
    queryFn: ({ pageParam, signal }) =>
      spaceApi(space).missingAssets({ cursor: pageParam || undefined, limit: 100 }, signal),
    getNextPageParam: (last) => last.next || undefined,
    enabled,
  })
}

export function useRemoveMissingAssets(space: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: () => spaceApi(space).removeMissingAssets(),
    onSettled: () => qc.invalidateQueries({ queryKey: keys.missingAssets(space) }),
  })
}

export function useConnectAssets(space: string) {
  const put = useAssetsCache(space)
  const qc = useQueryClient()
  return useMutation({
    ...secretMutation,
    mutationFn: (input: ConnectAssetsInput) => spaceApi(space).connectAssets(input),
    onSuccess: (v) => {
      put(v)
      void qc.invalidateQueries({ queryKey: keys.missingAssets(space) })
    },
    onError: (e) => {
      void qc.invalidateQueries({ queryKey: keys.missingAssets(space) })
      return lookAgainAtAssets(qc, space, e)
    },
  })
}
export function useDisconnectAssets(space: string) {
  const put = useAssetsCache(space)
  const qc = useQueryClient()
  return useMutation({
    mutationFn: () => spaceApi(space).disconnectAssets(),
    onSuccess: () => put(null),
    onError: (e) => lookAgainAtAssets(qc, space, e),
  })
}
export function useMoveAssetsBack(space: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: () => spaceApi(space).moveAssetsBack(),
    onSuccess: (v) => qc.setQueryData(keys.assetsRemote(space), v),
    onError: (e) => lookAgainAtAssets(qc, space, e),
  })
}
export function useMoveAssets(space: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (to?: AssetsPlace) => spaceApi(space).moveAssets(to),
    onSuccess: (v) => qc.setQueryData(keys.assetsRemote(space), v),
    onError: (e) => lookAgainAtAssets(qc, space, e),
  })
}

// --- members ---------------------------------------------------------------------

// The people of one space, owners first. Asked for only where they are shown.
export function useMembers(space: string, enabled = true) {
  return useQuery({
    queryKey: keys.members(space),
    queryFn: ({ signal }) => spaceApi(space).members(signal),
    enabled: enabled && space !== '',
    staleTime: 10_000,
  })
}

// What may be chosen as a role in the space: the built-in roles, then the organization's space roles, each with whether
// the caller may give it. Only whoever manages the members may ask.
export function useSpaceRoles(space: string, enabled = true) {
  return useQuery({
    queryKey: keys.spaceRoles(space),
    queryFn: ({ signal }) => spaceApi(space).roles(signal),
    enabled: enabled && space !== '',
    staleTime: 10_000,
  })
}

// A change of members changes the list of members, and what the space list
// says of the caller (their own role and permissions, or the space itself when
// they leave).
function useMembersChanged(space: string) {
  const qc = useQueryClient()
  return () =>
    Promise.all([
      qc.invalidateQueries({ queryKey: keys.members(space) }),
      qc.invalidateQueries({ queryKey: keys.spaces }),
    ])
}

// Everyone who can reach the space, a cursor page at a time; `q` is the name filter.
export function useEffectiveMembers(space: string, q: string, enabled = true) {
  return useInfiniteQuery({
    queryKey: keys.effectiveMembers(space, q),
    initialPageParam: '',
    queryFn: ({ pageParam, signal }) =>
      spaceApi(space).effectiveMembers({ q: q || undefined, cursor: pageParam || undefined, limit: 50 }, signal),
    getNextPageParam: (last) => last.next || undefined,
    enabled: enabled && space !== '',
    staleTime: 10_000,
  })
}

// A few groups by part of the name, for choosing one to add to a space.
export function useGroupSearch(q: string, enabled = true) {
  return useQuery({
    queryKey: keys.groupSearch(q),
    queryFn: ({ signal }) => api.findGroups(q, signal),
    enabled: enabled && q !== '',
    staleTime: 15_000,
  })
}

export function useAddGroup(space: string) {
  const changed = useMembersChanged(space)
  return useMutation({
    mutationFn: ({ groupId, role }: { groupId: string; role: RoleRef }) => spaceApi(space).addGroup(groupId, role),
    onSuccess: changed,
  })
}
export function useSetGroupRole(space: string) {
  const changed = useMembersChanged(space)
  return useMutation({
    mutationFn: ({ groupId, role }: { groupId: string; role: RoleRef }) => spaceApi(space).setGroupRole(groupId, role),
    onSuccess: changed,
  })
}
export function useRemoveGroup(space: string) {
  const changed = useMembersChanged(space)
  return useMutation({ mutationFn: (groupId: string) => spaceApi(space).removeGroup(groupId), onSuccess: changed })
}

export function useAddMember(space: string) {
  const changed = useMembersChanged(space)
  return useMutation({
    mutationFn: ({ username, role }: { username: string; role: RoleRef }) => spaceApi(space).addMember(username, role),
    onSuccess: changed,
  })
}
export function useSetMemberRole(space: string) {
  const changed = useMembersChanged(space)
  return useMutation({
    mutationFn: ({ user, role }: { user: string; role: RoleRef }) => spaceApi(space).setMemberRole(user, role),
    onSuccess: changed,
  })
}
export function useRemoveMember(space: string) {
  const changed = useMembersChanged(space)
  return useMutation({ mutationFn: (user: string) => spaceApi(space).removeMember(user), onSuccess: changed })
}

// The invitation of an address: taken back, or mailed once more.
export function useWithdrawAddress(space: string) {
  const changed = useMembersChanged(space)
  return useMutation({ mutationFn: (id: string) => spaceApi(space).withdrawAddress(id), onSuccess: changed })
}
export function useResendAddress(space: string) {
  const changed = useMembersChanged(space)
  return useMutation({ mutationFn: (id: string) => spaceApi(space).resendAddress(id), onSettled: changed })
}

// Updates one member in the cached list (a role change), without asking again.
export function putMember(qc: QueryClient, space: string, member: Member) {
  qc.setQueryData<MembersResponse>(
    keys.members(space),
    (prev) => prev && { ...prev, members: prev.members.map((m) => (m.userId === member.userId ? member : m)) },
  )
}

// --- page types ------------------------------------------------------------------

// The types of the space and the folders bound to them. Asked for where a page
// has a type, in the types settings, and in a folder's view.
export function useTypes(enabled = true) {
  const space = useSpaceId()
  const { read } = useSpacePermissions()
  return useQuery({
    queryKey: keys.types(space),
    queryFn: ({ signal }) => spaceApi(space).types(signal),
    staleTime: 15_000,
    enabled: enabled && space !== '' && read,
  })
}

// A change of a type or of a binding changes what pages are shown with: the
// types, and every summary's `effectiveType`.
function useTypesChanged() {
  const qc = useQueryClient()
  const space = useSpaceId()
  return () =>
    Promise.all([
      qc.invalidateQueries({ queryKey: keys.types(space) }),
      qc.invalidateQueries({ queryKey: keys.pages(space) }),
      qc.invalidateQueries({ queryKey: keys.sidebar(space) }),
      qc.invalidateQueries({ queryKey: ['space', space, 'page'] }),
    ])
}

export function useSaveType() {
  const space = useSpaceId()
  const changed = useTypesChanged()
  // A 409 means the type is not as it was opened: read it again.
  return useMutation({
    mutationKey: ['space', space],
    mutationFn: ({ name, input }: { name: string; input: TypeInput }) => spaceApi(space).putType(name, input),
    onSuccess: changed,
    onError: (e) => (e instanceof ApiError && e.code === 'conflict' ? void changed() : undefined),
  })
}
export function useDeleteType() {
  const space = useSpaceId()
  const changed = useTypesChanged()
  return useMutation({
    mutationKey: ['space', space],
    mutationFn: ({ name, baseRev }: { name: string; baseRev: string }) => spaceApi(space).deleteType(name, baseRev),
    onSuccess: changed,
    onError: (e) => (e instanceof ApiError && e.code === 'conflict' ? void changed() : undefined),
  })
}
// The icons and colors of the folders and the presets of the sources.
export function useAppearance() {
  const space = useSpaceId()
  const { read } = useSpacePermissions()
  return useQuery({
    queryKey: ['space', space, 'appearance'] as const,
    queryFn: ({ signal }) => spaceApi(space).appearance(signal),
    staleTime: 30_000,
    enabled: space !== '' && read,
  })
}

export function useSetFolderStyle() {
  const space = useSpaceId()
  const qc = useQueryClient()
  return useMutation({
    mutationKey: ['space', space],
    mutationFn: ({ folder, icon, color }: { folder: string; icon: string; color: IconColor | '' }) =>
      spaceApi(space).setFolderStyle(folder, icon, color),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['space', space, 'appearance'] }),
  })
}

// The sources the pages already use, most used first.
export function useUsedSources(enabled = true) {
  const space = useSpaceId()
  const { read } = useSpacePermissions()
  return useQuery({
    queryKey: ['space', space, 'sources'] as const,
    queryFn: ({ signal }) => spaceApi(space).sources(signal),
    staleTime: 15_000,
    enabled: enabled && space !== '' && read,
  })
}

export function useSetSourcePresets() {
  const space = useSpaceId()
  const qc = useQueryClient()
  return useMutation({
    mutationKey: ['space', space],
    mutationFn: (presets: string[] | null) => spaceApi(space).setSourcePresets(presets),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['space', space, 'appearance'] }),
  })
}

export function useRenameTypeField() {
  const space = useSpaceId()
  const changed = useTypesChanged()
  return useMutation({
    mutationKey: ['space', space],
    mutationFn: ({ name, ...input }: { name: string; baseRev: string; from: string; to: string }) =>
      spaceApi(space).renameTypeField(name, input),
    onSuccess: changed,
  })
}

export function useBindFolder() {
  const space = useSpaceId()
  const changed = useTypesChanged()
  return useMutation({
    mutationKey: ['space', space],
    mutationFn: ({ folder, type }: { folder: string; type: string }) => spaceApi(space).bindFolder(folder, type),
    onSuccess: changed,
  })
}

// --- templates -------------------------------------------------------------------

// The templates (without bodies) and the default templates of folders and of quick notes.
export function useTemplates(enabled = true) {
  const space = useSpaceId()
  const { read } = useSpacePermissions()
  return useQuery({
    queryKey: keys.templates(space),
    queryFn: ({ signal }) => spaceApi(space).templates(signal),
    staleTime: 15_000,
    enabled: enabled && space !== '' && read,
  })
}

// One template with its body, for the editor: never kept once it is not looked at.
export function useTemplate(name: string) {
  const space = useSpaceId()
  return useQuery({
    queryKey: keys.template(space, name),
    queryFn: ({ signal }) => spaceApi(space).template(name, signal),
    staleTime: 0,
    gcTime: 0,
    enabled: space !== '',
  })
}

// A change of a template, of the defaults or a 409 (the template is not as it was opened) reads them again.
function useTemplatesChanged() {
  const qc = useQueryClient()
  const space = useSpaceId()
  return () => qc.invalidateQueries({ queryKey: keys.templates(space) })
}
const isConflict = (e: unknown) => e instanceof ApiError && e.code === 'conflict'

export function useSaveTemplate() {
  const qc = useQueryClient()
  const space = useSpaceId()
  const changed = useTemplatesChanged()
  return useMutation({
    mutationKey: ['space', space],
    mutationFn: ({ name, input }: { name: string; input: PutTemplateInput }) =>
      spaceApi(space).putTemplate(name, input),
    // What was saved is the template as it is now, even if reading it again fails.
    onSuccess: (saved) => {
      qc.setQueryData(keys.template(space, saved.name), saved)
      return changed()
    },
    onError: (e) => (isConflict(e) ? void changed() : undefined),
  })
}
export function useDeleteTemplate() {
  const space = useSpaceId()
  const changed = useTemplatesChanged()
  return useMutation({
    mutationKey: ['space', space],
    mutationFn: ({ name, baseRev }: { name: string; baseRev: string }) => spaceApi(space).deleteTemplate(name, baseRev),
    onSuccess: changed,
    onError: (e) => (isConflict(e) ? void changed() : undefined),
  })
}
// `template` "" takes the default away.
export function useSetFolderTemplate() {
  const space = useSpaceId()
  const changed = useTemplatesChanged()
  return useMutation({
    mutationKey: ['space', space],
    mutationFn: ({ folder, template }: { folder: string; template: string }) =>
      spaceApi(space).setFolderTemplate(folder, template),
    onSuccess: changed,
    onError: () => void changed(),
  })
}
export function useSetQuickNoteTemplate() {
  const space = useSpaceId()
  const changed = useTemplatesChanged()
  return useMutation({
    mutationKey: ['space', space],
    mutationFn: (template: string) => spaceApi(space).setQuickNoteTemplate(template),
    onSuccess: changed,
    onError: () => void changed(),
  })
}

// A row with `partialProps` as the server gave them for the page (a response leaves them out when there
// are none). Only the server can say: it sees how the file spells a value, which the header as the browser
// has it does not show (0x10, a tag of its own, an integer past 2^53).
function withPartial<T extends { partialProps?: string[] }>(row: T, partial: string[] = []): T {
  const next = { ...row }
  if (partial.length) next.partialProps = partial
  else delete next.partialProps
  return next
}

// Puts a page as the server has it now into the rows of every table that holds
// it, without reading anything again (a table of thousands of rows is not
// refetched for one cell).
export function putTableRow(qc: QueryClient, space: string, page: Page) {
  const put = (prev: { pages: PageList[]; pageParams: unknown[] } | undefined) => {
    if (!prev || !prev.pages.some((p) => p.items.some((i) => i.id === page.id))) return prev
    return {
      ...prev,
      pages: prev.pages.map((p) => ({
        ...p,
        items: p.items.map((i) =>
          i.id === page.id
            ? withPartial(
                { ...i, props: propsOfMeta(page.meta), rev: page.rev, updated: page.updated },
                page.partialProps,
              )
            : i,
        ),
      })),
    }
  }
  // The cards of a board hold the same rows (with their props) as the table does.
  for (const part of ['table', 'board'])
    qc.setQueriesData<{ pages: PageList[]; pageParams: unknown[] }>({ queryKey: [...keys.pages(space), part] }, put)
}

// Whether a loaded column of a board can be changed by the patch: it holds the page, or its filters would now pick it.
// What the filters of a column cannot be told to exclude is taken to be affected.
function columnAffected(q: Query, id: string, input: PatchPropsInput): boolean {
  const data = q.state.data as { pages: PageList[] } | undefined
  if (data?.pages.some((p) => p.items.some((i) => i.id === id))) return true
  const params = q.queryKey[4] as ListParams | undefined
  const set = input.set ?? {}
  const keysChanged = new Set([...Object.keys(set), ...(input.unset ?? [])])
  return (params?.filter ?? []).some((f) => {
    if (!keysChanged.has(f.key)) return false
    const now = f.key in set ? String(set[f.key]) : undefined
    switch (f.op) {
      case 'in':
        return now !== undefined && (f.values ?? []).map(String).includes(now)
      case 'notIn':
        return now !== undefined && !(f.values ?? []).map(String).includes(now)
      case 'empty':
        return now === undefined
      default:
        return true
    }
  })
}

// Changes properties of one page (a table cell). The answer, or the page a 409
// brings, replaces that row; the other listings are read again by and by.
export function usePatchProps() {
  const qc = useQueryClient()
  const space = useSpaceId()
  return useMutation({
    mutationKey: ['space', space],
    mutationFn: ({ id, ...input }: { id: string } & PatchPropsInput) => spaceApi(space).patchProps(id, input),
    onSuccess: (page, input) => {
      putTableRow(qc, space, page)
      void qc.invalidateQueries({ queryKey: [...keys.pages(space), 'list'] })
      // A card that changed its column: the column it left and the one it joined are read again, and the counts.
      void qc.invalidateQueries({
        queryKey: [...keys.pages(space), 'board'],
        predicate: (q) => columnAffected(q, page.id, input),
      })
      // The counts of the column heads change only when the property they count by, or one they filter by, was changed.
      const changed = new Set([...Object.keys(input.set ?? {}), ...(input.unset ?? [])])
      void qc.invalidateQueries({
        queryKey: [...keys.pages(space), 'groups'],
        predicate: (q) => {
          const p = q.queryKey[4] as GroupsParams | undefined
          return !p || changed.has(p.key) || (p.filter ?? []).some((f) => changed.has(f.key))
        },
      })
    },
    onError: (e) => {
      if (e instanceof ApiError && e.code === 'conflict' && e.current) {
        putTableRow(qc, space, e.current)
        void qc.invalidateQueries({ queryKey: [...keys.pages(space), 'board'] })
        void qc.invalidateQueries({ queryKey: [...keys.pages(space), 'groups'] })
      }
    },
  })
}

// --- saved views ---------------------------------------------------------------------

// The views of a folder or a tag. Anyone who may read asks; only a writer saves.
export function useViews(scope: ViewScope | null) {
  const space = useSpaceId()
  const { read } = useSpacePermissions()
  return useQuery({
    queryKey: keys.views(space, scope ?? { folder: '' }),
    queryFn: ({ signal }) => spaceApi(space).views(scope!, signal),
    enabled: scope !== null && space !== '' && read,
    staleTime: 15_000,
  })
}

// What a write of the views of one folder or tag is known by: while one is on its way, the page takes nothing in and
// lets nothing be changed (see useWorkingCopy).
export const viewsWriteKey = (space: string, scope: ViewScope) => ['saveViews', space, scope] as const

// Whether a write of these views is on its way (also one started before the page was opened again).
export function useViewsBusy(scope: ViewScope | null) {
  const space = useSpaceId()
  return useIsMutating({ mutationKey: viewsWriteKey(space, scope ?? { folder: '' }) }) > 0 && scope !== null
}

// How long the person's own write of the views, and the read made after it, may take before it is called off (a
// connection that hangs must not keep the tabs off); and how the views are read again in the background when that read
// did not come: `retries` times, the first after `retryMs`, each wait twice the one before. Tests shorten them.
export const viewsTiming = { timeoutMs: 20_000, retryMs: 1_000, retries: 5 }

// The views read again after a write of the person's (with or without an answer): a read on its way is called off
// first (it may have been served before the write), so what arrives from then on was served after it. When the read
// does not come and the write was answered, the answer is the views as they are now: it is newer than what the cache
// has, unless a read made after it arrived meanwhile. Gives what went wrong with the read, or null.
async function readViewsAfter(
  qc: QueryClient,
  space: string,
  scope: ViewScope,
  answer: ViewList | null,
  madeFor: <T>(step: () => T) => T,
): Promise<unknown> {
  const key = keys.views(space, scope)
  await qc.cancelQueries({ queryKey: key })
  const count = qc.getQueryState(key)?.dataUpdateCount ?? 0
  try {
    qc.setQueryData(key, await madeFor(() => spaceApi(space).views(scope, AbortSignal.timeout(viewsTiming.timeoutMs))))
    return null
  } catch (e) {
    if (answer && (qc.getQueryState(key)?.dataUpdateCount ?? 0) === count) qc.setQueryData(key, answer)
    return e
  }
}

// Reads the views again in the background, a few times with growing waits, until a read arrives. Never while a write
// of these views is on its way (it reads after itself, and calls off a read on its way); not at all when nothing shows
// these views any more (they are marked stale, and read when shown).
function readViewsLater(qc: QueryClient, space: string, scope: ViewScope, attempt = 0) {
  if (attempt >= viewsTiming.retries) return
  setTimeout(
    () => {
      void (async () => {
        const key = keys.views(space, scope)
        if (qc.isMutating({ mutationKey: viewsWriteKey(space, scope) }) > 0) return
        const before = qc.getQueryState(key)?.dataUpdateCount ?? 0
        await qc.invalidateQueries({ queryKey: key, exact: true })
        if ((qc.getQueryState(key)?.dataUpdateCount ?? 0) > before) return
        if (!qc.getQueryCache().find({ queryKey: key, exact: true })?.isActive()) return
        readViewsLater(qc, space, scope, attempt + 1)
      })()
    },
    viewsTiming.retryMs * 2 ** attempt,
  )
}

// What a write of the views gives: the answer, and what went wrong with the read made after it (null: none). When that
// read did not come, the answer is in the cache as the views (see readViewsAfter), and they are read again later.
export interface ViewsWritten {
  list: ViewList
  readFailed: unknown
}

// Replaces the whole list. Exclusive and short: a read of the views on its way is called off first (its answer could
// come after the write's), and when the answer is there (or a refusal, or no answer at all) the views are read again;
// the write settles once they are, or once that read failed or ran out of time. Either way the cache then has the views
// as they are after the write, as far as is known. The write and that read each have `viewsTiming.timeoutMs`; a write
// that ran out of time may have been made or not (and may still be), so the views are read again later too.
export function useSaveViews(scope: ViewScope) {
  const qc = useQueryClient()
  const space = useSpaceId()
  return useMutation({
    mutationKey: viewsWriteKey(space, scope),
    mutationFn: async (input: PutViewsInput): Promise<ViewsWritten> => {
      const madeFor = keepMadeFor()
      await qc.cancelQueries({ queryKey: keys.views(space, scope) })
      let list: ViewList
      try {
        list = await madeFor(() => spaceApi(space).putViews(scope, input, AbortSignal.timeout(viewsTiming.timeoutMs)))
      } catch (e) {
        // No answer from the server at all (no connection, or out of time): whether it wrote is not known.
        const unknown = !(e instanceof ApiError) || e.status === 0
        const readFailed = await readViewsAfter(qc, space, scope, null, madeFor)
        if (readFailed !== null || unknown) readViewsLater(qc, space, scope)
        throw e
      }
      const readFailed = await readViewsAfter(qc, space, scope, list, madeFor)
      if (readFailed !== null) readViewsLater(qc, space, scope)
      return { list, readFailed }
    },
  })
}

// --- board and reading ---------------------------------------------------------------

// How many pages hold each value of a property, for the heads of a board's columns.
export function useGroups(params: GroupsParams, enabled = true) {
  const space = useSpaceId()
  return useQuery({
    queryKey: keys.groups(space, params),
    queryFn: ({ signal }) => spaceApi(space).groups(params, signal),
    enabled: enabled && space !== '',
    staleTime: 10_000,
    placeholderData: keepPreviousData,
  })
}

// One column of a board: its cards, twenty at a time.
export function useBoardColumn(params: Omit<ListParams, 'cursor' | 'limit' | 'props'>, enabled = true) {
  const space = useSpaceId()
  const full = { ...params, props: true }
  return useInfiniteQuery({
    enabled: enabled && space !== '',
    queryKey: keys.column(space, full),
    initialPageParam: '',
    queryFn: ({ pageParam, signal }) =>
      spaceApi(space).listPages({ ...full, limit: BOARD_PAGE_SIZE, cursor: pageParam || undefined }, signal),
    getNextPageParam: (last) => last.next || undefined,
    staleTime: 10_000,
  })
}

// The pages a calendar or a timeline shows: one window of the listing (its `range` filters are in `params`), read page
// after page until it is all here or `cap` pages are. `capped` says the window held more than that.
export function useRangePages(params: Omit<ListParams, 'cursor' | 'limit' | 'props'>, enabled = true, cap = 500) {
  const space = useSpaceId()
  const full = { ...params, props: true }
  const on = enabled && space !== ''
  const query = useInfiniteQuery({
    enabled: on,
    queryKey: keys.range(space, full),
    initialPageParam: '',
    queryFn: ({ pageParam, signal }) =>
      spaceApi(space).listPages({ ...full, limit: TABLE_PAGE_SIZE, cursor: pageParam || undefined }, signal),
    getNextPageParam: (last) => last.next || undefined,
    staleTime: 10_000,
    placeholderData: keepPreviousData,
  })
  const pages = query.data?.pages
  const items = useMemo(() => pages?.flatMap((p) => p.items) ?? [], [pages])
  const { hasNextPage, isFetching, isFetchNextPageError, fetchNextPage } = query
  const more = on && hasNextPage && items.length < cap
  useEffect(() => {
    if (more && !isFetching && !isFetchNextPageError) void fetchNextPage()
  }, [more, isFetching, isFetchNextPageError, fetchNextPage])
  return {
    items: items.length > cap ? items.slice(0, cap) : items,
    // Nothing yet, or still reading the rest of the window.
    loading: on && (query.isPending || (more && !isFetchNextPageError)) && !query.isError,
    capped: hasNextPage && items.length >= cap,
    error: query.isError ? query.error : null,
    refetch: () => void query.refetch(),
  }
}

// The pages of continuous reading, with their texts, a batch at a time.
export function useReadingPages(params: Omit<ListParams, 'cursor' | 'limit' | 'body'>, enabled = true) {
  const space = useSpaceId()
  const full = { ...params, body: true }
  return useInfiniteQuery({
    enabled: enabled && space !== '',
    queryKey: keys.reading(space, full),
    initialPageParam: '',
    queryFn: ({ pageParam, signal }) =>
      spaceApi(space).listPages({ ...full, limit: READING_PAGE_SIZE, cursor: pageParam || undefined }, signal),
    getNextPageParam: (last) => last.next || undefined,
    gcTime: 0,
    staleTime: Infinity,
    refetchOnWindowFocus: false,
  })
}

// --- home: favorites and the daily text ---------------------------------------------

// Only for someone who is a member: an administrator who opens a space they do not belong to has no favorites,
// and the server refuses to add any.
export function useCanFavorite(): boolean {
  const { id, spaces } = useActiveSpace()
  const space = spaces.find((s) => s.id === id)
  // Favorites are the person's own: never in a view as a person (lib/viewAs).
  return can(space, 'read') && !!space && space.role !== '' && viewAsId() === null
}

export function useFavorites(enabled = true) {
  const space = useSpaceId()
  const { read } = useSpacePermissions()
  return useQuery({
    queryKey: keys.favorites(space),
    queryFn: ({ signal }) => spaceApi(space).favorites(signal),
    staleTime: 30_000,
    enabled: enabled && space !== '' && read,
  })
}

export const favoriteKey = (f: FavoriteRef) => `${f.kind}:${f.target}`

// The favorite that is this page, folder or view, if there is one.
export function useFavorite(ref: FavoriteRef | null): Favorite | undefined {
  const { data } = useFavorites(ref !== null)
  return ref ? data?.items.find((f) => f.kind === ref.kind && f.target === ref.target) : undefined
}

// Every write answers with the list as it is now, which replaces the cached one.
function useFavoritesWrite<V>(
  write: (space: string, v: V) => Promise<FavoriteList>,
  optimistic?: (prev: FavoriteList, v: V) => FavoriteList,
) {
  const qc = useQueryClient()
  const space = useSpaceId()
  return useMutation({
    mutationKey: ['space', space],
    mutationFn: (v: V) => write(space, v),
    onMutate: async (v) => {
      if (!optimistic) return undefined
      await qc.cancelQueries({ queryKey: keys.favorites(space) })
      const prev = qc.getQueryData<FavoriteList>(keys.favorites(space))
      if (prev) qc.setQueryData<FavoriteList>(keys.favorites(space), optimistic(prev, v))
      return { prev }
    },
    onError: (_e, _v, ctx) => {
      if (ctx?.prev) qc.setQueryData(keys.favorites(space), ctx.prev)
      void qc.invalidateQueries({ queryKey: keys.favorites(space) })
    },
    onSuccess: (list) => qc.setQueryData(keys.favorites(space), list),
  })
}
export const useAddFavorite = () => useFavoritesWrite((space, ref: FavoriteRef) => spaceApi(space).addFavorite(ref))
export const useRemoveFavorite = () =>
  useFavoritesWrite(
    (space, ref: FavoriteRef) => spaceApi(space).removeFavorite(ref),
    (prev, ref) => ({ ...prev, items: prev.items.filter((f) => !(f.kind === ref.kind && f.target === ref.target)) }),
  )
// The new order is shown at once and put back if the server refuses it.
export const useOrderFavorites = () =>
  useFavoritesWrite(
    (space, items: FavoriteRef[]) => spaceApi(space).orderFavorites(items),
    (prev, items) => {
      const rank = new Map(items.map((r, i) => [favoriteKey(r), i]))
      return {
        ...prev,
        items: [...prev.items].sort(
          (a, b) => (rank.get(favoriteKey(a)) ?? Infinity) - (rank.get(favoriteKey(b)) ?? Infinity),
        ),
      }
    },
  )

// The day the browser is in, as the server wants it, and how far east of UTC it is.
export function dayOf(now: Date): { date: string; tz: number } {
  const p = (n: number) => String(n).padStart(2, '0')
  return {
    date: `${now.getFullYear()}-${p(now.getMonth() + 1)}-${p(now.getDate())}`,
    tz: -now.getTimezoneOffset() || 0,
  }
}

// The text of the day. `skip` is "another one", and only this browser sees it. The server has the browser ask every
// time (an unchanged answer is a 304), so only a short staleTime is kept here, and saving daily settings
// invalidates it; the last text stays on screen while another is read.
export function useDaily(date: string, tz: number, skip: number, lang: string, enabled = true) {
  const space = useSpaceId()
  const { read } = useSpacePermissions()
  const linked = useByLinkOnly()
  return useQuery({
    queryKey: keys.daily(space, date, skip, lang),
    queryFn: ({ signal }) => spaceApi(space).daily({ date, skip, lang, tz }, signal),
    enabled: enabled && space !== '' && read && !linked,
    staleTime: 5 * 60_000,
    placeholderData: keepPreviousData,
    // Nothing here is worth asking twice over a failure: the block just is not there.
    retry: false,
  })
}

// Where the space takes its daily text from (anyone who reads sees it; changing it is for those who manage).
export function useDailySettings(enabled = true) {
  const space = useSpaceId()
  const { read } = useSpacePermissions()
  return useQuery({
    queryKey: keys.dailySettings(space),
    queryFn: ({ signal }) => spaceApi(space).dailySettings(signal),
    enabled: enabled && space !== '' && read,
    staleTime: 15_000,
  })
}
export function useSaveDailySettings() {
  const qc = useQueryClient()
  const space = useSpaceId()
  return useMutation({
    mutationKey: ['space', space],
    mutationFn: (daily: DailySettings | null) => spaceApi(space).putDailySettings(daily),
    onSuccess: (res) => {
      qc.setQueryData(keys.dailySettings(space), res)
      void qc.invalidateQueries({ queryKey: ['space', space, 'daily'] })
    },
  })
}

// What a space takes of the administrators' settings. 404 in single-user mode, where there are none: that is `null`.
export function useDailyPrefs(enabled = true) {
  const space = useSpaceId()
  const { read } = useSpacePermissions()
  return useQuery({
    queryKey: keys.dailyPrefs(space),
    queryFn: dailyPrefsQuery(space),
    enabled: enabled && space !== '' && read,
    staleTime: 15_000,
  })
}
export function useSaveDailyPrefs() {
  const qc = useQueryClient()
  const space = useSpaceId()
  return useMutation({
    mutationKey: ['space', space],
    mutationFn: (input: Parameters<ReturnType<typeof spaceApi>['putDailyPrefs']>[0]) =>
      spaceApi(space).putDailyPrefs(input),
    onSuccess: (res) => {
      qc.setQueryData(keys.dailyPrefs(space), res)
      void qc.invalidateQueries({ queryKey: ['space', space, 'daily'] })
    },
  })
}

// The first few pages of a listing, once (the home page's blocks): no cursor, no "load more". Under `pages`, so a
// write of a page reads it again like every listing.
export function useTopPages(params: Omit<ListParams, 'cursor' | 'limit'>, limit: number, enabled = true) {
  const space = useSpaceId()
  const { read } = useSpacePermissions()
  return useQuery({
    queryKey: [...keys.pages(space), 'top', limit, params] as const,
    queryFn: ({ signal }) => spaceApi(space).listPages({ ...params, limit }, signal),
    enabled: enabled && space !== '' && read,
    staleTime: 10_000,
  })
}

// --- the check page ----------------------------------------------------------------

// The problems of the space, a cursor page at a time; `counts` of every kind come with each page. Read again each
// time the page is opened: a save somewhere else can change them.
export function useChecks(kind: ProblemKind | '') {
  const space = useSpaceId()
  const { read } = useSpacePermissions()
  const linked = useByLinkOnly()
  return useInfiniteQuery({
    queryKey: keys.checks(space, kind),
    queryFn: ({ pageParam, signal }): Promise<ChecksResponse> =>
      spaceApi(space).checks({ kind: kind || undefined, cursor: pageParam || undefined }, signal),
    initialPageParam: '',
    getNextPageParam: (last) => last.next || undefined,
    staleTime: 0,
    enabled: space !== '' && read && !linked,
  })
}

// How many problems the space has, for the red dot that says so: the counts the index already keeps, read with the
// first page of the list (one indexed read on the server). Not for those who may not read the space.
export function useProblemCount() {
  const id = useSpaceId()
  const { read } = useSpacePermissions()
  const linked = useByLinkOnly()
  return useQuery({
    queryKey: ['space', id, 'checks', 'count'] as const,
    queryFn: async ({ signal }) => {
      const r = await spaceApi(id).checks({}, signal)
      // Files no page refers to are listed for tidying up, not a problem to be told of.
      return Object.entries(r.counts).reduce(
        (n, [kind, c]) => (kind === 'unreferenced_attachment' ? n : n + (c ?? 0)),
        0,
      )
    },
    staleTime: 60_000,
    enabled: id !== '' && read && !linked,
  })
}

// A fix writes a file: the problems, the pages and the tree all change (a file without an id becomes a page). A 409
// or a 404 says the file is not as it was listed: read the problems again.
export function useFixCheck() {
  const qc = useQueryClient()
  const space = useSpaceId()
  const changed = () =>
    Promise.all([qc.invalidateQueries({ queryKey: ['space', space, 'checks'] }), invalidateListings(qc, space)])
  return useMutation({
    mutationKey: ['space', space],
    mutationFn: (input: FixCheckInput) => spaceApi(space).fixCheck(input),
    onSuccess: changed,
    onError: (e) =>
      e instanceof ApiError && (e.code === 'conflict' || e.code === 'not_found') ? void changed() : undefined,
  })
}

// The files nobody refers to, removed by hand: the lists of the checks and of the removed change, and a removal
// writes files, so the listings and the tree are read again too.
export function useCleanupAttachments() {
  const qc = useQueryClient()
  const space = useSpaceId()
  return useMutation({
    mutationKey: ['space', space],
    mutationFn: (input: CleanupAttachmentsInput) => spaceApi(space).cleanupAttachments(input),
    onSuccess: (_r, input) =>
      input.dryRun
        ? undefined
        : Promise.all([
            qc.invalidateQueries({ queryKey: ['space', space, 'checks'] }),
            qc.invalidateQueries({ queryKey: ['space', space, 'attachments'] }),
          ]),
  })
}

// What a cleanup removed in the last 30 days, newest first; read when the list is opened.
export function useRemovedAttachments(enabled: boolean) {
  const space = useSpaceId()
  const { manage } = useSpacePermissions()
  return useQuery({
    queryKey: ['space', space, 'attachments', 'removed'] as const,
    queryFn: async ({ signal }) => (await spaceApi(space).removedAttachments(signal)).items,
    staleTime: 0,
    gcTime: 0,
    enabled: enabled && space !== '' && manage,
  })
}

// The automatic cleanup of the files nobody refers to: the space's own values and what the layers above say.
export function useAutoCleanup() {
  const space = useSpaceId()
  return useQuery({
    queryKey: ['space', space, 'attachments', 'auto-cleanup'] as const,
    queryFn: ({ signal }) => spaceApi(space).autoCleanup(signal),
    enabled: space !== '',
  })
}

export function usePutAutoCleanup() {
  const qc = useQueryClient()
  const space = useSpaceId()
  const key = ['space', space, 'attachments', 'auto-cleanup'] as const
  return useMutation({
    mutationKey: ['space', space],
    mutationFn: (input: AutoCleanupInput) => spaceApi(space).putAutoCleanup(input),
    onSuccess: (saved: AutoCleanup) => qc.setQueryData(key, saved),
    // A lock or a limit changed meanwhile: what is in force is read again.
    onError: (e) =>
      e instanceof ApiError && e.status === 409 ? void qc.invalidateQueries({ queryKey: key }) : undefined,
  })
}

// Public pages (docs/api.md, "Public pages"): how the space is published, and the public pages it has.
export function useSpaceTraffic() {
  const space = useSpaceId()
  return useQuery({
    queryKey: ['space', space, 'publishing', 'traffic'] as const,
    queryFn: ({ signal }) => spaceApi(space).publishingTraffic(signal),
    staleTime: 30_000,
    enabled: space !== '',
  })
}
export function usePublishing(enabled = true) {
  const space = useSpaceId()
  return useQuery({
    queryKey: ['space', space, 'publishing'] as const,
    queryFn: ({ signal }) => spaceApi(space).publishing('', signal),
    enabled: space !== '' && enabled,
    // A push to GitHub Pages that is due or under way is looked at again until it is done.
    refetchInterval: (q) => {
      const g = q.state.data?.githubPages
      return g && g.state !== 'idle' ? 3000 : false
    },
  })
}

// Whether the space may be public under a name (docs/api.md, "Public pages"); the caller debounces the name. An
// empty name, or one the save would refuse as malformed, is answered by the caller without asking.
export function usePublishNameCheck(name: string, enabled: boolean) {
  const space = useSpaceId()
  return useQuery({
    queryKey: ['space', space, 'publishing', 'name', name] as const,
    queryFn: ({ signal }) => spaceApi(space).publishName(name, signal),
    enabled: space !== '' && enabled && name !== '',
    staleTime: 0,
    gcTime: 30_000,
    retry: false,
  })
}

// The public pages after the first 200: the panel asks for them when the person asks for more.
export function useMorePublishedPages() {
  const space = useSpaceId()
  return useMutation({
    mutationKey: ['space', space],
    mutationFn: (after: string) => spaceApi(space).publishing(after),
  })
}

export function usePutPublishing() {
  const qc = useQueryClient()
  const space = useSpaceId()
  const key = ['space', space, 'publishing'] as const
  return useMutation({
    mutationKey: ['space', space],
    mutationFn: (input: PublishSection) => spaceApi(space).putPublishing(input),
    onSuccess: (saved: Publishing) => {
      qc.setQueryData(key, saved)
      // What marks a page public follows the space's settings.
      void qc.invalidateQueries({ queryKey: ['space', space, 'pages'] })
    },
    onError: (e) =>
      e instanceof ApiError && e.status === 409 ? void qc.invalidateQueries({ queryKey: key }) : undefined,
  })
}

// Pushes the space's pages to GitHub Pages now; the panel reads the state again.
export function usePublishGithubPages() {
  const qc = useQueryClient()
  const space = useSpaceId()
  return useMutation({
    mutationKey: ['space', space],
    mutationFn: () => spaceApi(space).publishGithubPages(),
    onSettled: () => void qc.invalidateQueries({ queryKey: ['space', space, 'publishing'] }),
  })
}

// Makes a page public or not, in a commit by the caller. The page, the lists and the panel are read again.
export function usePublishPage() {
  const qc = useQueryClient()
  const space = useSpaceId()
  return useMutation({
    mutationKey: ['space', space],
    mutationFn: ({ id, ...input }: { id: string; publish: boolean; slug?: string }) =>
      spaceApi(space).publishPage(id, input),
    onSettled: (_r, _e, { id }) => {
      // The share dialog of the page says whether it is on the site and shown there.
      void qc.invalidateQueries({ queryKey: ['space', space, 'pageSharing', id] })
    },
    onSuccess: (_r, { id }) => {
      void qc.invalidateQueries({ queryKey: ['space', space, 'publishing'] })
      void qc.invalidateQueries({ queryKey: keys.page(space, id) })
      void qc.invalidateQueries({ queryKey: ['space', space, 'pages'] })
    },
  })
}

export function useRestoreAttachments() {
  const qc = useQueryClient()
  const space = useSpaceId()
  const changed = () =>
    Promise.all([
      qc.invalidateQueries({ queryKey: ['space', space, 'checks'] }),
      qc.invalidateQueries({ queryKey: ['space', space, 'attachments'] }),
    ])
  return useMutation({
    mutationKey: ['space', space],
    mutationFn: (paths: string[]) => spaceApi(space).restoreAttachments(paths),
    onSuccess: changed,
    // A 409 says a file is there again, a 404 that one is not offered any more: read the list again.
    onError: (e) =>
      e instanceof ApiError && (e.code === 'exists' || e.code === 'not_found') ? void changed() : undefined,
  })
}

// --- the notification center -------------------------------------------------------------

// How often the bell asks while the window is in front: one indexed count on the server (and the problems of the open
// spaces, which the server keeps for a few seconds), so a minute is cheap for everyone who has the app open.
export const UNREAD_POLL_MS = 60_000

// The number on the bell (up to 100). Not asked in the background; asked again when the person comes back.
export function useUnreadCount(enabled = true) {
  return useQuery({
    queryKey: keys.unread,
    queryFn: async ({ signal, client }) => {
      const r = await api.unreadNotifications(signal)
      client.setQueryData(keys.bars, r.bars ?? [])
      return r.count
    },
    enabled,
    staleTime: 30_000,
    refetchInterval: UNREAD_POLL_MS,
    // A browser notice is for when nobody is looking, so the person who asked for them is asked about in the background too.
    refetchIntervalInBackground: browserNotifyOn(),
    refetchOnWindowFocus: 'always',
  })
}

// The list, a cursor page at a time, newest first (the problems of the spaces on the first page). `kind` '' is all.
// The announcement bars the server last answered with (the poll of useUnreadCount brings them).
export function useBars(): AnnouncementBar[] {
  return useQuery<AnnouncementBar[]>({ queryKey: keys.bars, queryFn: skipToken }).data ?? NO_BARS
}
const NO_BARS: AnnouncementBar[] = []

export function useNotificationList(kind: string, unread: boolean, limit = 20, enabled = true) {
  return useInfiniteQuery({
    queryKey: [...keys.notifications(kind, unread), limit],
    queryFn: ({ pageParam, signal }): Promise<NotificationList> =>
      api.notifications({ kind: kind || undefined, unread, cursor: pageParam || undefined, limit }, signal),
    initialPageParam: '',
    getNextPageParam: (last) => last.next || undefined,
    staleTime: 0,
    enabled,
    // Another filter keeps what is there until its own answer comes.
    placeholderData: keepPreviousData,
  })
}

// A mark changes what the bell says and every list: the count is set from the answer, the lists are read again.
function useNotificationMarks<V>(call: (v: V) => Promise<{ unread: number }>) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: call,
    onSuccess: (r) => {
      qc.setQueryData(keys.unread, r.unread)
      void qc.invalidateQueries({ queryKey: ['notifications', 'list'] })
    },
  })
}
export const useMarkNotificationsRead = () => useNotificationMarks((ids: string[]) => api.markNotificationsRead(ids))
export const useMarkAllNotificationsRead = () =>
  useNotificationMarks((kind: string | undefined) => api.markAllNotificationsRead(kind))

// --- sharing (docs/api.md, "Sharing: a space open to its organization") ----------------------------------------------

export function useSharing(space: string, enabled = true) {
  return useQuery({
    queryKey: keys.sharing(space),
    queryFn: ({ signal }) => api.sharing(space, signal),
    enabled: enabled && space !== '',
    staleTime: 10_000,
  })
}

export function useSetSharing(space: string) {
  const qc = useQueryClient()
  // What a change of the access changes elsewhere: the marks of the lists, the members' line, the list of open spaces.
  const changed = () => {
    void qc.invalidateQueries({ queryKey: keys.spaces })
    void qc.invalidateQueries({ queryKey: keys.openSpaces })
    void qc.invalidateQueries({ queryKey: keys.openedSpace(space) })
    void qc.invalidateQueries({ queryKey: keys.members(space) })
  }
  return useMutation({
    mutationFn: (general: GeneralAccess) => api.setSharing(space, general),
    onSuccess: (v) => {
      qc.setQueryData(keys.sharing(space), v)
      changed()
    },
    // A limit that came in between is in the refusal; anything else is read again.
    onError: (e) => {
      const current = e instanceof ApiError ? (e.body as { current?: SpaceSharing } | undefined)?.current : undefined
      if (current) qc.setQueryData(keys.sharing(space), current)
      else void qc.invalidateQueries({ queryKey: keys.sharing(space) })
    },
  })
}

// The link of a whole space: its end date, replacing it, and who opened it (as a page's, api/pageSharing).
const spaceOpenersKey = (space: string) => ['space', space, 'openers'] as const

function useSpaceLinkChange<V>(space: string, call: (v: V) => Promise<SpaceSharing>) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: call,
    onSuccess: (v) => qc.setQueryData(keys.sharing(space), v),
    onError: () => void qc.invalidateQueries({ queryKey: keys.sharing(space) }),
  })
}
export const useSetSpaceLinkEnds = (space: string) =>
  useSpaceLinkChange(space, (ends: string | null) => api.setSpaceLinkEnds(space, ends))
export function useRenewSpaceLink(space: string) {
  const qc = useQueryClient()
  return useSpaceLinkChange(space, async () => {
    const v = await api.renewSpaceLink(space)
    // Who came by the old link is out of the list.
    void qc.invalidateQueries({ queryKey: spaceOpenersKey(space) })
    return v
  })
}
export function useSpaceOpeners(space: string) {
  return useInfiniteQuery({
    queryKey: spaceOpenersKey(space),
    initialPageParam: '',
    queryFn: ({ pageParam, signal }) => api.spaceOpeners(space, pageParam, signal),
    getNextPageParam: (last) => last.next || undefined,
  })
}
export function useBlockSpaceOpener(space: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ user, block }: { user: string; block: boolean }) =>
      block ? api.blockSpaceOpener(space, user) : api.unblockSpaceOpener(space, user),
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: spaceOpenersKey(space) })
      void qc.invalidateQueries({ queryKey: keys.sharing(space) })
    },
  })
}

export function useOpenSpaces(q: string, enabled = true) {
  return useInfiniteQuery({
    queryKey: [...keys.openSpaces, q],
    initialPageParam: '',
    queryFn: ({ pageParam, signal }) => api.openSpaces({ q: q || undefined, cursor: pageParam || undefined }, signal),
    getNextPageParam: (last) => last.next || undefined,
    // The words typed change the list in place.
    placeholderData: keepPreviousData,
    enabled,
    staleTime: 10_000,
  })
}

// Adds an open space to the person's list, or takes it out.
export function useAddSpace() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ id, add }: { id: string; add: boolean }) => (add ? api.addSpace(id) : api.unaddSpace(id)),
    // A space being looked at keeps what is known of it while the list is read again: the page stays where it is.
    onMutate: ({ id, add }) => {
      const listed = qc.getQueryData<{ spaces: SpaceInfo[] }>(keys.spaces)?.spaces.find((s) => s.id === id)
      if (!add && listed) qc.setQueryData(keys.openedSpace(id), { ...listed, added: false, pinned: false })
    },
    // Both lists are read before it is done: a row of the open ones draws from the two.
    onSettled: async (_none, _error, { id }) => {
      await Promise.all([
        qc.invalidateQueries({ queryKey: keys.spaces }),
        qc.invalidateQueries({ queryKey: keys.openSpaces }),
      ])
      void qc.invalidateQueries({ queryKey: keys.openedSpace(id) })
    },
  })
}
