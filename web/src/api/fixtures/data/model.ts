// What a fixture server holds: plain typed records, declared here and filled by `createData`. Nothing in this file
// decides anything; the routes read and write these arrays.

import { createAnnouncing, type AnnouncementRec, type AnnouncingData } from './announcements.ts'
import type {
  CaptchaProvider,
  ConsentInfo,
  DiscoveredSSO,
  EndedReason,
  Favorite,
  FolderBinding,
  HandledBy,
  InviteAccount,
  InviteProof,
  JoinStatus,
  JoinableOrg,
  KeptReason,
  PageMeta,
  PageTemplate,
  PageType,
  Permission,
  Problem,
  PublishSection,
  RegistrationMode,
  RemovedAttachment,
  SavedView,
  SessionHost,
  SettingsNotice,
  SpaceInfo,
  SpaceRole,
  TemplateDefaults,
  TenantVerify,
} from '../../types.ts'
import { createAdminData, type AdminData } from './admin.ts'
import { createArea, type AreaData } from './area.ts'
import type { SharingAccess } from './sharing.ts'
import { createDrop, type DropStore } from './drop.ts'
import { createTodos, type TodoStore } from './todos.ts'
import { createPush, type PushStore } from './push.ts'
import type { GeneralWho, PageLevel, MyExport } from '../../types.ts'
import { DEMO_EMPTY_FOLDERS, DEMO_NAME, DEMO_PAGES, DEMO_TAG_COLORS } from './demo.ts'
import { DEMO_SINGLE_USER, DEMO_ADMIN, SETUP_TOKEN, type UserRec } from './people.ts'
import type { ReverifyRec } from '../routes/reverify.ts'

export interface StoredPage {
  id: string
  folder: string
  // The file's name in its folder, made from the title when the page is written.
  file: string
  meta: PageMeta
  body: string
  // Milliseconds; the answer says it as RFC 3339.
  updated: number
  // Who last committed the page and when (milliseconds); absent for a page not committed yet.
  editor?: { name: string; at: number }
}

// A version of a page (a commit that changed its file), kept by the history routes (routes/history.ts).
export interface VersionRec {
  commit: string
  // Milliseconds; the answer says it as RFC 3339.
  time: number
  author: string
  change: 'add' | 'edit' | 'move' | 'delete'
  via?: 'mcp' | 'token' | 'offline' | 'link'
  path: string
  meta: PageMeta
  body: string
}

export interface DraftRec {
  // Given with what others saved since its base in it. The fixture does not merge by itself: a test says so.
  merged?: true
  version: string
  baseRev: string
  meta: PageMeta
  body: string
  updated: number
  // When the draft was first stored on this base.
  first: number
}

export interface SpaceData {
  info: SpaceInfo
  // The tenant the space is in; absent: the personal home (the default tenant).
  tenant?: string
  // What everyone in the organization may do here, as it is stored for the space (absent: nothing); what counts is
  // worked out with the settings (data/sharing.ts).
  access?: SharingAccess
  // The link of the whole space, and who opened it.
  sharing?: Pick<PageSharingRec, 'link' | 'openers'>
  // The pages opened to more people than the space's, by page id (data/pageSharing.ts).
  pageSharing?: Record<string, PageSharingRec>
  // What the codes in the texts of a page stand for that a person was shown to edit, by person and page.
  given?: Record<string, Map<string, string>>
  // The largest file somebody who has one page of it may write there; `/api/meta`'s when absent.
  maxUpload?: number
  // Set while the space is disabled by the site's administrators, which an organization's cannot undo.
  disabledBySite?: boolean
  pages: StoredPage[]
  // The versions of pages that have a history of their own, oldest first, by page id. A page without one has the
  // version it is now.
  versions?: Record<string, VersionRec[]>
  folders: string[]
  types: PageType[]
  bindings: FolderBinding[]
  templates: PageTemplate[]
  defaults: TemplateDefaults
  // The saved views of a folder or a tag, by scope (`folder=Work`).
  views: Record<string, { rev: string; views: SavedView[] }>
  favorites: Favorite[]
  tagColors: Record<string, string>
  folderStyles: Record<string, { icon: string; color: string }>
  // The ids of the pages pinned in a folder, in order, by folder.
  pins: Record<string, string[]>
  sourcePresets: string[] | null
  // What the server did about a settings file it could not use; only those who manage the space are told.
  settingsNotices: SettingsNotice[]
  // One signed-in person, so one draft per page.
  drafts: Record<string, DraftRec>
  // The person's drafts of pages that are gone, by page: what GET of such a page answers with its 404.
  orphans?: Record<string, DraftRec>
  // The draft the server applied on its own (the sweeper), by page: its version and the rev the file got. Kept until a
  // draft is stored or deleted again; read only while the file is still at that rev.
  swept: Record<string, { version: string; rev: string }>
  // What the server found wrong in the space (the check page lists them).
  checks: Problem[]
  // Files a cleanup was removed in the last 30 days (newest first), and, by path, why a file the checks list would be
  // kept when a cleanup comes to it (a scene says it: the server works it out when the file is looked at again).
  removedAttachments: RemovedAttachment[]
  // Its attachments are on the server's disk (docs/api.md, "Attachments on the server's disk"), this many of them.
  // `blocked`: why they keep the space from another organization. `attachments`: whether they follow the space to the
  // organization's repositories (its storage.assets is "repository"), or stay, which is the word the mock starts with.
  apart?: {
    files: number
    bytes: number
    attachments?: 'move' | 'stay'
    blocked?: 'attachments_not_allowed' | 'attachments_unreachable'
  }
  attachmentKeeps: Record<string, KeptReason>
  // Public pages (docs/api.md, "Public pages"): the space's section, an administrator's takedown, and the ids of the
  // public pages in the order they were made public. What the layers above allow is `targets`.
  publishing: {
    section: PublishSection
    takenDown: { at: number; reason: string; by: HandledBy } | null
    order: string[]
    // Public pages the server could not store (too large): a scene says it.
    notPublished?: number
    targets: { site: boolean; githubPages: boolean }
    // The last push to GitHub Pages the mock made (a scene may give it an error to show).
    gh?: {
      pushedAt: number
      files: number
      notPublished?: {
        path: string
        reason: 'taken' | 'changed' | 'too_large' | 'missing' | 'unavailable'
        id: string
        title: string
      }[]
      error?: { code: string; message: string; since: number; attempts: number }
    }
  }
  // The automatic cleanup: the space's own values, and what the layers above say (a scene may lock or cap them).
  autoCleanup: {
    enabled: boolean | null
    days: number | null
    rule: {
      enabled: boolean
      enabledBy: 'tenant' | 'site' | 'default'
      enabledLocked: boolean
      enabledOnlyOff: boolean
      days: number
      daysBy: 'tenant' | 'site' | 'default'
      daysLocked: boolean
      daysMax: number
    }
  }
}

export interface ProviderRec {
  slug: string
  kind: 'oidc' | 'saml' | 'github' | 'oauth2'
  name: string
  icon?: string
  order?: number
  native?: 'apple'
  [extra: string]: unknown
}

// A sign-in that an app began, by its secret (routes/appSignIn.ts).
export interface AppAttemptRec {
  client: string
  os: string
  name: string
  // The device the app had before, if any.
  was: string
  expires: number
  // The person of the device that asked, where one is signed in.
  who?: string
  // It is for something of a device that is signed in already, and no sign-in is made in it.
  proves: boolean
  // The last session that was made in it.
  session?: string
  finishes: number
  answer?: { at: number; body: object }
}
export interface AppDeviceRec {
  id: string
  name: string
  user: string
  client: string
  access: string
  accessUntil: number
  refresh: string
}
export interface AppSignInRec {
  attempts: Record<string, AppAttemptRec>
  // When the last ones were begun.
  begins: number[]
  devices: AppDeviceRec[]
  // The sessions of apps, by the value of their cookie.
  sessions: Record<string, 'signin' | 'app'>
  // How long an attempt holds, in milliseconds.
  lifetime: number
}

export interface AuthData {
  mode: 'single' | 'accounts'
  // The engine of several local spaces (`serve --data`): the session says so, and the spaces say where they are kept.
  local?: { multiSpace: true; folders?: true; sync?: true; todos?: true }
  // No account exists: the first-run page.
  setup: boolean
  setupToken: string
  users: UserRec[]
  // Who is signed in (a user id), or nobody.
  signedIn: string | null
  hold: 'passkey' | 'password' | null
  // The session is that of an app's page, or of a sign-in in an app that is not finished.
  client?: 'app' | 'signin'
  // The sign-ins of apps; absent until one is begun.
  app?: AppSignInRec
  // The session is the restricted one of a disabled account (the person signed in to a disabled account).
  restricted?: boolean
  // The organization the session is for alone (a sign-in through its single sign-on by the domain rule).
  scoped?: string
  ended?: EndedReason
  providers: ProviderRec[]
  loginMode: 'dual' | 'sso_first' | 'sso_redirect' | 'local_only'
  passkeys: boolean
  // Password sign-up is offered (the registration mode is open and mail is on).
  register: boolean
  // Signing in with a mailed code is offered (signin.emailCode, mail on); the code mailed is always EMAIL_CODE.
  emailCode: boolean
  // The page asks for the address first (signin.emailFirst, on by default), whatever domains route.
  emailFirst: boolean
  // The code each address was sent last (by its lower case), with its wrong tries and the address as it was asked
  // for; and the sign-ups right codes opened, by ticket.
  // When a person last changed their username, by their id.
  usernameChanged: Record<string, number>
  emailCodes: Record<string, { tries: number; expires: number; asked: string }>
  emailSignups: Record<string, { email: string; expires: number }>
  // The registration mode of the page's tenant: what a person who cannot sign up is told.
  registerMode: RegistrationMode
  forgot: boolean
  orgCreation: boolean
  // The organizations the person may join by a verified address of theirs (3.7), with how and their pending request.
  joinable: JoinableOrg[]
  // Some verified domain joins people to its organization at sign-up (3.6 d5), by mode: an address there
  // registers in it even while `register` is false.
  joinDomains: Record<string, { mode: 'auto' | 'request'; tenant: { slug: string; name: string } }>
  // The requests to join that sign-ups became, by the registration link's token (the waiting page).
  joinWaiting: Record<string, JoinStatus>
  // The page the registration form links to for the terms.
  termsUrl?: string
  privacyUrl?: string
  // The invite that exists from the start.
  invite: {
    token: string
    // The organization the invitation is for: a person who is signed in accepts it as themself.
    tenant?: { id: string; slug: string; name: string }
    role: 'member' | 'viewer' | 'admin'
    fill?: { name: string; email: string }
    // How the address of `fill` stands: "done" (a mailed link that proves it) when left out, and "" without one.
    proof?: InviteProof
    // Who holds that address, said once it is proved: "none" when left out.
    account?: InviteAccount
  } | null
  // The code mailed for the invitation (its tries), and the tokens right codes gave.
  inviteCode: { tries: number; expires: number } | null
  inviteProved: string[]
  // The challenge a captcha request answers with, or none.
  captcha: { provider?: CaptchaProvider; siteKey?: string; id?: string; image?: string } | null
  // Verified domains routed to a single sign-on (3.6 d4), by domain (lower case): what POST /api/auth/discover answers.
  ssoDomains: Record<string, DiscoveredSSO>
  // OAuth authorization requests waiting for the person's consent, by `req`. The places a grant may be bound to and the
  // tenant of each space are the person's (data/places), not part of the request.
  consents: Record<string, ConsentRec>
  // The organization the session last chose (PUT /api/session/tenant); absent: none.
  currentTenant?: string
  // The page is served on this organization's own host (GET /api/session says so); absent: the app's own host.
  host?: SessionHost
  // The host name[:port] each organization is served at, by tenant id: the memberships say it, and a handoff to it works.
  tenantHosts: Record<string, string>
  // The address people reach the server at (--public-url), as GET /api/meta says it; '' for a server without one.
  publicUrl: string
  // What an organization asks of the session before it is entered, by tenant id (docs/api.md, "Security rules per
  // organization"): the session says it of the membership, every request into the organization answers its code,
  // and a verification (its single sign-on, a passkey) lifts it. Absent: nothing is asked.
  gates?: Record<string, TenantVerify>
  // The organization a passkey ceremony was begun for (POST /api/session/verify/passkey/begin).
  verifying?: string
  // The organization an emergency entry was begun for (POST /api/session/emergency/begin).
  emergencyFor?: string
  // The step-up of high-risk actions (routes/reverify.ts). Absent: the session is always fresh.
  reverify?: ReverifyRec
  // The terms version each person agreed to, by user id and layer (`site` or a tenant id). What a layer asks is its
  // `legal.version` setting (routes/terms.ts); a person with no entry for a layer whose version is set has to agree.
  termsAgreed: Record<string, Record<string, string>>
}

export type ConsentRec = Omit<ConsentInfo, 'tenants' | 'tenant' | 'spaces' | 'app' | 'maxDays'> & {
  // Left out, the host of the redirect address ("@local" for the person's own device).
  app?: string
  spaces: (Omit<ConsentInfo['spaces'][number], 'tenant' | 'access' | 'reason'> & {
    access?: ConsentInfo['spaces'][number]['access']
    reason?: ConsentInfo['spaces'][number]['reason']
  })[]
}

// The site's feature switches, as GET /api/settings says them.
export const DEFAULT_FEATURES: Record<string, boolean> = {
  'accounts.multipleEmails': true,
  'features.adminView': false,
  'features.auditDownload': false,
  'features.customRoles': false,
  'features.tenantAudit': true,
  'features.domains': false,
  'features.githubConnect': true,
  'features.ownGithub': false,
  'features.idpAdmins': false,
  'thirdParty.access': false,
  'features.scim': false,
  'features.feedback': true,
  'features.offline': true,
  'features.orgCreation': false,
  'features.ownCaptcha': false,
  'features.ownConnections': false,
  'features.ownDaily': false,
  'features.ownSso': false,
  'features.passkeys': true,
  'features.tenancy': false,
  'tokens.access': true,
  'mail.ownSender': false,
}

// How one page is open, and who opened it by its link. The signed-in person is an opener like the others.
export interface PageSharingRec {
  who: GeneralWho
  // What is given at `who`, where that can be more than reading.
  access?: PageLevel
  // The people added by name and the addresses invited, the last one first.
  people?: { user: string; access: PageLevel; at: number; by: string }[]
  invited?: {
    id: string
    email: string
    access: PageLevel
    at: number
    sent: number
    expires: number
    by: string
    declined?: boolean
  }[]
  link: { id: string; key: string; ends: number | null } | null
  // `link` is the one the person came by: with another one they open it again.
  openers: { user: string; at: number; link: string; blocked: boolean }[]
}

export interface FixtureData {
  auth: AuthData
  features: Record<string, boolean>
  // What the administration console reads (data/admin.ts).
  admin: AdminData
  spaces: SpaceData[]
  // The person's account, the people and groups around it, and what the settings pages read.
  area: AreaData
  // The site's announcements (data/announcements.ts).
  announcements: AnnouncementRec[]
  // Who their counts know, and the drafts shown to their writers.
  announcing: AnnouncingData
  // Each person's drop area (data/drop.ts).
  drop: DropStore
  // Each person's to-dos with reminders (data/todos.ts).
  todos: TodoStore
  // Notices to closed apps and browsers (data/push.ts).
  push: PushStore
  // The exports people made in the background, newest last (routes/exports.ts); `owner` is the person's id.
  myExports: (MyExport & { owner: string })[]
  // When each person's account data was made last (their id and the time, RFC 3339), which deleting the file does not
  // erase: the day's limit counts from it (routes/exports.ts).
  accountMade: { owner: string; at: string }[]
  // The links this browser opened without an account (the server keeps a cookie for each page).
  passes: string[]
  // Editing without an account: whether the picture question is put first (its answer is `petal`), a refusal that
  // stands (`reason` of `guest_limit`), and the pages (`space/page`) this browser has a place on.
  guests: { asks: boolean; refuses: string; places: string[] }
  // Counters for ids and versions, so a run is repeatable.
  counter: number
  // What a route appended: mail a person would be sent, and the like.
  sent: { mail: { to: string; kind: string; token?: string; code?: string }[] }
}

export interface FixtureOptions {
  now?: () => number
  mode?: 'single' | 'accounts'
  // Single-user mode as `serve --data` plays it: several spaces made, adopted, renamed and removed by the person.
  local?: boolean
  // No demo pages.
  empty?: boolean
  // The folder quick notes go to.
  inbox?: string
  // Accounts mode: nobody is signed in until a login.
  signedIn?: boolean
  // Accounts mode with no account: the first-run page.
  setup?: boolean
  providers?: ProviderRec[]
  loginMode?: AuthData['loginMode']
  passkeys?: boolean
  invite?: AuthData['invite']
  ssoDomains?: AuthData['ssoDomains']
  // signin.emailFirst: false for the form with the username and the password together.
  emailFirst?: boolean
  // Change what was built, before the server starts.
  data?: (d: FixtureData) => void
}

const ago = (now: number, minutes: number) => now - minutes * 60_000

// A space that is not published: the settings of a new space (what the layers above allow is the mock's default).
export function emptyPublishing(): SpaceData['publishing'] {
  return {
    section: {
      site: false,
      githubPages: null,
      slug: '',
      title: '',
      home: null,
      fields: [],
      showFolders: false,
      index: false,
      theme: 'default',
    },
    takenDown: null,
    order: [],
    targets: { site: true, githubPages: true },
  }
}

export function emptySpace(info: Partial<SpaceInfo> & Pick<SpaceInfo, 'id' | 'name'>): SpaceData {
  return {
    info: {
      role: 'owner',
      permissions: ['read', 'write', 'members', 'manage'],
      canExport: true,
      personal: false,
      sync: 'local',
      inbox: 'Inbox',
      icon: null,
      directRole: 'owner',
      viaGroups: false,
      disabled: false,
      pinned: false,
      pinnedAt: null,
      visitedAt: null,
      viaOrganization: false,
      added: false,
      openTo: null,
      readOnly: null,
      ...info,
    },
    pages: [],
    folders: [''],
    types: [],
    bindings: [],
    templates: [],
    defaults: { folders: {}, quickNote: '' },
    views: {},
    favorites: [],
    tagColors: {},
    folderStyles: {},
    pins: {},
    sourcePresets: null,
    settingsNotices: [],
    drafts: {},
    swept: {},
    checks: [],
    removedAttachments: [],
    attachmentKeeps: {},
    publishing: emptyPublishing(),
    autoCleanup: {
      enabled: null,
      days: null,
      rule: {
        enabled: false,
        enabledBy: 'default',
        enabledLocked: false,
        enabledOnlyOff: false,
        days: 30,
        daysBy: 'default',
        daysLocked: false,
        daysMax: 365,
      },
    },
  }
}

const ROLE_PERMISSIONS: Record<SpaceRole, Permission[]> = {
  owner: ['read', 'write', 'members', 'manage'],
  editor: ['read', 'write'],
  viewer: ['read'],
}

// A space somebody else owns, which the signed-in person is a member of in `role`.
export function sharedSpace(data: FixtureData, role: SpaceRole, name = '团队'): SpaceData {
  const s = emptySpace({
    id: `01FSHARE${data.spaces.length}`,
    name,
    role,
    directRole: role,
    permissions: ROLE_PERMISSIONS[role],
  })
  data.spaces.push(s)
  return s
}

// Where the fixtures play that the engine keeps its data (spaces it makes live in `spaces/<id>` under it).
export const LOCAL_DATA_DIR = '/home/demo/.petalbook'

export function createData(options: FixtureOptions = {}): FixtureData {
  const now = (options.now ?? Date.now)()
  const accounts = options.mode === 'accounts'
  // A copy: the person's account is changed by the routes, and the demo people are shared.
  const user: UserRec = structuredClone(accounts ? DEMO_ADMIN : DEMO_SINGLE_USER)
  const space = emptySpace({
    id: 'default',
    name: DEMO_NAME,
    personal: accounts || options.local === true,
    inbox: options.inbox ?? 'Inbox',
    ...(options.local ? { path: `${LOCAL_DATA_DIR}/spaces/default`, managed: true } : {}),
  })
  if (!options.empty) {
    space.tagColors = { ...DEMO_TAG_COLORS }
    const taken = new Set<string>()
    for (const f of DEMO_EMPTY_FOLDERS) space.folders.push(f)
    DEMO_PAGES.forEach((p, i) => {
      const id = `01FX${(i + 1).toString(32).toUpperCase().padStart(6, '0')}`.replace(
        /[ILOU]/g,
        (c) => ({ I: 'W', L: 'X', O: 'Y', U: 'Z' })[c]!,
      )
      const meta: PageMeta = { id }
      if (p.title) meta.title = p.title
      if (p.subtitle) meta.subtitle = p.subtitle
      if (p.tags) meta.tags = [...p.tags]
      meta.created = p.created
      Object.assign(meta, p.extra)
      let file = `${p.title ?? `${p.created}-${id.slice(-4).toLowerCase()}`}.md`
      for (let n = 2; taken.has(`${p.folder}/${file}`); n++) file = `${p.title} ${n}.md`
      taken.add(`${p.folder}/${file}`)
      space.pages.push({ id, folder: p.folder, file, meta, body: p.body, updated: ago(now, p.ago) })
      for (let f = p.folder; f; f = f.includes('/') ? f.slice(0, f.lastIndexOf('/')) : '')
        if (!space.folders.includes(f)) space.folders.push(f)
    })
  }
  const data: FixtureData = {
    auth: {
      mode: options.mode ?? 'single',
      ...(options.local ? { local: { multiSpace: true as const, folders: true as const, sync: true as const } } : {}),
      setup: options.setup ?? false,
      setupToken: SETUP_TOKEN,
      users: options.setup ? [] : [structuredClone(user)],
      signedIn: accounts ? (options.signedIn ? user.id : null) : user.id,
      hold: null,
      providers: options.providers ?? [],
      loginMode: options.loginMode ?? 'dual',
      passkeys: options.passkeys ?? true,
      register: false,
      emailCode: true,
      emailFirst: options.emailFirst ?? true,
      usernameChanged: {},
      emailCodes: {},
      inviteCode: null,
      inviteProved: [],
      emailSignups: {},
      registerMode: 'invite',
      forgot: false,
      orgCreation: false,
      joinable: [],
      joinDomains: {},
      joinWaiting: {},
      tenantHosts: {},
      publicUrl: 'https://notes.example.test',
      invite: options.invite ?? null,
      ssoDomains: options.ssoDomains ?? {},
      captcha: null,
      consents: {},
      termsAgreed: {},
    },
    features: { ...DEFAULT_FEATURES },
    admin: createAdminData(now, user),
    spaces: [space],
    area: createArea(),
    announcements: [],
    announcing: createAnnouncing(),
    drop: createDrop(),
    todos: createTodos(),
    push: createPush(),
    myExports: [],
    accountMade: [],
    passes: [],
    guests: { asks: false, refuses: '', places: [] },
    counter: 0,
    sent: { mail: [] },
  }
  options.data?.(data)
  return data
}
