// Typed functions for every endpoint of docs/api.md.

import { lang, rememberDefaultLanguage, t } from '@/i18n'
import { apiErrorText, type ErrorParams } from '@/i18n/apiErrors'
import { pick } from '@/i18n/current'
import { featureName } from '@/i18n/featureNames'
import { noteAnswer } from '@/lib/appTooOld'
import { formatBytes } from '@/lib/bytes'
import { momentText, shortDate } from '@/lib/time'
import { forgetLastAccount } from '@/lib/lastAccount'
import { scopeHeaderFor, scopeOfRequest } from '@/lib/adminScope'
import { CLIENT_HEADER, clientHeader, versionSettled } from '@/lib/clientInfo'
import { lastingStorage } from '@/lib/lastingStorage'
import { isLeaving, nobodyIsIn, somebodyIsIn } from '@/lib/leftBehind'
import { endBrowserPush, pushBelongsTo } from '@/lib/pushSubscription'
import { viewAsHeaders, viewAsId } from '@/lib/viewAs'
import { filesFirst, filesGone, noteFileOfPage } from '@/lib/filesShown'
import { inFolder, noteSince, placeOf, sinceOf, takenNow, type Change } from '@/lib/sinceDevice'
import { dropDeleted, noteFiled, withOwnTexts } from '@/lib/ownTexts'
import { noteRestoring } from '@/lib/restoring'
import {
  askedOfDevice,
  syncedAt,
  isHere,
  noteSidesKnown,
  noteDeviceWrite,
  noteOfDevice,
  isKept,
  keepsAnswersOf,
  noteServerDraft,
  noteServerWrite,
  isOfDevice,
  sidesKnown,
  whenTurned,
  sideOf,
  spacesHere,
  whenSidesKnown,
  mayHaveAnswersOf,
  pagesChanged,
} from '@/lib/deviceSides'
import {
  beginSignIn,
  beginsSignIn,
  inDevicePlace,
  onAccountChanged,
  renewSession,
  renewsSession,
  signOutByShell,
  keepsSpaces,
  type LeaveChanges,
  signsOutByShell,
  type AccountAnswer,
} from '@/lib/shell'
import {
  actingPersonId,
  adoptCurrentPersonId,
  currentPersonId,
  personOfRequest,
  setShownWhileUnknown,
} from '@/lib/currentPerson'
import { currentTenantId, keepMadeFor, runInTenant, tenantHeaderFor, tenantOfRequest } from '@/lib/currentTenant'
import { tcn } from '@/i18n/connection'
import { tk } from '@/i18n/kept'

import { holdWork, connection, exchange, Lost, REQUEST_NUMBER_HEADER, waitOf, type Answer } from './exchange'
import { byItself, kindOf, limits, sentAgain, type Kind, type Method } from './limits'
import { fileToDevice } from './deviceFiles'
import { typeWords } from '@/lib/typeWords'
import { DEVICE_BASE, toDevice } from './engine'
import { randomId, REQUEST_HEADER, writeIds, type WriteId } from './writeIds'

import { ENDED_REASONS } from './types'
import type { AnnouncementBar } from './announcementTypes'
import type {
  Avatar,
  ExportFormat,
  ExportPlan,
  ExportScope,
  MyExport,
  MyExportList,
  SpaceIcon,
  StorageMode,
  StorageMoveAnswer,
  Job,
  SignInAnswer,
  EmailCodeRouted,
  EmailCodeSent,
  EmailCodeFinishAnswer,
  EmailSignupInput,
  EmailSignupAnswer,
  RegisterInfo,
  JoinStatus,
  RegisterConfirmAnswer,
  RegisterInput,
  MySettings,
  EffectiveMemberList,
  GroupMember,
  GroupRef,
  AddressInvite,
  MembersResponse,
  AccountInfo,
  AccountSession,
  AccountUsage,
  UsageSpaces,
  AdminSpace,
  ApiToken,
  ConsentDecision,
  ConsentInfo,
  CreatedToken,
  Grant,
  TokenAccess,
  BacklinkList,
  DailyAnswer,
  DailyOptionChoice,
  DailyPrefs,
  DailySpaceSource,
  DailySettings,
  FavoriteList,
  FavoriteRef,
  CreatePageInput,
  CommittedDraft,
  DraftInput,
  DraftReceipt,
  BatchPagesInput,
  BatchAnswer,
  AssetsPlace,
  AttachmentsChoice,
  AssetsRemote,
  ConnectAnswer,
  ConnectAssetsInput,
  ConnectRemoteInput,
  MissingAttachmentList,
  AuthProviders,
  DiscoveredSSO,
  Link,
  CaptchaAnswer,
  CaptchaChallenge,
  CaptchaContext,
  ConnectionOwner,
  ConnectionRepo,
  CursorPage,
  NewSync,
  Provider,
  RemoteHost,
  EndedReason,
  ErrorCode,
  DropExpiryDays,
  DropInput,
  ReportInput,
  ReportSent,
  Todo,
  TodoChange,
  TodoCreate,
  TodoList,
  TodoPageAnswer,
  TodoPut,
  TodoState,
  DropItem,
  DropList,
  DropMoved,
  FeedbackInput,
  FeedbackUpload,
  Passkey,
  PasskeyCeremony,
  ReverifyMethod,
  ReverifyOffer,
  ReverifyPurpose,
  ReverifyState,
  ProviderIntent,
  ProviderKind,
  ReasonCode,
  HistoryList,
  ImportReport,
  InviteCheck,
  InviteCodeAnswer,
  ListParams,
  Member,
  MetaResponse,
  Page,
  PageDraft,
  PageHeadingList,
  PageLinkList,
  PageList,
  SearchAll,
  FolderPins,
  ChecksParams,
  ChecksResponse,
  FixCheckInput,
  AutoCleanup,
  AutoCleanupInput,
  GithubPagesState,
  PublishPageResult,
  Publishing,
  PublishSiteTraffic,
  PublishNameCheck,
  PublishSection,
  CleanupAttachmentsInput,
  CleanupAttachmentsResult,
  RemovedAttachment,
  AttachmentFile,
  NotificationList,
  NotificationsParams,
  PrefsAnswer,
  PageTemplate,
  PutTemplateInput,
  TemplateDefaults,
  TemplatesResponse,
  PatchPropsInput,
  PageVersion,
  Remote,
  RemoteKey,
  SavePageInput,
  SessionInfo,
  OpenSpaceList,
  GeneralAccess,
  GuestTextsOfPage,
  GuestTextsOfSpace,
  PageGuests,
  SpaceSharing,
  OpenedLink,
  PageOpeners,
  PageSharing,
  PageSharingChange,
  SharedList,
  SharedPage,
  SharedPageState,
  SharedRedirect,
  SharedDraftInput,
  SharedInvited,
  FoundPerson,
  PageLevel,
  PersonToAdd,
  SpaceInfo,
  SpaceMove,
  RoleRef,
  SpaceRoleChoice,
  Appearance,
  FolderStyle,
  IconColor,
  SourceCount,
  TagColor,
  TagDeleteResult,
  TagRenameResult,
  TagsResponse,
  TypeInput,
  PageType,
  FieldRename,
  TypesResponse,
  FolderBinding,
  GroupsParams,
  GroupsResponse,
  PutViewsInput,
  ViewList,
  ViewScope,
  TreeResponse,
  UploadedAsset,
  User,
} from './types'
import type { InvitedAnswer } from './peopleTypes'
import { inPlace, notePlace } from '@/lib/place'

// Where the client asks. A phone's local place has no server: everything it asks for, files and exports with it, is its
// engine's (docs/api.md, "A phone without an account"). The place is fixed for the life of a page.
export const API_BASE = inDevicePlace() ? DEVICE_BASE : '/api'
/** An address as the local engine names one in an answer (a picture's), as this page asks for it. */
export const ownAddress = (url: string): string =>
  API_BASE === DEVICE_BASE && url.startsWith('/api/') ? `${DEVICE_BASE}${url.slice('/api'.length)}` : url
// Single-user mode has exactly one space, with this id.
export const DEFAULT_SPACE = 'default'

// The codes the daily-text endpoints put in `error` (with what they are about next to it).
const DAILY_CODES = new Set([
  'bad_language',
  'api_not_found',
  'builtin',
  'header_reenter',
  'header_missing',
  'not_json',
  'too_large',
  'path_error',
  'path_reveals_secret',
  'link_uses_header',
  'skip_too_large',
])
const reasonOf = (b: { error: string; header?: unknown; field?: unknown }): ReasonCode => ({
  code: b.error,
  ...(typeof b.header === 'string' ? { header: b.header } : {}),
  ...(typeof b.field === 'string' ? { field: b.field } : {}),
})

// The `reason` of a 401: one of the four, or nothing.
const endedReasonOf = (v: unknown): EndedReason | undefined => ENDED_REASONS.find((r) => r === v)

// A newer version of the app made what was asked for: only an update opens it, so nothing offers another try.
export const isNewer = (e: unknown): boolean => e instanceof ApiError && e.code === 'newer'

export class ApiError extends Error {
  readonly status: number
  readonly code: ErrorCode
  // Present on a 409 conflict: the page as the server has it now.
  readonly current?: Page
  // On a draft 409: the caller's draft as the server has it, or null when there
  // is none. Undefined when the answer did not carry one.
  readonly draft?: PageDraft | null
  // Present on 429: seconds the server asks us to wait.
  readonly retryAfter?: number
  // The organization the request that failed was made for (lib/currentTenant), null for none: what a refusal says is
  // about that organization only. Set by request().
  madeFor?: string | null
  // No answer of the server's came (code `network`, status 0): a `read`; a write that was `notSent`, so nothing was
  // changed; or one of which it is `unknown` whether it was made.
  lost?: 'read' | 'notSent' | 'unknown'
  // With `lost`: a 5xx did come back, from something that is not the server or does not say it is, while PetalBook still
  // answered. What is told of it is that something failed, not that there is no network. Or 426: the server does not talk
  // to an app that is so old (lib/appTooOld).
  answered?: number
  // The seconds of the answer's Retry-After, whatever its status.
  waits?: number
  // Where what a write made is (the Location of the answer).
  location?: string
  // Of a sign-out that the app refused: it has something that was not sent.
  unsent?: boolean
  // Of a sign-out the app did not do: the code it gave (`failed`, `canceled`: the person closed its save window).
  refused?: string
  // The server's number for the request that was refused, and when the answer came (components/common, "Copy details").
  request?: string
  at?: number
  // The stable reason a daily-text refusal carries next to `error`, with what it is about; absent otherwise.
  readonly reason?: ReasonCode
  // The parsed answer, when it had a body: some refusals carry more than a code (the daily trial's `result`).
  readonly body?: unknown
  // What the server said, in its own words (English, for API users). `message` is the text for people, in the language
  // of the page, chosen by `code`; it is this only when the client has no text for the code.
  readonly serverMessage?: string
  constructor(
    status: number,
    code: ErrorCode,
    message: string,
    current?: Page,
    retryAfter?: number,
    draft?: PageDraft | null,
    reason?: ReasonCode,
    body?: unknown,
    serverMessage?: string,
  ) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.code = code
    this.current = current
    this.retryAfter = retryAfter
    this.draft = draft
    this.reason = reason
    this.body = body
    this.serverMessage = serverMessage
  }
}

const str = (v: unknown): string | undefined => (typeof v === 'string' && v ? v : undefined)
const count = (v: unknown): string | undefined => (typeof v === 'number' && Number.isFinite(v) ? String(v) : undefined)

// What an error answer is about, written for people: the fields the server puts next to `error` (docs/api.md), and
// Retry-After as a wait.
export function errorParams(code: string, body: unknown, retryAfter: number | undefined): ErrorParams {
  const b = (body ?? {}) as Record<string, unknown>
  const bytes = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? formatBytes(v) : undefined)
  const size = code === 'file_too_large'
  // The bytes of a quota are a size; its pages and spaces are a count.
  const quotaBytes = code === 'quota_exceeded' && b.quota === 'bytes'
  // An image is refused over 1 MB or over 40 million pixels (`reason`): only the first limit is a size to show.
  const limit =
    code === 'image_too_large'
      ? b.reason === 'pixels'
        ? undefined
        : bytes(b.limit)
      : size || quotaBytes || code === 'attachments_too_large'
        ? bytes(b.limit)
        : count(b.limit)
  // The old attachment repository is gone (`files` and `bytes`, what the server has no copy of); the refusal of a
  // move between organizations names `spaces` too.
  const gone = code === 'attachments_unreachable' && b.spaces === undefined && typeof b.files === 'number'
  return {
    limit,
    used: quotaBytes ? bytes(b.used) : count(b.used),
    size: bytes(gone ? b.bytes : b.size),
    name: str(b.name),
    type: typeof b.type === 'string' ? b.type : undefined,
    types: Array.isArray(b.allowed) ? typeWords(b.allowed.filter((x) => typeof x === 'string')) : undefined,
    provider: str(b.provider),
    host: str(b.host),
    permission: str(b.permission),
    header: str(b.header),
    field: str(b.field),
    words: Array.isArray(b.words)
      ? str(b.words.join(pick({ 'en-US': ', ', 'zh-CN': '、', 'zh-TW': '、' })))
      : undefined,
    quota: str(b.quota),
    scope: str(b.scope),
    feature: featureName(str(b.feature)),
    max: count((b.current as Record<string, unknown> | undefined)?.max),
    spaces: count(b.spaces),
    accounts: count(b.accounts),
    action: str(b.action),
    notified: b.notified === true ? '1' : undefined,
    wait: retryAfter ? t.auth.wait(retryAfter) : undefined,
    eta: code === 'restoring' ? count(b.eta) : undefined,
    date: str(b.nextAt) ? shortDate(new Date(str(b.nextAt)!)) : undefined,
    when: str(b.retryAt) ? momentText(str(b.retryAt)!) : undefined,
    reason: str(b.reason),
    about: str(b.about),
    count: count(gone ? b.files : b.count),
    replaced: b.replaced === true ? '1' : undefined,
    inHistory:
      Array.isArray(b.files) && b.files.some((f) => (f as { inHistory?: unknown } | null)?.inHistory === true)
        ? '1'
        : undefined,
  }
}

// The server's number of a request: the header of its answer, else the field of an error's body.
function requestNumberOf(headers: Headers, body: unknown): string | undefined {
  const v = headers.get(REQUEST_NUMBER_HEADER) ?? (body as { request?: unknown } | null)?.request
  return typeof v === 'string' && /^[0-9A-Za-z-]{1,40}$/.test(v) ? v : undefined
}

// Who is signed in, as far as this tab has seen (kept in lib/currentPerson).
export const currentUserId = () => currentPersonId()
// Who was signed in last, also through a sign-out: what the tab still holds of them is not the next person's.
let lastUser: string | null = null
const nextPersonListeners = new Set<() => void>()
export function onNextPerson(fn: () => void): () => void {
  nextPersonListeners.add(fn)
  return () => void nextPersonListeners.delete(fn)
}
// Counts what this tab learned of who is signed in: an answer asked for before the last of it is out of date.
let learned = 0
// `sure`: the server said so.
export function rememberUser(id: string | null, sure = true) {
  learned++
  // (Before anything is written for them.)
  if (id !== null && sure) somebodyIsIn(id)
  adoptCurrentPersonId(id)
  if (id !== null && viewAsId() === null) {
    const next = lastUser !== null && lastUser !== id
    lastUser = id
    if (next) nextPersonListeners.forEach((fn) => fn())
  }
  writeMarker(id ?? '')
}
// Forgets whom this tab has seen, and says nothing to the other tabs: a view as a person that is left was the only
// place that person was signed in, and what the tab asks next is its own person's again.
export function forgetUser() {
  adoptCurrentPersonId(null)
}

// --- another person in another tab -----------------------------------------------------------
//
// The cookie is the browser's, so a sign-in in one tab changes whom every other tab's requests are made as. The tab that
// learns who is signed in leaves the id here for the others ('' after a sign-out). It is only a hint: a tab that reads
// another name asks the server, whose session decides. A tab that views the app as a person neither writes nor looks.
const PERSON_KEY = 'pb.signedIn'

function writeMarker(id: string) {
  if (viewAsId() !== null) return
  try {
    lastingStorage()?.setItem(PERSON_KEY, id)
  } catch {
    // Without storage a tab reads the session each time it becomes visible (watchPerson). A full one still lets the
    // old name be taken out, which would else stand for good (removing needs no room).
    try {
      lastingStorage()?.removeItem(PERSON_KEY)
    } catch {
      // No storage at all.
    }
  }
}

// null: nothing is said (no marker, or no storage). undefined: storage cannot be read.
function readMarker(): string | null | undefined {
  try {
    return localStorage.getItem(PERSON_KEY)
  } catch {
    return undefined
  }
}

/** Who is signed in here, as far as this device was told: '' after a sign-out, null or undefined where it does not say. */
export const signedInMark = readMarker

// Whether the person on the screen is from a kept session, which the server has not confirmed yet.
let adopted = false
/** The app begins as the person of a session that was kept (lib/lastAnswers), as if the server had just given it. */
export function adoptSession(s: SessionInfo) {
  notePlace(s)
  accountsServer = s.mode === 'accounts'
  markSignedIn()
  rememberUser(s.user?.id ?? null, false)
  adopted = s.user !== null
}

const namesAnother = () => {
  const known = currentPersonId()
  if (known === null || viewAsId() !== null) return false
  const marker = readMarker()
  return typeof marker === 'string' && marker !== known
}

// One check at a time, for all who wait for it. A look that comes during one (`asked`) has another round run when the
// answer may be from before what it saw.
let checking: Promise<void> | null = null
let asked = false
function checkPerson(): Promise<void> {
  checking ??= (async () => {
    do {
      asked = false
      // Read for no organization: the next person may be none of the one this tab is in, which is a 404.
      const before = learned
      const s = await api.session(undefined, { tenant: null }).catch((e: unknown) => {
        // An app whose shell signs out does so without a connection too (docs/design/apps.md, section 7.2): another window
        // did, and nobody is left to ask the server for.
        if (signsOutByShell() && readMarker() === '') return { user: null }
        throw e
      })
      if (!s.user && learned === before) markSignedOut(undefined)
    } while (asked && !signedOut && (readMarker() === undefined || namesAnother()))
  })().finally(() => {
    checking = null
    asked = false
  })
  return checking
}
function checkAgain() {
  asked = true
  void checkPerson().catch(() => undefined)
}

// After a sign-out whose answer never came: whether the person is signed in still is asked once, and again only while
// that cannot be told. Until then the note of the sign-out (lib/leftBehind) would act on whatever ends the session.
const ASK_AGAIN_MS = 30_000
export async function settleSignOut(): Promise<void> {
  // (A check on its way may have been asked before the sign-out.)
  await checking?.catch(() => undefined)
  if (!isLeaving() || signedOut) return
  await checkPerson().catch(() => {
    const again = () => {
      off()
      clearTimeout(timer)
      void settleSignOut()
    }
    const off = connection.onBack(again)
    const timer = setTimeout(again, ASK_AGAIN_MS)
  })
}

type OtherPersonListener = (session: SessionInfo) => void
const otherPersonListeners = new Set<OtherPersonListener>()
// The session is another person's than the one this tab showed: the app starts over for them.
export function onOtherPerson(fn: OtherPersonListener): () => void {
  otherPersonListeners.add(fn)
  return () => void otherPersonListeners.delete(fn)
}

function personChanged(session: SessionInfo & { user: User }) {
  // First what is typed is put away as the person's it was: nothing is sent while the session is gone.
  markSignedOut(undefined)
  rememberUser(session.user.id)
  markSignedIn()
  otherPersonListeners.forEach((fn) => fn(session))
}

// Puts right a tab that shows one person while it knows of another, or of nobody: what it shows asks in the name of the
// first, every such request is refused here, and no answer would ever tell. A page brought back by the browser's Back
// after a sign-out that left it is one. `shown`: whom the app shows. A request made in that state waits for the session
// to be read, one read for all of them.
let shownPerson: () => string | null = () => null
export function watchShownPerson(shown: () => string | null): () => void {
  shownPerson = shown
  return () => void (shownPerson = () => null)
}
const apart = () => !signedOut && viewAsId() === null && shownPerson() !== null && shownPerson() !== currentPersonId()
setShownWhileUnknown(() => (apart() ? shownPerson() : null))
let puttingRight: Promise<void> | null = null
// Fails when the session cannot be read; the next request asks again.
function putRight(): Promise<void> {
  if (!apart()) return Promise.resolve()
  puttingRight ??= (async () => {
    const before = learned
    const { user, ...s } = await api.session(undefined, { tenant: null })
    if (user) {
      if (shownPerson() !== null && shownPerson() !== user.id && currentPersonId() === user.id)
        personChanged({ ...s, user })
    } else if (learned === before && apart()) markSignedOut(undefined)
  })().finally(() => {
    puttingRight = null
  })
  return puttingRight
}

// Looks for another person when another tab says one signed in, and when this tab is looked at again (a frozen or
// restored tab misses the event).
export function watchPerson(): () => void {
  const look = () => {
    if (!signedOut && namesAnother()) checkAgain()
  }
  const onStorage = (e: StorageEvent) => {
    if (e.key === PERSON_KEY) look()
  }
  const onVisible = () => {
    if (document.visibilityState !== 'visible') return
    if (readMarker() !== undefined) look()
    else if (currentPersonId() !== null && !signedOut && viewAsId() === null) checkAgain()
  }
  window.addEventListener('storage', onStorage)
  document.addEventListener('visibilitychange', onVisible)
  return () => {
    window.removeEventListener('storage', onStorage)
    document.removeEventListener('visibilitychange', onVisible)
  }
}

// For the sign-in form, which shows nobody: the person may sign in in another tab. The session is read once when
// another tab says someone did, and when this tab is looked at again (unless it says nobody is), and `then` is given
// a session that has a person. One read at a time; what is returned stops the watching and calls off a read.
export function watchSignedIn(then: (session: SessionInfo) => void): () => void {
  const ctl = new AbortController()
  let reading = false
  const read = () => {
    if (reading) return
    reading = true
    api
      .session(ctl.signal, { tenant: null })
      .then(
        (s) => {
          if (s.user && !ctl.signal.aborted) then(s)
        },
        () => undefined,
      )
      .finally(() => {
        reading = false
      })
  }
  const onStorage = (e: StorageEvent) => {
    if (e.key === PERSON_KEY && readMarker()) read()
  }
  const onVisible = () => {
    if (document.visibilityState === 'visible' && readMarker() !== '') read()
  }
  window.addEventListener('storage', onStorage)
  document.addEventListener('visibilitychange', onVisible)
  return () => {
    window.removeEventListener('storage', onStorage)
    document.removeEventListener('visibilitychange', onVisible)
    ctl.abort()
  }
}

// Tells the server the language the person chose, when someone is signed in (docs/api.md, "The account's language").
// A server that does not know it, or refuses, changes nothing: the browser's choice is the one in effect.
let accountsServer = true
export const saveAccountLanguage = (tag: string): Promise<unknown> =>
  currentPersonId() !== null && accountsServer && !signedOut ? api.updateAccount({ lang: tag }) : Promise.resolve()

// 403 `forbidden` normally means the server will not talk to this page's
// address (its allowed origins do not include it). The generic message would
// send people looking for a save bug, so say what is wrong and show where we are.
export function forbiddenMessage(origin: string): string {
  return t.errors.forbidden(origin)
}

type ForbiddenListener = (message: string) => void
const forbiddenListeners = new Set<ForbiddenListener>()
// The app registers one to show a persistent notice, whichever request hit it.
export function onForbidden(fn: ForbiddenListener): () => void {
  forbiddenListeners.add(fn)
  return () => void forbiddenListeners.delete(fn)
}

// --- being signed out --------------------------------------------------------
//
// The first 401 on any request other than the sign-in ones tells the app once
// that the session is gone. From then until someone signs in again, requests
// that need a session fail on the spot with the same error instead of going to
// the server: several queries failing together make one redirect, not a storm,
// and an editor that leaves in the meantime does not hammer the server with
// saves that cannot work. Nothing here touches local drafts.

// `reason` is why, as the 401 said it; none when it said nothing (see `markSignedOut`).
type SignedOutListener = (reason: EndedReason | undefined) => void
const signedOutListeners = new Set<SignedOutListener>()
export function onSignedOut(fn: SignedOutListener): () => void {
  signedOutListeners.add(fn)
  return () => void signedOutListeners.delete(fn)
}
let signedOut = false
export const isSignedOut = () => signedOut
// Called when a sign-in succeeded or the session shows a user.
export function markSignedIn() {
  signedOut = false
}
// `reason` is the one the 401 carried. None given means the server keeps no record of the cookie (signed out on
// purpose elsewhere, a deleted account, a record past its 30 days): no reason is made up, and the sign-in page is the
// plain one.
function markSignedOut(reason: EndedReason | undefined) {
  if (signedOut) return
  signedOut = true
  // Before the editors store what they have, and after everything has let go.
  nobodyIsIn()
  signedOutListeners.forEach((fn) => fn(reason))
  nobodyIsIn()
  // A session that ended takes this browser's subscription with it: another person may be next.
  void endBrowserPush()
}

// --- a session held until a passkey is registered ---------------------------------------
//
// While `GET /api/session` has `hold: "passkey"` every other request answers 403
// `passkey_required`. The app learns of it once, from whichever request hit it, and
// shows the passkey page (a hold that began after the session was read).

// A request refused because the organization it acts in asks more of the session than it has proved (the answer
// names the organization): the session is fine, and the app shows that organization's verification step.
type GateListener = (tenant: string) => void
const gateListeners = new Set<GateListener>()
export function onTenantGate(fn: GateListener): () => void {
  gateListeners.add(fn)
  return () => void gateListeners.delete(fn)
}
const GATE_CODES = ['tenant_sso_required', 'passkey_required', 'session_expired_for_tenant', 'tenant_disabled']

// --- terms the person has to agree to again ---------------------------------------------
//
// When a layer's terms version changes, every request in that context answers 403 `terms_required` with the layer and
// the version (docs/api.md, "Agreeing again to changed terms"). The app learns of it once, from whichever request hit
// it, and shows the terms page in place of the screen; agreeing (or the terms changing again) updates it.
export interface TermsNeeded {
  // `site`, or the id of the organization whose terms they are.
  layer: string
  termsUrl: string
  privacyUrl: string
  version: string
}
let termsNeeded: TermsNeeded | null = null
const termsListeners = new Set<() => void>()
export function getTermsNeeded(): TermsNeeded | null {
  return termsNeeded
}
export function setTermsNeeded(next: TermsNeeded | null) {
  const same =
    next === termsNeeded ||
    (next !== null &&
      termsNeeded !== null &&
      next.layer === termsNeeded.layer &&
      next.version === termsNeeded.version &&
      next.termsUrl === termsNeeded.termsUrl &&
      next.privacyUrl === termsNeeded.privacyUrl)
  if (same) return
  termsNeeded = next
  termsListeners.forEach((fn) => fn())
}
export function onTermsNeeded(fn: () => void): () => void {
  termsListeners.add(fn)
  return () => void termsListeners.delete(fn)
}
export const termsNeededOf = (json: unknown): TermsNeeded | null => {
  const b = (json ?? {}) as Record<string, unknown>
  if (typeof b.layer !== 'string' || b.layer === '' || typeof b.version !== 'string') return null
  return {
    layer: b.layer,
    version: b.version,
    termsUrl: typeof b.termsUrl === 'string' ? b.termsUrl : '',
    privacyUrl: typeof b.privacyUrl === 'string' ? b.privacyUrl : '',
  }
}

type HoldListener = (hold: 'passkey' | 'password') => void
const holdListeners = new Set<HoldListener>()
export function onHold(fn: HoldListener): () => void {
  holdListeners.add(fn)
  return () => void holdListeners.delete(fn)
}

// --- the session of an app's page ---------------------------------------------------------------
//
// The app holds the credential and the page a session made from it, which ends sooner (docs/api.md, "The sign-in of an
// app"). A request that finds it ended has the app make another, once for all who wait, and is made again. Only the
// app's word that its own sign-in is over signs the person out.
let renewing: Promise<AccountAnswer> | null = null
// Counts them: a refusal of a request that was sent before the last of them says nothing of the session there is now.
let renewals = 0
function renewed(since = renewals): Promise<AccountAnswer> {
  if (since !== renewals) return Promise.resolve('ok')
  renewing ??= renewSession()
    .then((answer) => {
      if (answer === 'ok') renewals++
      return answer
    })
    .finally(() => (renewing = null))
  return renewing
}
// A refusal of the session, in an app that can make another.
class SessionGone extends Error {
  readonly refusal: ApiError
  readonly reason: EndedReason | undefined
  constructor(refusal: ApiError, reason: EndedReason | undefined) {
    super(refusal.message)
    this.refusal = refusal
    this.reason = reason
  }
}
// What makes a session. In an app it is one of a sign-in the app began, so that it can become the app's.
const MAKES_SESSION =
  /^\/(login|setup|register\/confirm|invites\/accept|auth\/(passkey\/finish|email\/(finish|signup)))$/

// The app is another person's now, or nobody's: the session says whose.
export function watchAccount(): () => void {
  return (
    onAccountChanged((user) => {
      if (!signedOut && currentPersonId() !== null && user !== currentPersonId()) checkAgain()
    }) ?? (() => undefined)
  )
}

// Paths where a 401 is an answer to the request itself (wrong password, a
// passkey not accepted at an organization's verification), not a lost session.
const SIGN_IN_PATHS =
  /^\/(login|logout|setup|session|session\/verify\/passkey\/(begin|finish)|meta|captcha|invites\/(check|accept|code\/(begin|finish))|register(\/(confirm|request(\/withdraw)?))?|password\/(forgot|reset(\/check)?)|email\/confirm|auth\/(discover|providers|passkey\/(begin|finish)|email\/(begin|finish|signup)|oidc\/start|(oidc|saml|github)\/[^/]+\/start))$/
// Paths where 403 is an answer about the request itself (a wrong setup token,
// a wrong current password, a member asking for admin things), not a refused
// origin. Page and space endpoints have no such 403: a space of someone else
// is a 404.
// The remote endpoints answer 403 for a host the administrator did not allow.
// The administration answers the same way. (403 `forbidden` with `reason: "outranked"`, a role the caller may not give
// in a space, is told apart by its reason wherever it comes from: it is never the refused origin.)
// A member whose role lacks the permission a route needs gets 403 `no_permission`
// from any space endpoint: its own code, so it is never taken for a refused origin
// and no path has to be listed for it. What is listed here answers `forbidden` for
// reasons of its own (the limit on spaces, a host that is not allowed, favorites of a space the
// administrator is not a member of).
const USER_LEVEL_403 =
  /^\/(setup|account(\/.*)?|users(\/.*)?|invites(\/.*)?|admin(\/.*)?)$|^\/spaces(\/[^/]+\/(remote|favorites)(\/.*)?)?$/

// --- a remote that cannot be reached ---------------------------------------------
//
// A space that follows a remote answers every write with 503 `unavailable`
// while the remote is out of reach or paused. The app learns of it once, from
// whichever request hit it, so the sync indicator can look again.

type UnavailableListener = (tenant: string | null) => void
const unavailableListeners = new Set<UnavailableListener>()
export function onUnavailable(fn: UnavailableListener): () => void {
  unavailableListeners.add(fn)
  return () => void unavailableListeners.delete(fn)
}

// --- a view as a person ended ---------------------------------------------------------
//
// In a tab that views the app as a person, `view_as_ended` means the view is over (its hour, a restart, the key lost):
// the tab says so in place of the app.
type ViewAsEndedListener = () => void
const viewAsEndedListeners = new Set<ViewAsEndedListener>()
export function onViewAsEnded(fn: ViewAsEndedListener): () => void {
  viewAsEndedListeners.add(fn)
  return () => void viewAsEndedListeners.delete(fn)
}

// --- access to a space changed -------------------------------------------------------
//
// A request refused because an administrator switched the space off, or because
// the person's role no longer allows it, says that what the app knows about the
// space (its list entry: permissions, the disabled mark) is out of date. So does a
// 404 on a space's own address (the person was removed, the space deleted), though
// it can as well be a page that is gone: `notFound` says which kind it was, and the
// app decides how much to look again. The app is told once per refusal.

// `tenant` is the organization the refused request was made for.
type AccessListener = (space: string | null, notFound: boolean, tenant: string | null) => void
const accessListeners = new Set<AccessListener>()
export function onSpaceAccess(fn: AccessListener): () => void {
  accessListeners.add(fn)
  return () => void accessListeners.delete(fn)
}

export const isConflict = (e: unknown): e is ApiError => e instanceof ApiError && e.code === 'conflict'
export const isUnavailable = (e: unknown): e is ApiError => e instanceof ApiError && e.code === 'unavailable'
export const isUnauthenticated = (e: unknown): e is ApiError => e instanceof ApiError && e.status === 401

// Browsers refuse keepalive requests whose body is over 64 KiB; stay under it
// with room for headers, and send larger bodies as ordinary requests.
const KEEPALIVE_LIMIT = 60_000
const byteLength = (s: string) => new TextEncoder().encode(s).length

interface RequestOptions {
  method?: Method
  body?: unknown
  keepalive?: boolean
  signal?: AbortSignal
  // A file's bytes, sent as they are (the one request that is not JSON).
  blob?: Blob
  // The Content-Type of that file when it is an image (the server judges the bytes, not this).
  contentType?: string
  // Called with the bytes sent so far and the total while a file goes out. fetch cannot say this, so a request that asks
  // for it is made with XMLHttpRequest (same headers, same answers).
  onProgress?: (loaded: number, total: number) => void
  // Nobody waits for it (a poll): it is not made while PetalBook is away.
  background?: boolean
  // The person it is made for, when that was decided before the request (spaceApi); else the one signed in now.
  who?: string | null
  // Made in the name of whoever the browser is signed in as, whomever the app shows: the end of a view as a person.
  anyone?: boolean
  // A look in the background at something that need not concern the screen: a refusal is the caller's alone, and tells
  // the app nothing (no sign-in, verification or terms page, no gate of a space).
  quiet?: boolean
  // The id of the write, when the caller remembers it.
  id?: WriteId
  // Made for no organization, whatever the one the tab is in.
  tenant?: null
  // Asked of the server itself, also where the device has a copy of the space with changes of its own.
  server?: boolean
}

// Called off for taking too long (AbortSignal.timeout), as opposed to called off on purpose.
const isTimeout = (e: unknown) =>
  typeof e === 'object' && e !== null && (e as { name?: unknown }).name === 'TimeoutError'

// --- verifying again before a high-risk action ---------------------------------------------------------------------
//
// A high-risk request from a session that is not fresh is answered 403 `reverify_required` with the ways the person
// can verify (docs/api.md, "Re-verification for high-risk actions"). One host (the dialog) is registered by the app:
// the request waits for the person to verify and is then made again, once, so the page that asked goes on as if
// nothing happened and keeps what was typed. When nobody is registered, or the person gives up, the refusal is the
// request's own answer.
type ReverifyHost = (offer: ReverifyOffer) => Promise<boolean>
let reverifyHost: ReverifyHost | null = null
export function setReverifyHost(host: ReverifyHost | null): () => void {
  reverifyHost = host
  return () => {
    if (reverifyHost === host) reverifyHost = null
  }
}
const METHODS: readonly ReverifyMethod[] = ['passkey', 'password', 'email', 'signin']
export function reverifyOfferOf(body: unknown): ReverifyOffer {
  const b = (body ?? {}) as { methods?: unknown; signin?: unknown; purpose?: unknown }
  const methods = Array.isArray(b.methods) ? METHODS.filter((m) => (b.methods as unknown[]).includes(m)) : []
  const signin = Array.isArray(b.signin)
    ? (b.signin as unknown[]).filter(
        (p): p is { slug: string; name: string; start: string } =>
          typeof p === 'object' &&
          p !== null &&
          typeof (p as { start?: unknown }).start === 'string' &&
          typeof (p as { name?: unknown }).name === 'string',
      )
    : []
  return {
    ...(b.purpose === 'password' ? { purpose: b.purpose } : {}),
    methods,
    signin: signin.map((p) => ({
      slug: String(p.slug ?? ''),
      name: p.name,
      icon: String((p as { icon?: unknown }).icon ?? ''),
      start: p.start,
      ...((p as { native?: unknown }).native === 'apple' ? { native: 'apple' as const } : {}),
    })),
  }
}

// Asks before an action the page knows is high-risk, where a refusal after a click would cost the browser's
// permission to start a passkey prompt: true once the session is fresh (or the question cannot be asked), false when
// the person gives up.
export async function ensureFresh(): Promise<boolean> {
  if (!reverifyHost) return true
  let state: ReverifyState
  try {
    state = await api.reverifyState()
  } catch (e) {
    // Refused as nobody's, or as no longer the one's who pressed: nothing that was to follow may.
    return !isUnauthenticated(e)
  }
  if (state.fresh) return true
  return reverifyHost({ methods: state.methods, signin: state.signin })
}

// What is said when no answer of the server's came. The cause is the last ping's alone (lib/connection): one foreign
// answer can as well be a proxy that refused this one request.
function lostText(kind: Kind, path: string, lost: NonNullable<ApiError['lost']>, again: boolean): string {
  const cause = connection.cause()
  // The text of a page is not lost with its request: only why it does not get through is said.
  if (cause && (kind === 'read' || kind === 'text')) return tcn.whole(tcn.reach[cause].title, tcn.reach[cause].body)
  if (kind === 'read') return tcn.part
  if (lost === 'notSent') return tcn.write.notSent
  if (/^\/(login|auth\/passkey\/.+|session\/verify\/.+)$/.test(path)) return tcn.signIn.again
  if (/^\/auth\/email\/finish$/.test(path)) return tcn.signIn.code
  return again ? tcn.write.unknown : tcn.write.unknownCheck
}

// The checks of a request come before the write is looked up by its id, so on a repeat these say nothing about the
// first time: it may have been made (docs/api.md, "Answers that never came").
const CHECKS_FIRST = [401, 403, 404, 426, 507]

const appRefused = (code = 'app_refused') =>
  new ApiError(403, code as ErrorCode, apiErrorText(code, {}) ?? t.errors.unknown)

const lostSession = () =>
  Object.assign(new ApiError(0, 'network', lostText('read', '/session', 'read', false)), { lost: 'read' as const })

const aborted = () => new DOMException('The operation was aborted.', 'AbortError')
// A read that met a fault is asked for once more: after the time that was named, when that is this short (seconds).
const SHORT_WAIT = 5
const shortWait = (waits: number | undefined) => (waits !== undefined && waits <= SHORT_WAIT ? waits * 1000 : undefined)
const pause = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))

type AlreadyDoneListener = (tenant: string | null) => void
const alreadyDoneListeners = new Set<AlreadyDoneListener>()
// A write turned out to have been made before, and its answer is not given again: what is on screen is read again.
export function onAlreadyDone(fn: AlreadyDoneListener): () => void {
  alreadyDoneListeners.add(fn)
  return () => void alreadyDoneListeners.delete(fn)
}

// A request, and what follows when it gets no answer. This is the one place that repeats anything by itself: a read
// once, and a write once, with its id, when the server answers a ping (a write only while it is the same server, which
// alone remembers it).
export async function request<T>(path: string, opts: RequestOptions = {}): Promise<T> {
  // The organization the request is made for, and the scope, decided now, before the first await (lib/currentTenant,
  // lib/adminScope): its headers and what its refusal is about, however often it is sent.
  const tenant = opts.tenant === null ? null : tenantOfRequest(opts.signal)
  const scope = scopeOfRequest(opts.signal)
  const method = opts.method ?? 'GET'
  const barePath = path.split('?')[0]
  // Whom it is for, however often it is sent: the person it is bound to (lib/currentPerson), else whose it is now. A
  // read of the session is bound to nobody, as it is what says who is signed in, and so are a step of signing in and
  // what is made in the browser's name (`anyone`): neither is the shown person's.
  const bound = barePath === '/session' ? null : personOfRequest(opts.signal, opts.who)
  const who = bound ?? (opts.anyone || SIGN_IN_PATHS.test(barePath) ? currentPersonId() : actingPersonId())
  const kind = kindOf(method, barePath, opts.blob !== undefined, opts.body)
  const write = method !== 'GET'
  // Of a phone's local place everything is its engine's, and nothing of the server or of a sign-in has a part.
  if (inDevicePlace()) {
    const part = /^\/spaces\/([^/]+)/.exec(barePath)?.[1]
    return askDevice<T>(path, method, kind, opts, part === undefined ? null : decodeURIComponent(part))
  }
  // (An app that keeps spaces says at once which of them have changes here.)
  if (!write && !sidesKnown() && barePath.startsWith('/spaces/') && keepsSpaces() && viewAsId() === null)
    await Promise.race([whenSidesKnown(), new Promise((r) => setTimeout(r, SIDES_MS))]).then(noteSidesKnown)
  // (Also as the window is hidden or closed: its storage has the text, and another window is there to send it.)
  const turn = write ? whenTurned(barePath) : undefined
  if (turn) await turn
  // Of a space that is with the engine in the app. (Not a write that the server may have made already.)
  const copy = opts.id?.before || opts.server ? null : askedOfDevice(barePath, who)
  if (copy === null && write) await afterItsFiles(barePath, method, opts)
  if (copy !== null || (barePath === '/search' && connection.state() === 'away' && spacesHere().length > 0))
    return askDevice<T>(path, method, kind, opts, copy)
  const body = opts.blob ?? (opts.body === undefined ? (write ? '{}' : undefined) : JSON.stringify(opts.body))
  const place = [method, path, tenant ?? '', scope ?? ''].join('\n')
  const id = write ? (opts.id ?? writeIds.take(place, body, connection.instance())) : null
  const person = !byItself(method, barePath)
  let again = false
  let verified = false
  // The page's session was made again for this request.
  let anew = false
  let begun = false
  // Also where somebody is signed in: an invitation may be accepted there as another person.
  const begins = MAKES_SESSION.test(barePath) && beginsSignIn()
  const once = (over: Partial<Sending> = {}) =>
    send<T>({
      path,
      method,
      barePath,
      kind,
      body,
      opts,
      tenant,
      scope,
      who,
      bound: bound !== null,
      id: id?.id,
      again,
      renews: !anew && renewsSession(),
      ...over,
    })
  const noAnswer = (lost: NonNullable<ApiError['lost']>, retry = false) => {
    const err = new ApiError(0, 'network', lostText(kind, barePath, lost, retry))
    err.lost = lost
    return err
  }
  // It may have been made. `retry`: pressing again is safe.
  const unknown = (retry = false) => {
    if (id) writeIds.made(place, id)
    return noAnswer('unknown', retry)
  }
  const release = holdWork(barePath, { method, kind, background: opts.background })
  try {
    // The same write was sent before without an answer, and the server that knows what became of it is gone: the person
    // looks first. Pressed after that, it is a new one.
    if (id?.before === 'elsewhere' && person) throw noAnswer('unknown')
    const away = connection.state() === 'away'
    if (away && opts.background && !(await connection.wonder())) throw noAnswer('read')
    // What changes something goes out only once the server answers, so that it is certain that it was not made. What is
    // asked goes out at once.
    if (id && !opts.keepalive && (away || id.before)) {
      const instance = connection.instance()
      const reached = await connection.knock(person)
      if (!reached && !id.before) throw noAnswer('notSent')
      if (id.before && person && connection.instance() !== instance) throw noAnswer('unknown')
      if (!reached) {
        writeIds.keep(place, body, id, instance)
        throw noAnswer('unknown')
      }
    }
    if (begins) {
      const { result, code } = await beginSignIn()
      if (result === 'offline') throw noAnswer('notSent')
      // Going on would make a browser's session in the app, which could not be finished.
      if (result === 'refused') throw appRefused(code)
    }
    for (;;) {
      const instance = connection.instance()
      const since = renewals
      try {
        const answer = await once()
        if (id) writeIds.made(place, id)
        if (write) noteServerWrite(barePath, who)
        return answer
      } catch (thrown) {
        let e: unknown = thrown
        if (e instanceof SessionGone) {
          const { refusal, reason } = e
          const answer = await renewed(since)
          if (opts.signal?.aborted) throw aborted()
          if (answer === 'ok') {
            anew = true
            continue
          }
          // The refusal came before anything was made, unless this was a repeat.
          if (answer === 'offline') throw id && (again || id.before) ? unknown() : noAnswer(write ? 'notSent' : 'read')
          markSignedOut(reason)
          e = refusal
        }
        if (opts.signal?.aborted) throw e instanceof Lost ? aborted() : e
        if (e instanceof Lost) {
          const fault = () => e.status !== undefined && e.status >= 500 && connection.state() !== 'away'
          if (!again && sentAgain(kind, barePath)) {
            const reached = await connection.decided()
            const wait = !write && reached && fault() ? shortWait(e.waits) : undefined
            if (wait) await pause(wait)
            if (opts.signal?.aborted) throw aborted()
            const same = instance !== null && connection.instance() === instance
            if (reached && (!id || (same && writeIds.remembered(id)))) {
              again = true
              continue
            }
          }
          // What is said of a read is what is known once it is clear whether the server is there.
          if (!write && again) await connection.decided()
          if (opts.signal?.aborted) throw aborted()
          const told = (error: ApiError) =>
            Object.assign(error, fault() ? { answered: e.status, ...(e.waits ? { waits: e.waits } : {}) } : {})
          if (!id) throw told(noAnswer('read'))
          const kept = sentAgain(kind, barePath) && writeIds.keep(place, body, id, instance)
          // Which server comes back is not known while none answers.
          // An import may make hundreds of pages: pressed again later than the server remembers it, it makes them all
          // twice, so the person looks first.
          const safe = kept && !/\/import$/.test(barePath)
          throw told(unknown(safe && connection.instance() === instance && connection.state() !== 'away'))
        }
        if (!(e instanceof ApiError)) throw e
        if (e.code === 'reverify_required' && !verified && reverifyHost) {
          verified = true
          if (!(await reverifyHost(reverifyOfferOf(e.body)))) throw e
          continue
        }
        // Refused before anything was done, on any route: the server knows the app's sign-in no more.
        if (e.code === 'signin_expired' && !begun && beginsSignIn()) {
          begun = true
          const { result, code } = await beginSignIn(true)
          if (result === 'ok') continue
          if (result === 'refused') throw appRefused(code)
        }
        if (e.code === 'already_done') {
          if (id) writeIds.made(place, id)
          alreadyDoneListeners.forEach((fn) => fn(tenant))
          // Only the address of the thing itself: it answers what the write would have.
          const made = e.location?.startsWith(`${API_BASE}${barePath}/`) ? e.location.slice(API_BASE.length) : null
          if (made)
            return await once({
              path: made,
              barePath: made,
              method: 'GET',
              kind: 'read',
              body: undefined,
              id: undefined,
            })
          if (method === 'DELETE') return undefined as T
          throw e
        }
        if (id && (again || id.before) && CHECKS_FIRST.includes(e.status)) throw unknown()
        // A fault of the server's own: asked for once more.
        if (!write && !again && e.status >= 500 && limits.serverError !== null) {
          await pause(shortWait(e.waits) ?? limits.serverError)
          if (opts.signal?.aborted) throw aborted()
          again = true
          continue
        }
        throw e
      }
    }
  } catch (e) {
    if (e instanceof ApiError) e.madeFor = tenant
    throw e
  } finally {
    release()
  }
}

// A page of the server's, or a new one, in a space that is with the device: its text may name a file that only the device
// has yet (lib/filesShown).
const OF_PAGE = /^\/spaces\/([^/]+)\/pages(?:\/([^/]+)(?:\/(?:draft|props))?)?$/
async function afterItsFiles(path: string, method: Method, opts: RequestOptions): Promise<void> {
  const [, part, page] = OF_PAGE.exec(path) ?? []
  if (part === undefined || method === 'DELETE' || opts.body === undefined) return
  const space = decodeURIComponent(part)
  if (!isHere(space)) return
  const text = JSON.stringify(opts.body)
  const why = await filesFirst(space, text, connection.state() === 'away')
  if (why === 'held') throw new ApiError(422, 'unknown', tcn.fileHeld)
  if (why) throw Object.assign(new ApiError(0, 'network', tcn.write.notSent), { lost: 'notSent' as const })
  if (page && method === 'PUT') filesGone(space, decodeURIComponent(page), text)
}

// How long the engine is waited for as the app starts. (It answers from memory.)
const SIDES_MS = 2_000
// What the engine takes as a file, in parts (api/deviceFiles). Of an account's copies that is a page's attachment alone;
// an import and a space's picture are the server's. The local place has all three in its engine.
const PAGE_FILE: [Method, RegExp] = ['POST', /^\/spaces\/[^/]+\/pages\/[^/]+\/assets(\?|$)/]
const LOCAL_FILES: [Method, RegExp][] = [
  PAGE_FILE,
  ['POST', /^\/spaces\/[^/]+\/import(\?|$)/],
  ['PUT', /^\/spaces\/[^/]+\/icon$/],
]
// The same of the engine in the app (lib/deviceSides). It is on this device: the connection has no part in it, and what it
// refuses says nothing of the session or of the space on the server.
async function askDevice<T>(
  path: string,
  method: Method,
  kind: Kind,
  opts: RequestOptions,
  space: string | null,
): Promise<T> {
  // (A phone's local engine and its account's take different files.)
  const local = inDevicePlace()
  const file = opts.blob
  const taken = local ? LOCAL_FILES : [PAGE_FILE]
  if (file && !(space !== null && taken.some(([how, at]) => how === method && at.test(path))))
    throw new ApiError(409, 'online_only', apiErrorText('online_only', {}) ?? t.errors.unknown)
  const write = method !== 'GET'
  const headers = {
    Accept: 'application/json',
    'Accept-Language': lang,
    ...(write ? { 'Content-Type': 'application/json', [REQUEST_HEADER]: opts.id?.id ?? randomId() } : {}),
  }
  const written = write && !file ? JSON.stringify(opts.body ?? {}) : undefined
  const ask = async (at: string, how: Method, body = written, patient = false) => {
    const {
      status,
      headers: said,
      text,
    } = await toDevice({
      path: at,
      method: how,
      headers,
      body: how === 'GET' ? undefined : body,
      signal: opts.signal,
      keepalive: opts.keepalive && byteLength(body ?? '') < KEEPALIVE_LIMIT,
      patient,
    })
    if (status === 204) return undefined as T
    let json: unknown
    try {
      json = text ? JSON.parse(text) : null
    } catch {
      throw new Lost('cut')
    }
    if (status < 200 || status >= 300) throw refusalOf(status, said, json)
    // (In the local place it is no copy of anything: the pages are as anywhere.)
    if (!local) noteOfDevice(json)
    return json as T
  }
  const done = write && space !== null ? noteDeviceWrite(space) : undefined
  const release = holdWork(path, { method, kind, background: opts.background })
  try {
    try {
      if (file)
        return (await fileToDevice(
          (at, how, b, p) => ask(at, how, JSON.stringify(b), p),
          space!,
          path,
          file,
          method,
        )) as T
      return await ask(path, method)
    } catch (e) {
      // Once more, a write with its id: the engine makes it once.
      if (!(e instanceof Lost) || file || opts.signal?.aborted) throw e
      return await ask(path, method)
    }
  } catch (e) {
    if (e instanceof Lost)
      throw Object.assign(new ApiError(0, 'network', write ? tcn.write.unknown : tcn.part), {
        lost: write ? ('unknown' as const) : ('read' as const),
      })
    if (e instanceof ApiError && e.code === 'already_done') {
      const made = e.location?.replace(DEVICE_BASE, '/api')
      if (made?.startsWith('/api/spaces/')) return await ask(made.slice('/api'.length), 'GET')
      if (method === 'DELETE') return undefined as T
    }
    throw e
  } finally {
    done?.()
    release()
  }
}

// What a refusal says, for whoever asked.
function refusalOf(status: number, headers: Headers, json: unknown): ApiError {
  const err = (json ?? {}) as {
    error?: string
    message?: string
    current?: Page
    draft?: PageDraft | null
    committed?: CommittedDraft
  }
  const wait = waitOf((h) => headers.get(h))
  // The text for people is by code; only a code the client has no text for shows what the server said.
  const text = err.error ? apiErrorText(err.error, errorParams(err.error, json, wait), err.message) : undefined
  const refusal = new ApiError(
    status,
    (err.error as ErrorCode) || 'unknown',
    text || err.message || t.errors.requestFailed(status),
    // What the server did with the draft that is gone travels with the page it made.
    err.current && err.committed ? { ...err.current, committed: err.committed } : err.current,
    (status === 429 || err.error === 'restoring') && wait ? wait : undefined,
    err.draft,
    typeof err.error === 'string' && DAILY_CODES.has(err.error)
      ? reasonOf(err as { error: string; header?: unknown; field?: unknown })
      : undefined,
    json ?? undefined,
    err.message,
  )
  refusal.waits = wait
  refusal.location = headers.get('Location') ?? undefined
  return refusal
}

interface Sending {
  path: string
  method: Method
  barePath: string
  kind: Kind
  body: string | Blob | undefined
  opts: RequestOptions
  tenant: string | null
  scope: string | null
  who: string | null
  // It was made for `who` in particular: that holds also for a step of signing in.
  bound: boolean
  id: string | undefined
  again: boolean
  // A session that ended is made again by the app (SessionGone).
  renews: boolean
}

// Sends it once. A `Lost` when no answer of the server's came.
async function send<T>(s: Sending): Promise<T> {
  const { path, method, barePath, opts, tenant } = s
  const { signal, contentType } = opts
  const isSignIn = SIGN_IN_PATHS.test(barePath)
  if (!isSignIn || s.bound) {
    const notSent = () => {
      const unsent = new ApiError(0, 'network', tcn.write.notSent)
      unsent.lost = 'notSent'
      throw unsent
    }
    if (!signedOut && namesAnother()) await checkPerson().catch(notSent)
    const who = s.who
    // Whether that is the one signed in is asked before the request is refused or sent.
    if (who !== null && who === shownPerson()) await putRight().catch(notSent)
    // What was made for a person who is not the one signed in now is not sent in the other's name.
    // A step of signing in (a sign-out above all) goes out also when the session is gone.
    const another = who !== null && who !== currentPersonId()
    if ((signedOut && !isSignIn) || another) throw new ApiError(401, 'unauthenticated', t.errors.signedOut)
  }
  // A file goes out as its bytes: every fetch implementation sends those the
  // same way, which cannot be said of a Blob made by another library.
  const blob = typeof s.body === 'object'
  const payload = typeof s.body === 'object' ? await s.body.arrayBuffer() : s.body
  // A server with a lowest version refuses an app that does not say its own. (A page that is going cannot wait.)
  const version = opts.keepalive || API_BASE === DEVICE_BASE ? null : versionSettled()
  if (version) await version
  let res: Answer
  const sentAt = performance.now()
  try {
    res = await exchange(API_BASE + path, {
      method,
      kind: s.kind,
      again: s.again,
      signal,
      background: opts.background,
      body: payload,
      onProgress: blob ? opts.onProgress : undefined,
      keepalive: opts.keepalive && typeof payload === 'string' && byteLength(payload) < KEEPALIVE_LIMIT,
      headers: {
        Accept: 'application/json',
        // The person's language on every request, so what the server says (an error, a mail, the words it keeps itself)
        // is the interface's.
        'Accept-Language': lang,
        // Which client this is, for the server's log and its counts (lib/clientInfo).
        [CLIENT_HEADER]: clientHeader(),
        // The console in a tenant's scope names it on every administration call (the one place that does), and a tab
        // that views the app as a person names its view on every call (lib/viewAs).
        ...scopeHeaderFor(path, s.scope),
        // The organization the request was made for (lib/currentTenant), on every call.
        ...tenantHeaderFor(tenant),
        ...viewAsHeaders(),
        ...(s.id === undefined ? {} : { [REQUEST_HEADER]: s.id }),
        // Every write carries a JSON content type, even with nothing to say: the
        // server refuses writes without one (it is what keeps other sites from
        // posting to it from a browser form).
        ...(payload === undefined
          ? {}
          : { 'Content-Type': blob ? contentType || 'application/octet-stream' : 'application/json' }),
      },
    })
  } catch (e) {
    if (isTimeout(e)) throw new ApiError(0, 'timeout', inPlace(t.errors.timeout, t.local.timeout))
    throw e
  }
  if (res.status < 300) noteAnswer(barePath, sentAt)
  if (res.status === 204) return undefined as T
  const { text } = res
  const ok = res.status >= 200 && res.status < 300
  let json: unknown = null
  if (text) {
    try {
      json = JSON.parse(text)
    } catch {
      // The server's, but not whole: as if it had not come.
      throw new Lost('cut')
    }
  }
  if (!ok) {
    const number = requestNumberOf(res.headers, json)
    const numbered = <E extends ApiError>(e: E): E => Object.assign(e, { request: number, at: Date.now() })
    const err = (json ?? {}) as {
      error?: string
      message?: string
      current?: Page
      draft?: PageDraft | null
      committed?: CommittedDraft
      host?: unknown
      header?: unknown
      field?: unknown
      reason?: unknown
      tenant?: unknown
    }
    if (res.status === 426) noteAnswer(barePath, sentAt, err.error ?? '')
    // What is refused of one person's request says nothing of the session of the next.
    const loud = !opts.quiet
    const theirs = loud && (s.who === null || s.who === currentPersonId())
    // An organization's gate, not the session's end nor a hold: its answer names the organization.
    const gated = typeof err.tenant === 'string' && err.tenant !== '' && GATE_CODES.includes(err.error ?? '')
    if (err.error === 'forbidden' && err.reason !== 'outranked' && !USER_LEVEL_403.test(barePath)) {
      const message = forbiddenMessage(globalThis.location?.origin ?? '')
      if (loud) forbiddenListeners.forEach((fn) => fn(message))
      throw numbered(new ApiError(res.status, 'forbidden', message))
    }
    if (gated && loud) gateListeners.forEach((fn) => fn(err.tenant as string))
    const gone = res.status === 401 && theirs && !isSignIn && !gated
    if (gone && !s.renews) markSignedOut(endedReasonOf(err.reason))
    if (res.status === 403 && theirs && err.error === 'passkey_required' && !isSignIn && !gated)
      holdListeners.forEach((fn) => fn('passkey'))
    if (res.status === 403 && theirs && err.error === 'terms_required' && !isSignIn) {
      const terms = termsNeededOf(json)
      // An organization's terms cover that organization: a late refusal of one the tab has left says nothing here, and
      // neither does one of a request that named none (made before the tab knew its organization, so answered for the
      // one the server remembers). A refused switch is about the organization being asked for. A view as a person
      // names none at all.
      const here = tenant === currentTenantId() && (tenant !== null || viewAsId() !== null)
      if (terms?.layer === 'site' || here || barePath === '/session/tenant') setTermsNeeded(terms)
    }
    if (res.status === 403 && theirs && err.error === 'password_change_required' && !isSignIn)
      holdListeners.forEach((fn) => fn('password'))
    if (err.error === 'unavailable' && loud) unavailableListeners.forEach((fn) => fn(tenant))
    if (err.error === 'view_as_ended' && loud && viewAsId() !== null) viewAsEndedListeners.forEach((fn) => fn())
    if (loud && (err.error === 'space_disabled' || err.error === 'no_permission' || err.error === 'not_found')) {
      const space = /^\/spaces\/([^/]+)/.exec(barePath)?.[1]
      // Only requests inside a space say anything about the space.
      if (space || err.error !== 'not_found')
        accessListeners.forEach((fn) => fn(space ? decodeURIComponent(space) : null, err.error === 'not_found', tenant))
    }
    const wait = waitOf((h) => res.headers.get(h))
    // A space that is being restored: its gate shows how long it takes and asks again (lib/restoring).
    if (res.status === 503 && err.error === 'restoring') {
      const space = /^\/spaces\/([^/]+)/.exec(barePath)?.[1]
      if (space && loud) noteRestoring(decodeURIComponent(space), json, wait)
    }
    const refusal = refusalOf(res.status, res.headers, json)
    // Refused before anything was read or done: to everything that keeps what is written, as if it had not gone out.
    if (res.status === 426)
      Object.assign(refusal, {
        lost: s.kind === 'read' ? 'read' : 'notSent',
        answered: res.status,
        message:
          err.error === 'interface_too_old'
            ? tcn.old.interface.title
            : (apiErrorText('client_too_old', {}) ?? refusal.message),
      })
    if (gone && s.renews) throw new SessionGone(numbered(refusal), endedReasonOf(err.reason))
    throw numbered(refusal)
  }
  return json as T
}

export function listParamsToQuery(p: ListParams): string {
  const q = new URLSearchParams()
  if (p.folder !== undefined) q.set('folder', p.folder)
  if (p.recursive) q.set('recursive', 'true')
  for (const tag of p.tag ?? []) q.append('tag', tag)
  if (p.q) q.set('q', p.q)
  if (p.in) q.set('in', p.in)
  if (p.updatedFrom) q.set('updatedFrom', p.updatedFrom)
  if (p.updatedTo) q.set('updatedTo', p.updatedTo)
  if (p.createdFrom) q.set('createdFrom', p.createdFrom)
  if (p.createdTo) q.set('createdTo', p.createdTo)
  if (p.sort) q.set('sort', p.sort)
  if (p.view) q.set('view', p.view)
  if (p.filter?.length) q.set('filter', JSON.stringify(p.filter))
  if (p.props) q.set('props', '1')
  if (p.body) q.set('body', '1')
  if (p.limit) q.set('limit', String(p.limit))
  if (p.cursor) q.set('cursor', p.cursor)
  if (p.pins) q.set('pins', p.pins)
  const s = q.toString()
  return s ? `?${s}` : ''
}

export const enc = encodeURIComponent
const pageSharingPath = (space: string, page: string) => `/spaces/${enc(space)}/pages/${enc(page)}/sharing`

const pageGuestsPath = (space: string, page: string) => `/spaces/${enc(space)}/pages/${enc(page)}/guests`
const sharedPath = (space: string, page: string) => `/shared/${enc(space)}/${enc(page)}`

export function groupsParamsToQuery(p: GroupsParams): string {
  const q = new URLSearchParams()
  q.set('key', p.key)
  if (p.folder !== undefined) q.set('folder', p.folder)
  if (p.recursive) q.set('recursive', 'true')
  for (const tag of p.tag ?? []) q.append('tag', tag)
  if (p.filter?.length) q.set('filter', JSON.stringify(p.filter))
  return `?${q.toString()}`
}

const scopeQuery = (s: ViewScope) => ('folder' in s ? `folder=${enc(s.folder)}` : `tag=${enc(s.tag)}`)

// Where the bytes of a file of a space are served (docs/api.md, "Files"): `path`
// is from the root of the space, and each segment is percent-encoded.
export function fileUrl(space: string, path: string): string {
  const segments = path.split('/').filter((s) => s !== '')
  // (Of a space that is with the engine in the app, from there.)
  return `${isHere(space) ? DEVICE_BASE : API_BASE}/spaces/${enc(space)}/files/${segments.map(enc).join('/')}`
}

// Where a file of a page shared on its own is (docs/api.md, "Sharing one page, and links"): `path` is what the page's
// text or cover says, under `files/`.
export function sharedFileUrl(space: string, page: string, path: string): string {
  const segments = path.split('/').filter((s) => s !== '')
  return `${API_BASE}/shared/${enc(space)}/${enc(page)}/files/${segments.map(enc).join('/')}`
}

// Where an export of the space is downloaded from (docs/api.md, "Exports and downloads"): the address of a plain link
// with `download`, never fetched into memory, so that the browser streams it to disk. `folder` "" is the whole space.
export function exportUrl(space: string, scope: ExportScope, format: ExportFormat): string {
  return `${API_BASE}/spaces/${enc(space)}/export${exportQuery(scope, format)}`
}

// The file of an export made in the background: a plain link with `download`, never fetched into memory.
export const myExportUrl = (id: string): string => `${API_BASE}/exports/${enc(id)}/download`

const exportQuery = (scope: ExportScope, format: ExportFormat): string =>
  `?${'page' in scope ? `page=${enc(scope.page)}` : `folder=${enc(scope.folder)}`}&format=${format}`

// `request`, for a person and (when given) an organization decided beforehand.
function requestFor(who: string | null, tenant: string | undefined) {
  return <T>(path: string, opts: RequestOptions = {}): Promise<T> => {
    const go = () => request<T>(path, { ...opts, who })
    return tenant === undefined ? go() : runInTenant(tenant, go)
  }
}

// Everything under one space. A space id is a path segment of the URL, so each
// caller says which space it means; there is no "current" space in this module.
// What it sends is for the person whose page it was made on, and, with `tenant`, for that organization, also after
// the page that made it has gone (an editor's last commit, the next file of an import).
export function spaceApi(space: string, tenant?: string) {
  const who = personOfRequest() ?? actingPersonId()
  const request = requestFor(who, tenant)
  const base = (rest = '') => `/spaces/${enc(space)}${rest}`
  const pageBase = (id: string, rest = '') => base(`/pages/${enc(id)}${rest}`)
  // A page as the server's file has it now, which this device does not have for some seconds.
  // (Who asked may have signed out while the answer was on its way: then nothing of theirs is kept.)
  const theirs = () => (who !== null && who === actingPersonId() ? who : null)
  const filed = (base?: string | null) => {
    const made = tenant ?? tenantOfRequest() ?? ''
    return (page: Page) => {
      const by = theirs()
      if (by === null || isOfDevice(page) || page.draft) return page
      if (isKept(space)) noteFiled(by, space, page, base)
      else if (keepsAnswersOf(by, made, space)) noteFiled(by, space, page, base, false)
      return page
    }
  }
  // Pages are deleted or moved by `write`, on the server or on the device. What is kept here of them follows.
  async function follow<T>(path: string, change: Change, write: () => Promise<T>): Promise<T> {
    const made = tenant ?? tenantOfRequest() ?? ''
    const onDevice = askedOfDevice(path, who) !== null
    const answer = await write()
    const by = theirs()
    if (by === null) return answer
    const taken = takenNow(change, onDevice)
    if (isKept(space) || mayHaveAnswersOf(by, made, space)) {
      // (It looks for the pages where they were. What it needs of the device's database nobody waits for.)
      void dropDeleted(by, space, change, made).catch(() => undefined)
      noteSince(by, space, taken)
    }
    await pagesChanged(by, space, taken)
    return answer
  }
  return {
    listPages: async (params: ListParams = {}, signal?: AbortSignal) => {
      const made = tenant ?? tenantOfRequest(signal)
      const list = await request<PageList>(base(`/pages${listParamsToQuery(params)}`), { signal })
      const by = theirs()
      // (The server names a page by the person's draft itself.)
      return isOfDevice(list) && by !== null ? withOwnTexts(list, { space, params, who: by, tenant: made }) : list
    },
    // How many pages have each value of a property (the heads of a board's columns).
    groups: (params: GroupsParams, signal?: AbortSignal) =>
      request<GroupsResponse>(base(`/pages/groups${groupsParamsToQuery(params)}`), { signal }),
    // The saved views of a folder or a tag; a save replaces the whole list and 409s (with `current`) on a stale `baseRev`.
    views: (scope: ViewScope, signal?: AbortSignal) =>
      request<ViewList>(base(`/views?${scopeQuery(scope)}`), { signal }),
    putViews: (scope: ViewScope, input: PutViewsInput, signal?: AbortSignal) =>
      request<ViewList>(base('/views'), { method: 'PUT', body: { ...scope, ...input }, signal }),
    getPage: async (id: string, signal?: AbortSignal, quiet?: boolean) => {
      const page = await request<Page>(pageBase(id), { signal, quiet })
      const by = theirs()
      if (!isOfDevice(page)) noteServerDraft(space, id, !!page.draft)
      else if (by !== null) {
        // The device has it still, or where it was.
        const folder = placeOf(sinceOf(by, space, syncedAt(space)), id, page.folder)
        if (folder === null) throw new ApiError(404, 'not_found', '')
        if (folder !== page.folder) Object.assign(page, inFolder(page, folder))
      }
      return page
    },
    // `id`: of the write, where it is remembered for longer than this window lives (lib/capture).
    createPage: (input: CreatePageInput = {}, opts: { quiet?: boolean; id?: WriteId } = {}) =>
      request<Page>(base('/pages'), { method: 'POST', body: input, ...opts }).then(filed(null)),
    savePage: (id: string, input: SavePageInput, opts: { keepalive?: boolean } = {}) =>
      request<Page>(pageBase(id), { method: 'PUT', body: input, keepalive: opts.keepalive }).then(filed(input.baseRev)),
    // Changes properties of the header only; the body does not travel. 409 with the page on a stale rev.
    patchProps: (id: string, input: PatchPropsInput) =>
      request<Page>(pageBase(id, '/props'), { method: 'PATCH', body: input }).then(filed(input.baseRev)),
    movePage: (id: string, folder: string) =>
      follow(pageBase(id, '/move'), { moved: [id], to: folder }, () =>
        request<Page>(pageBase(id, '/move'), { method: 'POST', body: { folder } }),
      ),
    deletePage: (id: string) =>
      follow(pageBase(id), { gone: [id] }, () => request<void>(pageBase(id), { method: 'DELETE' })),
    // Several pages as one change. Resolves to how many were moved or deleted, or asked about and changed.
    batchPages: (input: BatchPagesInput) => {
      const write = () => request<BatchAnswer>(base('/pages/batch'), { method: 'POST', body: input })
      if (input.op === 'delete') return follow(base('/pages/batch'), { gone: input.ids }, write)
      if (input.op === 'move') return follow(base('/pages/batch'), { moved: input.ids, to: input.folder }, write)
      return write()
    },

    // Drafts: what autosave writes. The file changes only on commit.
    putDraft: (id: string, input: DraftInput, opts: { keepalive?: boolean; quiet?: boolean } = {}) => {
      // (Before it goes out: it may arrive though its answer does not.)
      if (sideOf(space, id) === 'server') noteServerDraft(space, id, true)
      return request<DraftReceipt>(pageBase(id, '/draft'), { method: 'PUT', body: input, ...opts })
    },
    // With a version, only that draft is deleted (409 when it is another).
    deleteDraft: async (id: string, version?: string, rev?: string, quiet?: boolean) => {
      const side = sideOf(space, id)
      await request<void>(
        pageBase(id, `/draft${version ? `?version=${enc(version)}${rev ? `&rev=${enc(rev)}` : ''}` : ''}`),
        { method: 'DELETE', quiet },
      )
      if (side === 'server') noteServerDraft(space, id, false)
    },
    // Only the draft of that version is committed (409 with the page and the draft otherwise).
    commitPage: async (id: string, version: string) => {
      const side = sideOf(space, id)
      const page = await request<Page>(pageBase(id, '/commit'), { method: 'POST', body: { version } })
      if (side === 'server') noteServerDraft(space, id, !!page.draft)
      return page
    },

    // Who links to a page (20 at a time), and where its own links lead.
    backlinks: (id: string, cursor?: string, signal?: AbortSignal) =>
      request<BacklinkList>(pageBase(id, `/backlinks${cursor ? `?cursor=${enc(cursor)}` : ''}`), { signal }),
    links: (id: string, signal?: AbortSignal) => request<PageLinkList>(pageBase(id, '/links'), { signal }),
    // The headings of a page, for linking to one.
    headings: (id: string, signal?: AbortSignal) => request<PageHeadingList>(pageBase(id, '/headings'), { signal }),

    // Stores a file for a page; the answer's `path` is what the page refers to.
    // In an app a page of the server's stays with it when the connection goes, and its files go to the device then.
    uploadAsset: async (id: string, file: Blob, name: string, signal?: AbortSignal): Promise<UploadedAsset> => {
      const path = pageBase(id, `/assets?name=${enc(name)}`)
      const opts: RequestOptions = { method: 'POST', blob: file, signal }
      const besides = () => sideOf(space, id) === 'server' && isHere(space) && viewAsId() === null
      const toItsDevice = async () => {
        try {
          const got = await askDevice<UploadedAsset>(path, 'POST', 'upload', opts, space)
          noteFileOfPage(space, id, got.path)
          return got
        } catch (e) {
          // The copy does not have the page yet.
          if (!(e instanceof ApiError) || e.code !== 'not_found') throw e
          throw new ApiError(409, 'online_only', apiErrorText('online_only', {}) ?? e.message)
        }
      }
      if (besides()) return toItsDevice()
      try {
        return await request<UploadedAsset>(path, opts)
      } catch (e) {
        if (!(e instanceof ApiError) || !e.lost || signal?.aborted || !keepsSpaces()) throw e
        // (A space goes to the device as soon as it is known that nothing answers. The server may have the file all the
        // same: its name is made of what is in it, so it is one file.)
        await connection.decided()
        if (!besides()) throw e
        return toItsDevice()
      }
    },

    // One Markdown file (`name` is required) or a .zip of them; the server tells
    // which from the bytes. Everything lands in `folder`, made if missing.
    importMarkdown: (file: Blob, opts: { folder?: string; name?: string } = {}, signal?: AbortSignal) => {
      const q = new URLSearchParams()
      if (opts.folder) q.set('folder', opts.folder)
      if (opts.name) q.set('name', opts.name)
      const qs = q.toString()
      return request<ImportReport>(base(`/import${qs ? `?${qs}` : ''}`), { method: 'POST', blob: file, signal })
    },

    tree: (signal?: AbortSignal) => request<TreeResponse>(base('/tree'), { signal }),
    createFolder: (path: string) => request<{ path: string }>(base('/folders'), { method: 'POST', body: { path } }),
    // Moves a folder with its contents; renaming is a move to a sibling path.
    moveFolder: (from: string, to: string) =>
      follow(base('/folders/move'), { from, to }, () =>
        request<{ path: string }>(base('/folders/move'), { method: 'POST', body: { from, to } }),
      ),
    // Without `recursive` the folder must hold no pages.
    deleteFolder: (path: string, recursive = false) =>
      follow(base('/folders'), { goneUnder: path }, () =>
        request<void>(base(`/folders?path=${enc(path)}${recursive ? '&recursive=true' : ''}`), { method: 'DELETE' }),
      ),
    // Folder pins: the pages a folder shows first. Pinning is idempotent; `before` puts the page ahead of one that is
    // pinned. A reorder is based on the `rev` of the pins and 409s (with `current`) when they changed.
    pinPage: (folder: string, id: string, before?: string) =>
      request<FolderPins>(base('/folders/pins'), { method: 'POST', body: { folder, pin: id, before } }),
    unpinPage: (folder: string, id: string) =>
      request<FolderPins>(base('/folders/pins'), { method: 'POST', body: { folder, unpin: id } }),
    orderPins: (folder: string, baseRev: string, pins: string[]) =>
      request<FolderPins>(base('/folders/pins'), { method: 'PUT', body: { folder, baseRev, pins } }),
    tags: (signal?: AbortSignal) => request<TagsResponse>(base('/tags'), { signal }),
    // Sets a tag's color, or removes it with null. The answer leaves `color` out when removed.
    setTagColor: (tag: string, color: TagColor | null) =>
      request<{ tag: string; color?: TagColor }>(base(`/tags/${enc(tag)}`), { method: 'PUT', body: { color } }),

    // Renames a tag everywhere, or merges it into one that exists (`merge`). `pages` is the number of pages the person
    // was shown: 409 `tag_changed` (with the count now) when the tag is on another number.
    renameTag: (input: { from: string; to: string; pages: number; merge?: boolean }) =>
      request<TagRenameResult>(base('/tags/rename'), { method: 'POST', body: input }),
    deleteTag: (tag: string, pages: number) =>
      request<TagDeleteResult>(base(`/tags?tag=${enc(tag)}&pages=${pages}`), { method: 'DELETE' }),

    // Page types and the folders bound to them. Writing needs `manage`.
    types: (signal?: AbortSignal) => request<TypesResponse>(base('/types'), { signal }),
    putType: (name: string, input: TypeInput) =>
      request<PageType>(base(`/types/${enc(name)}`), { method: 'PUT', body: input }),
    deleteType: (name: string, baseRev: string) =>
      request<void>(base(`/types/${enc(name)}?baseRev=${enc(baseRev)}`), { method: 'DELETE' }),
    // The check page (docs/api.md, "Checks"). Fixing needs `write`.
    checks: (params: ChecksParams = {}, signal?: AbortSignal) => {
      const q = new URLSearchParams()
      if (params.kind) q.set('kind', params.kind)
      if (params.cursor) q.set('cursor', params.cursor)
      const s = q.toString()
      return request<ChecksResponse>(base(`/checks${s ? `?${s}` : ''}`), { signal })
    },
    fixCheck: (input: FixCheckInput) => request<Page>(base('/checks/fix'), { method: 'POST', body: input }),
    // Attachments no page refers to. All three need `manage`.
    cleanupAttachments: (input: CleanupAttachmentsInput) =>
      request<CleanupAttachmentsResult>(base('/attachments/cleanup'), { method: 'POST', body: input }),
    removedAttachments: (signal?: AbortSignal) =>
      request<{ items: RemovedAttachment[] }>(base('/attachments/removed'), { signal }),
    // 409 `exists` when a path has a file again (nothing is restored), 404 `not_found` for one not removed lately.
    restoreAttachments: (paths: string[]) =>
      request<{ restored: AttachmentFile[] }>(base('/attachments/restore'), { method: 'POST', body: { paths } }),
    // The automatic cleanup of those files: read needs `read`, writing `manage`; 409 `setting_locked` when a layer above
    // locks the value, 409 `setting_restricted` for days above what they allow.
    autoCleanup: (signal?: AbortSignal) => request<AutoCleanup>(base('/attachments/auto-cleanup'), { signal }),
    putAutoCleanup: (input: AutoCleanupInput) =>
      request<AutoCleanup>(base('/attachments/auto-cleanup'), { method: 'PUT', body: input }),
    // What an export would be, before it is downloaded (see exportUrl): 403 `export_forbidden`, 404, 429 `rate_limited`
    // while the caller's other export is still being sent.
    // Makes the export in the background (`format` md or site; a folder of "" is the whole space): 202 with the queued
    // job; 409 `export_pending` / `export_limit`, 507 `insufficient_storage`, 403 `export_forbidden`.
    startExportJob: (input: { folder: string; format: 'md' | 'site' }, signal?: AbortSignal) =>
      request<{ job: MyExport }>(base('/exports'), { method: 'POST', body: input, signal }),
    exportPlan: (scope: ExportScope, format: ExportFormat, signal?: AbortSignal) =>
      request<ExportPlan>(base(`/export/plan${exportQuery(scope, format)}`), { signal }),
    // Public pages (docs/api.md, "Public pages"). Making a page public needs `manage` (publish.page) and is its own call:
    // 409 `publishing_off` when the space has no target on, `slug_taken`, `publish_too_large`.
    publishPage: (id: string, input: { publish: boolean; slug?: string }) =>
      request<PublishPageResult>(base(`/pages/${encodeURIComponent(id)}/publish`), { method: 'PUT', body: input }),
    // The openings and traffic of the space's own public site (needs manage).
    publishingTraffic: (signal?: AbortSignal) => request<PublishSiteTraffic>(base('/publishing/traffic'), { signal }),
    publishing: (after = '', signal?: AbortSignal) =>
      request<Publishing>(base(`/publishing${after ? `?after=${encodeURIComponent(after)}` : ''}`), { signal }),
    // Whether the space may be public under a name, by the rules of a save (needs manage; 429 when asked too often).
    publishName: (name: string, signal?: AbortSignal) =>
      request<PublishNameCheck>(base(`/publishing/name?name=${encodeURIComponent(name)}`), { signal }),
    putPublishing: (input: PublishSection) => request<Publishing>(base('/publishing'), { method: 'PUT', body: input }),
    // Pushes the pages to GitHub Pages now (202; the push runs in the background). 409 `publishing_off` without a
    // target, `publish_too_large`. Needs `manage`.
    publishGithubPages: () => request<GithubPagesState>(base('/publishing/github-pages/publish'), { method: 'POST' }),
    // Templates (docs/api.md, "Templates"). Writing needs `manage`.
    templates: (signal?: AbortSignal) => request<TemplatesResponse>(base('/templates'), { signal }),
    template: (name: string, signal?: AbortSignal) =>
      request<PageTemplate>(base(`/templates/${enc(name)}`), { signal }),
    putTemplate: (name: string, input: PutTemplateInput) =>
      request<PageTemplate>(base(`/templates/${enc(name)}`), { method: 'PUT', body: input }),
    deleteTemplate: (name: string, baseRev: string) =>
      request<void>(base(`/templates/${enc(name)}?baseRev=${enc(baseRev)}`), { method: 'DELETE' }),
    // `template` "" removes the default.
    setFolderTemplate: (folder: string, template: string) =>
      request<TemplateDefaults>(base('/templates/defaults'), { method: 'PUT', body: { folder, template } }),
    setQuickNoteTemplate: (quickNote: string) =>
      request<TemplateDefaults>(base('/templates/defaults'), { method: 'PUT', body: { quickNote } }),
    // The icons and colors of folders, and the presets of the sources (docs/api.md, "Icons, colors...").
    appearance: (signal?: AbortSignal) => request<Appearance>(base('/appearance'), { signal }),
    // "" for the icon and the color takes them away. Needs `write`.
    setFolderStyle: (folder: string, icon: string, color: IconColor | '') =>
      request<FolderStyle>(base('/folders/style'), { method: 'PUT', body: { folder, icon, color } }),
    sources: (signal?: AbortSignal) => request<{ sources: SourceCount[] }>(base('/sources'), { signal }),
    // null goes back to the defaults. Needs `manage`.
    setSourcePresets: (presets: string[] | null) =>
      request<{ presets: string[] | null }>(base('/sources/presets'), { method: 'PUT', body: { presets } }),
    // Gives a field of a type another key, in the type and in every page of it. Needs `manage`.
    renameTypeField: (name: string, input: { baseRev: string; from: string; to: string }) =>
      request<FieldRename>(base(`/types/${enc(name)}/rename-field`), {
        method: 'POST',
        body: input,
      }),
    // `type` "" removes the binding.
    bindFolder: (folder: string, type: string) =>
      request<FolderBinding>(base('/folders/type'), { method: 'PUT', body: { folder, type } }),

    // History: nothing here is asked for until the history panel is open.
    history: (id: string, params: { limit?: number; cursor?: string } = {}, signal?: AbortSignal) => {
      const q = new URLSearchParams()
      if (params.limit) q.set('limit', String(params.limit))
      if (params.cursor) q.set('cursor', params.cursor)
      const qs = q.toString()
      return request<HistoryList>(pageBase(id, `/history${qs ? `?${qs}` : ''}`), { signal })
    },
    version: (id: string, commit: string, signal?: AbortSignal) =>
      request<PageVersion>(pageBase(id, `/versions/${enc(commit)}`), { signal }),

    // The remote repository of the space (accounts mode, owner only).
    getRemote: (signal?: AbortSignal) => request<Remote>(base('/remote'), { signal }),
    remoteKey: (rotate = false) =>
      request<RemoteKey>(base('/remote/key'), { method: 'POST', body: rotate ? { rotate: true } : {} }),
    // 200 with the remote when it is connected within a few seconds, else 202 with the job that goes on with it.
    connectRemote: (input: ConnectRemoteInput) =>
      request<ConnectAnswer>(base('/remote'), { method: 'PUT', body: input }),
    // The latest connection of the space: for who started it and who manages the space; 404 no_connect when there is none.
    connectJob: (signal?: AbortSignal) => request<{ job: Job }>(base('/remote/job'), { signal }),
    // The connection that failed, once more, by who started it: answers as connecting does; 409 credential_needed when
    // its token is no longer kept.
    retryConnect: (startAgain?: boolean) =>
      request<ConnectAnswer>(base('/remote/job/retry'), {
        method: 'POST',
        ...(startAgain && { body: { startAgain } }),
      }),
    disconnectRemote: () => request<void>(base('/remote'), { method: 'DELETE' }),
    syncRemote: () => request<Remote>(base('/remote/sync'), { method: 'POST' }),
    // Moves the space to another storage mode (docs/api.md, "When the mode changes"): its owners, its organization's
    // administrators. 202 with the job for `tenant` and `server`; for `own`, 200 with where the owner connects.
    moveStorage: (mode: StorageMode, attachments?: AttachmentsChoice) =>
      request<StorageMoveAnswer>(base('/storage/move'), {
        method: 'POST',
        body: { mode, ...(attachments ? { attachments } : {}) },
      }),
    // The latest move of the space, for those who may move it (its owners cannot read the administration's jobs);
    // 404 no_move when there is none.
    storageMove: (signal?: AbortSignal) => request<SpaceMove>(base('/storage/move'), { signal }),
    // The attachment repository (docs/api.md, "Server storage"); 404 when the space has none.
    getAssetsRemote: (signal?: AbortSignal) => request<AssetsRemote>(base('/remote/assets'), { signal }),
    connectAssets: (input: ConnectAssetsInput) =>
      request<AssetsRemote>(base('/remote/assets'), { method: 'PUT', body: input }),
    disconnectAssets: () => request<void>(base('/remote/assets'), { method: 'DELETE' }),
    // The attachments the server has no copy of.
    missingAssets: (p: { cursor?: string; limit?: number } = {}, signal?: AbortSignal) => {
      const q = new URLSearchParams()
      if (p.cursor) q.set('cursor', p.cursor)
      if (p.limit) q.set('limit', String(p.limit))
      const qs = q.toString()
      return request<MissingAttachmentList>(base(`/assets/missing${qs ? `?${qs}` : ''}`), { signal })
    },
    // Takes off the list what the server has no copy of; no file and no page is touched.
    removeMissingAssets: () =>
      request<{ removed: number; kept: number }>(base('/assets/missing'), { method: 'DELETE', body: { all: true } }),
    moveAssets: (to?: AssetsPlace) =>
      request<AssetsRemote>(base('/remote/assets/move'), { method: 'POST', ...(to ? { body: { to } } : {}) }),
    // 409 `conflict` without an attachment repository, while a move runs, or when the settings lock attachments to one.
    moveAssetsBack: () => request<AssetsRemote>(base('/remote/assets/move-back'), { method: 'POST' }),
    acceptRemote: (commit: string) => request<Remote>(base('/remote/accept'), { method: 'POST', body: { commit } }),

    // The day's text. `date` is the day where the browser is and `tz` its offset in minutes east of UTC; `skip` asks for another.
    daily: (q: { date: string; skip?: number; lang?: string; tz?: number }, signal?: AbortSignal) => {
      const p = new URLSearchParams({ date: q.date })
      if (q.skip) p.set('skip', String(q.skip))
      if (q.lang) p.set('lang', q.lang)
      if (q.tz !== undefined) p.set('tz', String(q.tz))
      return request<DailyAnswer>(base(`/daily?${p.toString()}`), { signal })
    },
    dailySettings: (signal?: AbortSignal) =>
      request<{ daily: DailySettings | null; inEffect?: boolean }>(base('/daily/settings'), { signal }),
    putDailySettings: (daily: DailySettings | null) =>
      request<{ daily: DailySettings | null; inEffect?: boolean }>(base('/daily/settings'), {
        method: 'PUT',
        body: { daily },
      }),
    // Accounts mode only (the single-user server answers 404).
    dailyPrefs: (signal?: AbortSignal) => request<DailyPrefs>(base('/daily/prefs'), { signal }),
    putDailyPrefs: (input: {
      inherit: boolean
      apis: string[]
      options?: DailyOptionChoice
      sources?: Record<string, DailySpaceSource[]>
    }) => request<DailyPrefs>(base('/daily/prefs'), { method: 'PUT', body: input }),

    // A person's own favorites of the space.
    favorites: (signal?: AbortSignal) => request<FavoriteList>(base('/favorites'), { signal }),
    addFavorite: (ref: FavoriteRef) => request<FavoriteList>(base('/favorites'), { method: 'POST', body: ref }),
    removeFavorite: (ref: FavoriteRef) =>
      request<FavoriteList>(base(`/favorites?kind=${enc(ref.kind)}&target=${enc(ref.target)}`), { method: 'DELETE' }),
    orderFavorites: (items: FavoriteRef[]) =>
      request<FavoriteList>(base('/favorites/order'), { method: 'PUT', body: { items } }),

    reindex: () => request<{ pages: number; ms: number }>(base('/reindex'), { method: 'POST' }),

    // The people of the space (accounts mode). `user` is a member's `userId`.
    members: (signal?: AbortSignal) => request<MembersResponse>(base('/members'), { signal }),
    // Everyone who can reach the space, through their own role or a group, a cursor page at a time.
    effectiveMembers: (params: { q?: string; cursor?: string; limit?: number } = {}, signal?: AbortSignal) => {
      const q = new URLSearchParams()
      if (params.q) q.set('q', params.q)
      if (params.cursor) q.set('cursor', params.cursor)
      if (params.limit) q.set('limit', String(params.limit))
      const qs = q.toString()
      return request<EffectiveMemberList>(base(`/members/effective${qs ? `?${qs}` : ''}`), { signal })
    },
    // Groups as members of the space (shared spaces only).
    addGroup: (groupId: string, role: RoleRef) =>
      request<GroupMember>(base('/groups'), { method: 'POST', body: { groupId, role } }),
    setGroupRole: (groupId: string, role: RoleRef) =>
      request<GroupMember>(base(`/groups/${enc(groupId)}`), { method: 'PATCH', body: { role } }),
    removeGroup: (groupId: string) => request<void>(base(`/groups/${enc(groupId)}`), { method: 'DELETE' }),
    addMember: (username: string, role: RoleRef) =>
      request<Member>(base('/members'), { method: 'POST', body: { username, role } }),
    // Invites an address to a space of the personal home; the answer never says whether it has an account.
    inviteAddress: (email: string, role: AddressInvite['role']) =>
      request<InvitedAnswer>(base('/members'), { method: 'POST', body: { email, role } }),
    withdrawAddress: (id: string) => request<void>(base(`/invited/${enc(id)}`), { method: 'DELETE' }),
    resendAddress: (id: string) =>
      request<AddressInvite>(base(`/invited/${enc(id)}/resend`), { method: 'POST', body: {} }),
    // What may be chosen as a role here: the built-in roles, then the organization's space roles (needs `members`).
    roles: (signal?: AbortSignal) => request<{ roles: SpaceRoleChoice[] }>(base('/roles'), { signal }),
    setMemberRole: (user: string, role: RoleRef) =>
      request<Member>(base(`/members/${enc(user)}`), { method: 'PATCH', body: { role } }),
    // Removing yourself is leaving the space.
    removeMember: (user: string) => request<void>(base(`/members/${enc(user)}`), { method: 'DELETE' }),
  }
}
export type SpaceApi = ReturnType<typeof spaceApi>

// The address of a drop item's file (a download; `inline` asks to show an image, which only a picture is shown as).
export const dropFileUrl = (id: string, inline = false) =>
  `${API_BASE}/drop/${encodeURIComponent(id)}/file${inline ? '?inline=1' : ''}`

export const api = {
  meta: (signal?: AbortSignal) => request<MetaResponse>('/meta', { signal }),
  // In-app feedback (docs/api.md, "Feedback"). The screenshot is uploaded first, as its bytes, and named by its id.
  sendFeedback: (input: FeedbackInput, signal?: AbortSignal) =>
    request<{ id: string }>('/feedback', { method: 'POST', body: input, signal }),
  uploadFeedbackScreenshot: (file: Blob, signal?: AbortSignal) =>
    request<FeedbackUpload>('/feedback/uploads', { method: 'POST', blob: file, signal }),

  // Reporting a page, a space, a person or something public (docs/api.md, "Reports and content rules").
  sendReport: (input: ReportInput, signal?: AbortSignal) =>
    request<ReportSent>('/reports', { method: 'POST', body: input, signal }),

  // The person's exports made in the background (docs/api.md, "Large exports as jobs"): the list with what they may have,
  // and the call that takes one back (a queued or running one is canceled). The file is a plain link, myExportUrl.
  myExports: (signal?: AbortSignal) => request<MyExportList>('/exports', { signal }),
  deleteMyExport: (id: string, signal?: AbortSignal) =>
    request<void>(`/exports/${encodeURIComponent(id)}`, { method: 'DELETE', signal }),
  // Makes the person's account data in the background (accounts mode): 202 with the queued job. It asks to verify again
  // (403 `reverify_required`, which the client answers by itself), and 429 `account_export_limit` (with Retry-After)
  // while one is being made or kept, or once in 24 hours.
  startAccountExport: (signal?: AbortSignal) =>
    request<{ job: MyExport }>('/account/export', { method: 'POST', body: {}, signal }),

  // To-dos with reminders (docs/api.md, "To-dos"): the person's own, across every organization; `tenant` filters the list.
  todos: (state: TodoState, cursor?: string, tenant?: string, signal?: AbortSignal) => {
    const q = new URLSearchParams({ state, limit: '100' })
    if (cursor) q.set('cursor', cursor)
    if (tenant) q.set('tenant', tenant)
    return request<TodoList>(`/todos?${q}`, { signal })
  },
  todosDue: (before: string, signal?: AbortSignal) =>
    request<{ count: number }>(`/todos/due?before=${encodeURIComponent(before)}`, { signal }),
  todoCreate: (input: TodoCreate, signal?: AbortSignal, id?: WriteId) =>
    request<Todo>('/todos', { method: 'POST', body: input, signal, id }),
  todoChange: (id: string, input: TodoChange, signal?: AbortSignal, write?: WriteId) =>
    request<Todo>(`/todos/${encodeURIComponent(id)}`, { method: 'PATCH', body: input, signal, id: write }),
  todoDelete: (id: string, signal?: AbortSignal, write?: WriteId) =>
    request<void>(`/todos/${encodeURIComponent(id)}`, { method: 'DELETE', signal, id: write }),
  todosEmail: (email: boolean, signal?: AbortSignal) =>
    request<{ changed: number }>('/todos/email', { method: 'POST', body: { email }, signal }),
  pageTodo: (space: string, page: string, signal?: AbortSignal) =>
    request<TodoPageAnswer>(`/spaces/${encodeURIComponent(space)}/pages/${encodeURIComponent(page)}/todo`, { signal }),
  pageTodoPut: (space: string, page: string, input: TodoPut, signal?: AbortSignal, id?: WriteId) =>
    request<Todo>(`/spaces/${encodeURIComponent(space)}/pages/${encodeURIComponent(page)}/todo`, {
      method: 'PUT',
      body: input,
      signal,
      id,
    }),
  pageTodoDelete: (space: string, page: string, signal?: AbortSignal, id?: WriteId) =>
    request<void>(`/spaces/${encodeURIComponent(space)}/pages/${encodeURIComponent(page)}/todo`, {
      method: 'DELETE',
      signal,
      id,
    }),

  // The drop area (docs/api.md, "Drop area"). A file is sent as its bytes with its name; it is never part of a path.
  drop: (cursor?: string, signal?: AbortSignal) =>
    request<DropList>(`/drop${cursor ? `?cursor=${encodeURIComponent(cursor)}` : ''}`, { signal }),
  // Only the person's items with these keys (at most 25), in one page.
  dropByKeys: (keys: string[], signal?: AbortSignal) =>
    request<DropList>(`/drop?keys=${keys.map(encodeURIComponent).join(',')}`, { signal }),
  dropAdd: (input: DropInput, signal?: AbortSignal) =>
    request<DropItem>('/drop', { method: 'POST', body: input, signal }),
  // With a `key`, as `dropAdd` has it: a file sent again is answered with the item that is there.
  dropUpload: (
    file: Blob,
    name: string,
    signal?: AbortSignal,
    onProgress?: (loaded: number, total: number) => void,
    key?: string,
  ) =>
    request<DropItem>(`/drop/files?name=${encodeURIComponent(name)}${key ? `&key=${encodeURIComponent(key)}` : ''}`, {
      method: 'POST',
      blob: file,
      signal,
      onProgress,
    }),
  dropPin: (id: string, pinned: boolean, signal?: AbortSignal) =>
    request<DropItem>(`/drop/${encodeURIComponent(id)}`, { method: 'PATCH', body: { pinned }, signal }),
  dropDelete: (id: string, signal?: AbortSignal) =>
    request<void>(`/drop/${encodeURIComponent(id)}`, { method: 'DELETE', signal }),
  dropExpiry: (days: DropExpiryDays, signal?: AbortSignal) =>
    request<{ expiryDays: DropExpiryDays }>('/drop/expiry', { method: 'PUT', body: { days }, signal }),
  dropToInbox: (id: string, signal?: AbortSignal) =>
    request<DropMoved>(`/drop/${encodeURIComponent(id)}/inbox`, { method: 'POST', signal }),

  // --- session and signing in ---
  session: async (signal?: AbortSignal, of: Pick<RequestOptions, 'tenant'> = {}) => {
    const before = currentPersonId()
    const known = learned
    let s: SessionInfo
    for (let read = 1; ; read++) {
      const said = readMarker()
      s = await request<SessionInfo>('/session', { signal, ...of })
      // Nobody, for a cookie that is over: the app may still be somebody's.
      if (s.mode === 'accounts' && !s.user && !s.setup && viewAsId() === null && renewsSession()) {
        const answer = await renewed()
        signal?.throwIfAborted()
        if (answer === 'ok') s = await request<SessionInfo>('/session', { signal, ...of })
        else if (answer === 'offline') throw lostSession()
      }
      // Another tab said who is signed in while this was on its way, and it is not whom the answer names: the answer
      // may be from before. Nothing is written from it, and the session is asked again (not for ever).
      const says = readMarker()
      if (read === 3 || viewAsId() !== null || currentPersonId() !== before) break
      if (says === said || says === (s.user?.id ?? '')) break
    }
    rememberDefaultLanguage(s.defaultLanguage)
    notePlace(s)
    accountsServer = s.mode === 'accounts'
    // (Said before this answer itself is learned from.)
    const latest = learned === known
    // An answer asked for before someone signed in here says nothing of who is signed in now.
    if (s.user && currentPersonId() === before) {
      if (before !== null && s.user.id !== before && viewAsId() === null) personChanged({ ...s, user: s.user })
      else {
        markSignedIn()
        rememberUser(s.user.id)
      }
    }
    if (!s.user && s.mode === 'accounts' && learned === known) nobodyIsIn()
    // The person the app began as is not signed in any more, as any other request would be told. (Elsewhere the session
    // itself says that nobody is: a page that needs no sign-in goes on.)
    if (!s.user && adopted && learned === known && viewAsId() === null) markSignedOut(s.endedReason)
    adopted = false
    // This browser's subscription is one person's: a session of another ends it, on whichever page it is read.
    if (s.mode === 'accounts' && !s.viewAs && latest) void pushBelongsTo(s.user?.id ?? null)
    return s
  },
  // The session's current organization, which a request that names none falls back to (the switcher sets it).
  setSessionTenant: (tenant: string) =>
    request<{ current: string }>('/session/tenant', { method: 'PUT', body: { tenant } }),
  // The ticket to carry this session over to another host of the app (docs/api.md, "An organization's own address"):
  // the address to go to, which makes a session of its own there.
  // `next`: a path inside the app that the target opens once the person has confirmed.
  handoff: (host: string, next?: string) =>
    request<{ url: string }>('/session/handoff', { method: 'POST', body: { host, ...(next ? { next } : {}) } }),
  // Verifying this session for an organization without signing out (docs/api.md, "Security rules per
  // organization"). `start` is the single sign-on's own address, as the session gave it: the answer is where the
  // browser goes, and it comes back to `ret` with the same session.
  verifyStart: (start: string, tenant: string, ret: string) =>
    request<{ url: string }>(start.replace(/^\/api/, ''), {
      method: 'POST',
      body: { intent: 'verify', tenant, return: ret },
    }),
  verifyPasskeyBegin: (tenant: string) =>
    request<PasskeyCeremony>('/session/verify/passkey/begin', { method: 'POST', body: { tenant } }),
  verifyPasskeyFinish: (ceremony: string, credential: unknown) =>
    request<void>(`/session/verify/passkey/finish?ceremony=${enc(ceremony)}`, { method: 'POST', body: credential }),
  // Emergency entry to an organization that requires its single sign-on (docs/api.md, "Emergency accounts"): its own
  // request, which no ordinary verification becomes.
  emergencyBegin: (tenant: string) =>
    request<PasskeyCeremony>('/session/emergency/begin', { method: 'POST', body: { tenant } }),
  emergencyFinish: (ceremony: string, credential: unknown) =>
    request<void>(`/session/emergency/finish?ceremony=${enc(ceremony)}`, { method: 'POST', body: credential }),
  setup: async (input: { token: string; name?: string; password: string; captcha?: CaptchaAnswer }) => {
    const r = await request<SignInAnswer>('/setup', { method: 'POST', body: input })
    markSignedIn()
    rememberUser(r.user.id)
    return r
  },
  // Where an address signs in: about its domain only, never an account; a username gets null.
  discover: (email: string) =>
    request<{ sso: DiscoveredSSO | null }>('/auth/discover', { method: 'POST', body: { email } }),
  login: async (input: { identifier: string; password: string; captcha?: CaptchaAnswer; tenant?: string }) => {
    const r = await request<SignInAnswer>('/login', { method: 'POST', body: input })
    markSignedIn()
    rememberUser(r.user.id)
    return r
  },
  // Signing in with a mailed code (docs/api.md, "Signing in with a mailed code"). `begin` answers the same for every
  // address; `finish` signs in, or answers the sign-up an address no account has may go on to; `signup` makes it.
  // With `route` (the page's Continue), an address whose domain routes to a single sign-on is answered with where, and
  // no code goes out: one request for the step after the address.
  emailCodeBegin: (input: {
    email: string
    tenant?: string
    lang?: string
    captcha?: CaptchaAnswer
    route?: boolean
  }) => request<EmailCodeSent | EmailCodeRouted>('/auth/email/begin', { method: 'POST', body: input }),
  emailCodeFinish: async (input: { email: string; code: string; tenant?: string }) => {
    const r = await request<EmailCodeFinishAnswer>('/auth/email/finish', { method: 'POST', body: input })
    if (!r.signup) {
      markSignedIn()
      rememberUser(r.user.id)
    }
    return r
  },
  emailSignup: async (input: EmailSignupInput) => {
    const r = await request<EmailSignupAnswer>('/auth/email/signup', { method: 'POST', body: input })
    // A request to join signs nobody in.
    if (!r.request) {
      markSignedIn()
      rememberUser(r.user.id)
    }
    return r
  },
  // Agrees to the terms of one layer at the version the refusal named (409 conflict: they changed again).
  acceptTerms: (layer: string, version: string) =>
    request<{ layer: string; version: string; at: string }>('/account/terms', {
      method: 'POST',
      body: { layer, version },
    }),
  // Ends the session. A session made through a SAML provider that has a logout service of its own answers where to
  // go on to sign out there (a signed request): that address, else null.
  // In an app it is the app's sign-in that ends, and this session with it. `keep`: texts that are on no server stay on this
  // device, whoever typed them (editor/unsentOf, `textsStay`). `changes`: what becomes of those in the spaces kept there.
  // `everything`: the person has all of it deleted, of which nothing can be shown.
  logout: async (keep: boolean, changes?: LeaveChanges, everything?: boolean): Promise<string | null> => {
    if (signsOutByShell()) {
      await signOutByShell(keep, changes, everything).catch((e: { code?: unknown } | null) => {
        const unsent = e?.code === 'unsent'
        const refused = typeof e?.code === 'string' ? e.code : undefined
        const why = refused === 'newer' ? apiErrorText('newer', {}) : unsent ? tk.signOut.unsent : undefined
        throw Object.assign(new ApiError(0, 'unknown', why ?? t.auth.failed), { unsent, refused })
      })
      forgetLastAccount()
      rememberUser(null)
      return null
    }
    const r = await request<{ idpLogout?: string } | undefined>('/logout', { method: 'POST' })
    // On purpose: the browser forgets who it was too (a session that ended by itself keeps it).
    forgetLastAccount()
    rememberUser(null)
    return typeof r?.idpLogout === 'string' && r.idpLogout.startsWith('https://') ? r.idpLogout : null
  },
  // What the sign-in page draws: the enabled providers, the mode in effect and whether passkeys work.
  providers: (signal?: AbortSignal, tenant?: string) =>
    request<AuthProviders>(`/auth/providers${tenant ? `?tenant=${enc(tenant)}` : ''}`, { signal }),
  // Whether a captcha is needed now, and the challenge when it is. `account` matters for `login` only; `tenant` (a
  // slug) is the organization the form is opened for, whose captcha settings apply (absent: the site's).
  captcha: (ctx: CaptchaContext, account?: string, tenant?: string, signal?: AbortSignal) =>
    request<CaptchaChallenge>(
      `/captcha?ctx=${enc(ctx)}${account ? `&account=${enc(account)}` : ''}${tenant ? `&tenant=${enc(tenant)}` : ''}`,
      { signal },
    ),
  // Setup, invite and link carry a token or a session, so they ask for the address with a POST; a login is a plain navigation (see `providerStartUrl`).
  providerStart: (
    kind: ProviderKind,
    slug: string,
    input: { intent: ProviderIntent; token?: string; return?: string },
  ) => request<{ url: string }>(`/auth/${enc(kind)}/${enc(slug)}/start`, { method: 'POST', body: input }),
  passkeyBegin: (username?: string) =>
    request<PasskeyCeremony>('/auth/passkey/begin', { method: 'POST', body: username ? { username } : {} }),
  passkeyFinish: async (ceremony: string, ret: string, credential: unknown) => {
    const r = await request<SignInAnswer & { return: string }>(
      `/auth/passkey/finish?ceremony=${enc(ceremony)}&return=${enc(ret)}`,
      { method: 'POST', body: credential },
    )
    markSignedIn()
    rememberUser(r.user.id)
    return r
  },

  // --- account ---
  account: (signal?: AbortSignal) => request<AccountInfo>('/account', { signal }),
  // The person's own sign-ins, the one last used first; ending one, and every one but this.
  accountSessions: (signal?: AbortSignal) => request<{ sessions: AccountSession[] }>('/account/sessions', { signal }),
  endAccountSession: (id: string) => request<void>(`/account/sessions/${enc(id)}`, { method: 'DELETE' }),
  endOtherAccountSessions: () => request<{ ended: number }>('/account/sessions', { method: 'DELETE' }),
  // The caller's own spaces, bytes and pages against their limits (3.3): stored numbers, nothing is measured for the request.
  accountUsage: (signal?: AbortSignal) => request<AccountUsage>('/account/usage', { signal }),
  // null: a server from before there was such a list.
  accountUsageSpaces: (signal?: AbortSignal) =>
    request<UsageSpaces>('/account/usage/spaces', { signal }).catch((e: unknown) => {
      if (e instanceof ApiError && e.status === 404) return null
      throw e
    }),
  // Finding a group by part of its name, to add it to a space: names only.
  findGroups: (q: string, signal?: AbortSignal) =>
    request<{ groups: GroupRef[] }>(`/groups?q=${enc(q)}&limit=20`, { signal }),
  updateAccount: (input: { name?: string; username?: string; email?: string; lang?: string }) =>
    request<{ user: User; emailPending?: string }>('/account', { method: 'PATCH', body: input }),
  // The first password or another: the server asks for a verification made for it, every time.
  changePassword: (password: string) => request<void>('/account/password', { method: 'POST', body: { new: password } }),
  // The person's picture (docs/api.md, "A person's avatar"): the image as the body, or the one their GitHub account has
  // (fetched once by the server); removing it goes back to the initials.
  setAvatar: (file: Blob) =>
    request<{ avatar: Avatar }>('/account/avatar', { method: 'PUT', blob: file, contentType: file.type }),
  takeAvatarFrom: (provider: string) =>
    request<{ avatar: Avatar }>('/account/avatar', { method: 'PUT', body: { from: { provider } } }),
  removeAvatar: () => request<void>('/account/avatar', { method: 'DELETE' }),
  // The person's accounts at providers (one per provider: a sign-in, repositories, or both), and the providers they may
  // connect repositories at. `provider` is the provider's id (its slug, for a site provider).
  accountLinks: (signal?: AbortSignal) =>
    request<{ links: Link[]; providers: Provider[] }>('/account/links', { signal }),
  startLink: (provider: string, ret?: string) =>
    // In an app: a ticket, which the app takes to the provider.
    request<{ url: string } | { link: string; provider: string }>(`/account/links/${enc(provider)}/start`, {
      method: 'POST',
      body: { purpose: 'signin', ...(ret ? { return: ret } : {}) },
    }),
  removeLink: (id: string) => request<void>(`/account/links/${enc(id)}`, { method: 'DELETE' }),
  // Verifying the session again (docs/api.md, "Re-verification for high-risk actions"): the state, then each way. With a purpose, it is made for that act alone.
  reverifyState: () => request<ReverifyState>('/session/reverify'),
  reverifyPassword: (password: string, purpose?: ReverifyPurpose) =>
    request<ReverifyState>('/session/reverify/password', { method: 'POST', body: { password, purpose } }),
  reverifyPasskeyBegin: (purpose?: ReverifyPurpose) =>
    request<PasskeyCeremony>('/session/reverify/passkey/begin', { method: 'POST', body: { purpose } }),
  reverifyPasskeyFinish: (ceremony: string, credential: unknown) =>
    request<ReverifyState>(`/session/reverify/passkey/finish?ceremony=${enc(ceremony)}`, {
      method: 'POST',
      body: credential,
    }),
  reverifyEmailBegin: (purpose?: ReverifyPurpose) =>
    request<{ sent: boolean; address: string; expires: string }>('/session/reverify/email/begin', {
      method: 'POST',
      body: { purpose },
    }),
  reverifyEmailFinish: (code: string) =>
    request<ReverifyState>('/session/reverify/email/finish', { method: 'POST', body: { code } }),
  // At a linked provider, for the session that asks: where to send the browser, or in an app a ticket (as startLink).
  startReverifySignIn: (provider: string, purpose: ReverifyPurpose, ret: string) =>
    request<{ url: string } | { link: string; provider: string }>('/session/reverify/signin/start', {
      method: 'POST',
      body: { provider, purpose, return: ret },
    }),
  // Registering a passkey: a ceremony, the browser's credential, then the list as it is.
  passkeyRegisterBegin: (name: string) =>
    request<PasskeyCeremony>('/account/passkeys/begin', { method: 'POST', body: { name } }),
  passkeyRegisterFinish: (ceremony: string, credential: unknown) =>
    request<{ passkeys: Passkey[] }>(`/account/passkeys/finish?ceremony=${enc(ceremony)}`, {
      method: 'POST',
      body: credential,
    }),
  renamePasskey: (id: string, name: string) =>
    request<Passkey>(`/account/passkeys/${enc(id)}`, { method: 'PATCH', body: { name } }),
  removePasskey: (id: string) => request<void>(`/account/passkeys/${enc(id)}`, { method: 'DELETE' }),

  // --- API tokens ---
  // What each setting that a space or a person can change comes to for the caller, and who keeps it from changing (3.3).
  settings: (space?: string, signal?: AbortSignal) =>
    request<MySettings>(`/settings${space ? `?space=${enc(space)}` : ''}`, { signal }),
  tokens: (signal?: AbortSignal) => request<{ tokens: ApiToken[] }>('/account/tokens', { signal }),
  // `expiresInDays` 0 is a token that never expires; left out, 90 days.
  // `tenant` is the organization (or the personal home) the token is bound to; left out, the current one.
  createToken: (input: {
    name: string
    access: TokenAccess
    spaces: string[]
    expiresInDays?: number
    tenant?: string
  }) => request<CreatedToken>('/account/tokens', { method: 'POST', body: input }),
  revokeToken: (id: string) => request<void>(`/account/tokens/${enc(id)}`, { method: 'DELETE' }),

  // --- the notification center and the person's own preferences ---
  notifications: (params: NotificationsParams = {}, signal?: AbortSignal) => {
    const q = new URLSearchParams()
    if (params.kind) q.set('kind', params.kind)
    if (params.unread) q.set('unread', '1')
    if (params.cursor) q.set('cursor', params.cursor)
    if (params.limit) q.set('limit', String(params.limit))
    const qs = q.toString()
    return request<NotificationList>(`/notifications${qs ? `?${qs}` : ''}`, { signal })
  },
  unreadNotifications: (signal?: AbortSignal) =>
    request<{ count: number; bars?: AnnouncementBar[] }>('/notifications/unread', { signal, background: true }),
  markNotificationsRead: (ids: string[]) =>
    request<{ unread: number }>('/notifications/read', { method: 'POST', body: { ids } }),
  markAllNotificationsRead: (kind?: string) =>
    request<{ unread: number }>('/notifications/read-all', { method: 'POST', body: kind ? { kind } : {} }),
  // The person's own preferences, kept in their personal space (never the database); null values remove a key.
  prefs: (signal?: AbortSignal) => request<PrefsAnswer>('/prefs', { signal }),
  patchPrefs: (set: Record<string, unknown>) =>
    request<{ personal: boolean }>('/prefs', { method: 'PATCH', body: { set } }),

  // --- connected apps (OAuth grants) and the consent page ---
  // 404 when the server has no authorization server (no public address, or MCP is off).
  grants: (signal?: AbortSignal) => request<{ grants: Grant[] }>('/account/grants', { signal }),
  revokeGrant: (id: string) => request<void>(`/account/grants/${enc(id)}`, { method: 'DELETE' }),
  consent: (req: string, signal?: AbortSignal) => request<ConsentInfo>(`/oauth/consent?req=${enc(req)}`, { signal }),
  decideConsent: (input: ConsentDecision) =>
    request<{ redirect: string }>('/oauth/consent', { method: 'POST', body: input }),

  // --- users and invites (administrators) ---
  // --- registration, email verification and password reset (3.3) ---
  registerInfo: (tenant?: string, signal?: AbortSignal) =>
    request<RegisterInfo>(`/register${tenant ? `?tenant=${enc(tenant)}` : ''}`, { signal }),
  register: (input: RegisterInput) => request<{ sent: boolean }>('/register', { method: 'POST', body: input }),
  registerConfirm: async (token: string) => {
    const r = await request<RegisterConfirmAnswer>('/register/confirm', { method: 'POST', body: { token } })
    // A request to join signs nobody in.
    if (!r.request) {
      markSignedIn()
      rememberUser(r.user.id)
    }
    return r
  },
  // The waiting page of a sign-up that asked to join an organization (3.6 d5): the registration link's token shows the
  // request, and withdraws it.
  joinStatus: (token: string, signal?: AbortSignal) =>
    request<JoinStatus>('/register/request', { method: 'POST', body: { token }, signal }),
  withdrawJoin: (token: string) =>
    request<JoinStatus>('/register/request/withdraw', { method: 'POST', body: { token } }),
  // More than one address (accounts.multipleEmails): add one (a link is sent to it), send its link again, make a
  // verified one primary, remove one that is not.
  addEmail: (email: string, lang?: string) =>
    request<{ sent: boolean }>('/account/emails', { method: 'POST', body: lang ? { email, lang } : { email } }),
  resendEmailVerify: (email: string, lang?: string) =>
    request<{ sent: boolean }>('/account/emails/verify', { method: 'POST', body: lang ? { email, lang } : { email } }),
  makePrimaryEmail: (email: string) =>
    request<{ user: User }>('/account/emails/primary', { method: 'POST', body: { email } }),
  removeEmail: (email: string) => request<void>(`/account/emails/${enc(email)}`, { method: 'DELETE' }),
  requestEmailVerify: (lang?: string) =>
    request<{ sent: boolean }>('/account/email/verify', { method: 'POST', body: lang ? { lang } : {} }),
  // By the token in the link of an invitation's mail: no more of them to that address, or again.
  stopInvitationMail: (token: string, stop: boolean) =>
    request<void>('/mail/stop', { method: 'POST', body: { token, stop } }),
  confirmEmail: (token: string) => request<void>('/email/confirm', { method: 'POST', body: { token } }),
  forgotPassword: (input: { tenant?: string; login: string; captcha?: CaptchaAnswer; lang?: string }) =>
    request<{ sent: boolean }>('/password/forgot', { method: 'POST', body: input }),
  checkReset: (token: string, signal?: AbortSignal) =>
    request<{ username: string; expires: string }>('/password/reset/check', {
      method: 'POST',
      body: { token },
      signal,
    }),
  resetPassword: (token: string, password: string) =>
    request<void>('/password/reset', { method: 'POST', body: { token, password } }),
  checkInvite: (token: string, captcha?: CaptchaAnswer, signal?: AbortSignal) =>
    request<InviteCheck>('/invites/check', {
      method: 'POST',
      body: { token, ...(captcha ? { captcha } : {}) },
      signal,
    }),
  beginInviteCode: (token: string, lang?: string) =>
    request<EmailCodeSent>('/invites/code/begin', { method: 'POST', body: { token, ...(lang ? { lang } : {}) } }),
  finishInviteCode: (token: string, code: string) =>
    request<InviteCodeAnswer>('/invites/code/finish', { method: 'POST', body: { token, code } }),
  acceptInvite: async (input: { token: string; name?: string; password: string; captcha?: CaptchaAnswer }) => {
    const r = await request<SignInAnswer>('/invites/accept', { method: 'POST', body: input })
    markSignedIn()
    rememberUser(r.user.id)
    return r
  },

  // --- spaces ---
  spaces: (signal?: AbortSignal, quiet?: boolean) => request<{ spaces: SpaceInfo[] }>('/spaces', { signal, quiet }),
  // The text searched over every space the person may read, by space (docs/api.md, "Searching every space"). `cursor`
  // is the `next` of the answer before: it goes on with the spaces that one did not reach.
  searchAll: (q: string, cursor?: string, signal?: AbortSignal) => {
    const p = new URLSearchParams({ q })
    if (cursor) p.set('cursor', cursor)
    return request<SearchAll>(`/search?${p.toString()}`, { signal })
  },
  // The organization a space is in, for a link to a space of another organization of the person's (docs/api.md,
  // "GET /api/spaces/{space}/tenant"); a space they cannot read, or whose organization they are not in, is a 404.
  spaceTenant: (space: string, signal?: AbortSignal, quiet?: boolean) =>
    request<{ tenant: string }>(`/spaces/${enc(space)}/tenant`, { signal, quiet }),
  // `sync` makes the space's repository on a provider too (docs/api.md, "Spaces and remotes").
  createSpace: (
    name: string,
    inbox?: string,
    sync?: NewSync,
    mode?: 'server' | 'own' | 'tenant' | 'site',
    general?: GeneralAccess,
  ) =>
    request<SpaceInfo>('/spaces', {
      method: 'POST',
      body: {
        name,
        ...(inbox === undefined ? {} : { inbox }),
        ...(general === undefined ? {} : { general }),
        ...(sync === undefined && mode === undefined
          ? {}
          : { storage: { ...(mode === undefined ? {} : { mode }), ...(sync === undefined ? {} : { sync }) } }),
      },
    }),

  // The engine of several local spaces (docs/api.md, "Several spaces (--data)"): a new space of its own, or the
  // folder `path` made one. The name is optional only with a path (the folder's own name is then used).
  createLocalSpace: (input: { name?: string; inbox?: string; path?: string }) =>
    request<SpaceInfo>('/spaces', { method: 'POST', body: input }),
  // Takes the space out of the engine; its folder stays unless `deleteFiles` (only for one the engine made).
  removeSpace: (id: string, deleteFiles: boolean) =>
    request<void>(`/spaces/${enc(id)}${deleteFiles ? '?files=delete' : ''}`, { method: 'DELETE' }),

  // --- repositories at a provider (accounts mode; docs/api.md, "Linked accounts") ---
  connections: (signal?: AbortSignal) =>
    request<{ providers: Provider[]; remoteHosts?: RemoteHost[] }>('/account/links', { signal }),
  // The address to send the browser to; the platform sends it back to `return` (a path of this site).
  // `install` sends them to the App's installation page, which authorizes them in the same flow; without it, to the authorization page alone.
  connectionStart: (provider: string, ret?: string, install?: boolean) =>
    request<{ url: string }>(`/account/links/${enc(provider)}/start`, {
      method: 'POST',
      body: { purpose: 'repos', ...(ret ? { return: ret } : {}), ...(install ? { install: true } : {}) },
    }),
  // Drops the repository tokens of the person's link at the provider (a sign-in at it stays).
  connectionDisconnect: async (provider: string) => {
    const madeFor = keepMadeFor()
    const { links } = await api.accountLinks()
    const link = links.find((l) => l.providerId === provider && l.repos)
    if (link) await madeFor(() => request<void>(`/account/links/${enc(link.id)}/repos`, { method: 'DELETE' }))
  },
  connectionDismissLeftover: (provider: string, repoId: number) =>
    request<void>(`/account/leftovers/${enc(provider)}/${repoId}`, { method: 'DELETE' }),
  // recheck: the first page, after the server forgets what it remembered about this person ("the App is not installed there").
  connectionOwners: (provider: string, cursor?: string, signal?: AbortSignal, recheck = false) =>
    request<CursorPage<ConnectionOwner>>(
      `/account/links/${enc(provider)}/owners${cursor ? `?cursor=${enc(cursor)}` : recheck ? '?recheck=true' : ''}`,
      { signal },
    ),
  connectionRepos: (
    provider: string,
    which: { installation: number } | { mine: true },
    cursor?: string,
    signal?: AbortSignal,
  ) => {
    const q = new URLSearchParams(
      'installation' in which ? { installation: String(which.installation) } : { mine: 'true' },
    )
    if (cursor) q.set('cursor', cursor)
    return request<CursorPage<ConnectionRepo>>(`/account/links/${enc(provider)}/repos?${q.toString()}`, { signal })
  },
  // Pins a space for the caller, or unpins it (docs/api.md, "Pinned and recent spaces"). 409 pin_limit at 20 pins.
  pinSpace: (id: string) => request<void>(`/spaces/${enc(id)}/pin`, { method: 'PUT' }),
  unpinSpace: (id: string) => request<void>(`/spaces/${enc(id)}/pin`, { method: 'DELETE' }),
  // A space open to its organization (docs/api.md, "Sharing: a space open to its organization").
  openedSpace: (id: string, signal?: AbortSignal, quiet?: boolean) =>
    request<{ space: SpaceInfo }>(`/spaces/${enc(id)}`, { signal, quiet }),
  openSpaces: (params: { q?: string; cursor?: string }, signal?: AbortSignal) => {
    const p = new URLSearchParams()
    if (params.q) p.set('q', params.q)
    if (params.cursor) p.set('cursor', params.cursor)
    const qs = p.toString()
    return request<OpenSpaceList>(`/spaces/open${qs ? `?${qs}` : ''}`, { signal })
  },
  addSpace: (id: string) => request<void>(`/spaces/${enc(id)}/added`, { method: 'PUT' }),
  unaddSpace: (id: string) => request<void>(`/spaces/${enc(id)}/added`, { method: 'DELETE' }),
  sharing: (id: string, signal?: AbortSignal) => request<SpaceSharing>(`/spaces/${enc(id)}/sharing`, { signal }),
  setSharing: (id: string, general: GeneralAccess) =>
    request<SpaceSharing>(`/spaces/${enc(id)}/sharing`, { method: 'PUT', body: general }),
  // One page and its link (docs/api.md, "Sharing one page, and links").
  pageSharing: (space: string, page: string, signal?: AbortSignal) =>
    request<PageSharing>(pageSharingPath(space, page), { signal }),
  setPageSharing: (space: string, page: string, change: PageSharingChange) =>
    request<PageSharing>(pageSharingPath(space, page), { method: 'PUT', body: change }),
  // `ends` is an RFC 3339 moment, or null for no end.
  setPageLinkEnds: (space: string, page: string, ends: string | null) =>
    request<PageSharing>(`${pageSharingPath(space, page)}/link`, { method: 'PATCH', body: { ends } }),
  renewPageLink: (space: string, page: string) =>
    request<PageSharing>(`${pageSharingPath(space, page)}/link/renew`, { method: 'POST' }),
  pageOpeners: (space: string, page: string, cursor = '', signal?: AbortSignal) =>
    request<PageOpeners>(`${pageSharingPath(space, page)}/opened${cursor ? `?cursor=${enc(cursor)}` : ''}`, {
      signal,
    }),
  blockPageOpener: (space: string, page: string, user: string) =>
    request<void>(`${pageSharingPath(space, page)}/blocked/${enc(user)}`, { method: 'PUT' }),
  unblockPageOpener: (space: string, page: string, user: string) =>
    request<void>(`${pageSharingPath(space, page)}/blocked/${enc(user)}`, { method: 'DELETE' }),
  // The link of a whole space (docs/api.md, "A whole space by its link"): as a page's.
  setSpaceLinkEnds: (space: string, ends: string | null) =>
    request<SpaceSharing>(`/spaces/${enc(space)}/sharing/link`, { method: 'PATCH', body: { ends } }),
  renewSpaceLink: (space: string) =>
    request<SpaceSharing>(`/spaces/${enc(space)}/sharing/link/renew`, { method: 'POST' }),
  spaceOpeners: (space: string, cursor = '', signal?: AbortSignal) =>
    request<PageOpeners>(`/spaces/${enc(space)}/sharing/opened${cursor ? `?cursor=${enc(cursor)}` : ''}`, { signal }),
  blockSpaceOpener: (space: string, user: string) =>
    request<void>(`/spaces/${enc(space)}/sharing/blocked/${enc(user)}`, { method: 'PUT' }),
  unblockSpaceOpener: (space: string, user: string) =>
    request<void>(`/spaces/${enc(space)}/sharing/blocked/${enc(user)}`, { method: 'DELETE' }),
  // Gives up what the link of the space gave.
  leaveSharedSpace: (space: string) => request<void>(`/shared/${enc(space)}/me`, { method: 'DELETE' }),
  findPagePeople: (space: string, page: string, q: string, signal?: AbortSignal) =>
    request<{ people: FoundPerson[] }>(`${pageSharingPath(space, page)}/find?q=${enc(q)}`, { signal }),
  addPagePeople: (space: string, page: string, people: PersonToAdd[], access: PageLevel) =>
    request<PageSharing>(`${pageSharingPath(space, page)}/people`, { method: 'POST', body: { people, access } }),
  setPagePerson: (space: string, page: string, user: string, access: PageLevel) =>
    request<PageSharing>(`${pageSharingPath(space, page)}/people/${enc(user)}`, { method: 'PATCH', body: { access } }),
  removePagePerson: (space: string, page: string, user: string) =>
    request<PageSharing>(`${pageSharingPath(space, page)}/people/${enc(user)}`, { method: 'DELETE' }),
  setPageInvite: (space: string, page: string, id: string, access: PageLevel) =>
    request<PageSharing>(`${pageSharingPath(space, page)}/invited/${enc(id)}`, { method: 'PATCH', body: { access } }),
  removePageInvite: (space: string, page: string, id: string) =>
    request<PageSharing>(`${pageSharingPath(space, page)}/invited/${enc(id)}`, { method: 'DELETE' }),
  resendPageInvite: (space: string, page: string, id: string) =>
    request<PageSharing>(`${pageSharingPath(space, page)}/invited/${enc(id)}/resend`, { method: 'POST' }),
  // The key goes into the body of this one request and nowhere else.
  // Quiet, these: a refusal is about this link or this page, which its own page says, and nothing about the
  // session or an organization of the app behind it. Nor are they made for an organization.
  openLink: (link: string, key: string) =>
    request<OpenedLink>(`/links/${enc(link)}/open`, { method: 'POST', body: { key }, quiet: true, tenant: null }),
  sharedPage: (space: string, page: string, signal?: AbortSignal) =>
    request<SharedPage | SharedRedirect | SharedInvited>(sharedPath(space, page), {
      signal,
      quiet: true,
      tenant: null,
    }),
  sharedPageState: (space: string, page: string, signal?: AbortSignal) =>
    request<SharedPageState | SharedRedirect>(`${sharedPath(space, page)}/state`, {
      signal,
      quiet: true,
      tenant: null,
      background: true,
    }),
  sharedPages: (cursor = '', signal?: AbortSignal) =>
    request<SharedList>(`/shared${cursor ? `?cursor=${enc(cursor)}` : ''}`, { signal }),
  leaveSharedPage: (space: string, page: string) =>
    request<void>(`${sharedPath(space, page)}/me`, { method: 'DELETE' }),
  // Changing a page that is shared (docs/api.md, "Editing a page that is shared").
  putSharedDraft: (space: string, page: string, input: SharedDraftInput, opts: { keepalive?: boolean } = {}) =>
    request<DraftReceipt>(`${sharedPath(space, page)}/draft`, {
      method: 'PUT',
      body: input,
      keepalive: opts.keepalive,
      quiet: true,
      tenant: null,
    }),
  // Without `rev` for a page that is gone.
  deleteSharedDraft: (space: string, page: string, version: string, rev?: string) =>
    request<void>(`${sharedPath(space, page)}/draft?version=${enc(version)}${rev ? `&rev=${enc(rev)}` : ''}`, {
      method: 'DELETE',
      quiet: true,
      tenant: null,
    }),
  commitSharedPage: (space: string, page: string, version: string) =>
    request<SharedPage>(`${sharedPath(space, page)}/commit`, {
      method: 'POST',
      body: { version },
      quiet: true,
      tenant: null,
    }),
  uploadSharedAsset: (space: string, page: string, file: Blob, name: string) =>
    request<UploadedAsset>(`${sharedPath(space, page)}/assets?name=${enc(name)}`, {
      method: 'POST',
      blob: file,
      quiet: true,
      tenant: null,
    }),
  // Editing without an account (docs/api.md, "Editing without signing in"): a place among those who edit.
  enterAsGuest: (space: string, page: string, captcha?: CaptchaAnswer) =>
    request<{ storeAfter: number }>(`${sharedPath(space, page)}/guest`, {
      method: 'POST',
      body: captcha ? { captcha } : {},
      quiet: true,
      tenant: null,
    }),
  spaceGuests: (space: string, signal?: AbortSignal) =>
    request<{ items: GuestTextsOfPage[] }>(`/spaces/${enc(space)}/guests`, { signal }),
  pageGuests: (space: string, page: string, signal?: AbortSignal) =>
    request<PageGuests>(pageGuestsPath(space, page), { signal }),
  allowMoreGuests: (space: string, page: string) =>
    request<void>(`${pageGuestsPath(space, page)}/more`, { method: 'POST' }),
  deleteGuestText: (space: string, page: string, id: string, version: string) =>
    request<void>(`${pageGuestsPath(space, page)}/held/${enc(id)}?version=${enc(version)}`, { method: 'DELETE' }),
  adminGuestTexts: (signal?: AbortSignal) =>
    request<{ items: GuestTextsOfSpace[]; full: boolean; at: string }>('/admin/guests/held', { signal }),
  adminClearGuestTexts: (space: string, until: string) =>
    request<{ deleted: number }>(`/admin/guests/held?space=${enc(space)}&until=${enc(until)}`, { method: 'DELETE' }),
  acceptPageInvite: (space: string, page: string) =>
    request<void>(`${sharedPath(space, page)}/accept`, { method: 'POST' }),
  declinePageInvite: (space: string, page: string) =>
    request<void>(`${sharedPath(space, page)}/accept`, { method: 'DELETE' }),
  renameSpace: (id: string, name: string) =>
    request<SpaceInfo>(`/spaces/${enc(id)}`, { method: 'PATCH', body: { name } }),
  // Either field or both; the server refuses a body with neither.
  updateSpace: (id: string, patch: { name?: string; inbox?: string }) =>
    request<SpaceInfo>(`/spaces/${enc(id)}`, { method: 'PATCH', body: patch }),

  // A space's icon (docs/api.md, "A space's icon"): an emoji or an icon's name as JSON, or the image as the body; the
  // answer is the icon the space has now (an image's address changes with it). Removing goes back to the default.
  setSpaceIcon: (id: string, icon: { emoji: string } | { icon: string; color?: IconColor }) =>
    request<{ icon: SpaceIcon | null }>(`/spaces/${enc(id)}/icon`, { method: 'PUT', body: icon }),
  setSpaceIconImage: (id: string, file: Blob) =>
    request<{ icon: SpaceIcon | null }>(`/spaces/${enc(id)}/icon`, {
      method: 'PUT',
      blob: file,
      contentType: file.type,
    }),
  removeSpaceIcon: (id: string) => request<void>(`/spaces/${enc(id)}/icon`, { method: 'DELETE' }),

  // --- administration (administrators, accounts mode) ---
  // One space as the list has it; 404 for an id that is no space.
  adminSpace: (id: string, signal?: AbortSignal) => request<AdminSpace>(`/admin/spaces/${enc(id)}`, { signal }),
}

// Where a sign-in button goes: a full-page navigation (docs/api.md, "Starting").
// `hint` is the address of the person coming back, for the provider's `login_hint`.
export const providerStartUrl = (kind: ProviderKind, slug: string, ret: string, hint?: string) =>
  `${API_BASE}/auth/${enc(kind)}/${enc(slug)}/start?return=${enc(ret)}${hint ? `&login_hint=${enc(hint)}` : ''}`
