// What the administration console reads: tenants, plans, groups, the site's settings, secrets, mail, sign-in
// providers, the audit log, the recycle bin, tokens, the daily text and what the server says of itself. Plain typed
// records, declared here; routes/admin.ts lists, reads and writes them and checks nothing.

import registries from '../../generated/registries.json' with { type: 'json' }
import { newIpPlaces, type IpPlacesRec } from '../ipPlaces.ts'
import { newSiteLinks } from '../siteLinks.ts'
import type {
  Role,
  JoinRequest,
  PermissionKey,
  AdminDailyBody,
  AdminGrant,
  AdminSpace,
  AdminToken,
  AuditItem,
  AuthProvider,
  ProviderInput,
  ProviderTemplate,
  SecurityNotice,
  ExportRec,
  Job,
  ServerWork,
  Group,
  GroupSpaceRef,
  Invite,
  MailSettings,
  TenantMail,
  StorageTargets,
  TenantCaptcha,
  Passkey,
  Link,
  ProviderTestResult,
  PersonUsage,
  PersonSession,
  Plan,
  RecycleItem,
  SecretMeta,
  TenantDomain,
  TenantHost,
  ScimToken,
  SiteLinksInput,
  SiteSetting,
  Tenant,
  TenantSetting,
} from '../../types.ts'
import type { SpaceData } from './model.ts'
import type { TrafficCounter } from './traffic.ts'
import type { UsageStore } from './usage.ts'
import { DAILY_LANGUAGES, DAILY_PROVIDERS } from './dailyRegistry.ts'
import { SETTING_DEFS } from './settingDefs.ts'
import { emptyHome, type HomeData } from './home.ts'
import type { OwnLevel, OwnQuota, PressureBand, StorageMode } from '../../types.ts'
import type { MoveRun } from './moves.ts'
import type { TenantRun } from './tenantMoves.ts'
import { emptySafeguards, type SafeguardData } from './safeguards.ts'
import { newSiteBucket, type SiteBucketState } from './bucket.ts'
import { newSiteStorage, type SiteStorageState } from './siteStorage.ts'
import { createFeedback, type FeedbackStore } from './feedback.ts'
import { createReports, type ReportStore } from './reports.ts'
import { createFilter, type FilterStore } from './words.ts'

export const DEFAULT_TENANT = '0000000000'

// An organization's custom role (routes/roles.ts): who holds an organization role is kept here; who holds a space role
// is in the spaces' own members and groups (data/area.ts), which name it by this id.
export interface RoleRec {
  id: string
  scope: 'tenant' | 'space'
  name: string
  description: string
  keys: string[]
  created: string
  updated: string
  holders: { kind: 'user' | 'group'; id: string; since: string }[]
}

export interface GroupRec extends Group {
  // The people in it (user ids) and the spaces it is a member of.
  members: string[]
  // The people among them who administer it (a subset of members).
  adminIds: string[]
  spaceRefs: GroupSpaceRef[]
}

// What the console shows of one person besides the account: sign-ins, linked sign-ins, passkeys, memberships.
export interface PersonRec {
  sessions: PersonSession[]
  links: Link[]
  passkeys: Passkey[]
  lastActive?: string
  // What the person holds, as measured, and the totals they are over.
  usage?: Partial<Pick<PersonUsage, 'spaces' | 'bytes' | 'pages' | 'measuredAt' | 'over' | 'near'>>
  quota?: OwnQuota
  // What the server holds for the person (the storage lists' `heldBytes`); none is 0.
  held?: number
}

// One person's place in one organization (3.7): the memberships an organization's administrators manage.
export interface OrgMemberRec {
  userId: string
  role: Role
  via: string
  state: 'active' | 'suspended'
  emergency: boolean
  joined: string
}

export interface AdminData {
  // What the administration's home shows (data/home.ts).
  home: HomeData
  // The site's settings with the site's value of each; what a tenant sets of its own is in `tenantRules`.
  settings: SiteSetting[]
  // The band of the storage pressure the mock plays (data/pressure.ts).
  pressureBand: PressureBand
  // When set, the waits the pressure answers instead of the band's (a server where nothing was opened yet).
  // When set, whether the pressure says reclaiming is slowed (else the band's: high).
  pressureSlowed?: boolean
  // A tenant's usage by tenant id; a tenant with none has 3 GiB held, no allocation and the waits of the site.
  tenantUsage?: Record<
    string,
    {
      usedBytes: number
      allocatedBytes: number | null
      waits?: { restoreShare: number; restoreP95Seconds: number; opens: number }
    }
  >
  pressureWaits?: { restoreShare: number; restoreP95Seconds: number; opens: number }
  tenants: Tenant[]
  // Each organization's memberships, by tenant id (the default tenant, the personal home, has none).
  members: Record<string, OrgMemberRec[]>
  // The tenants the signed-in person administers by a role of their own besides their home one (the console's scope
  // selector lists them).
  scopeTenants: string[]
  // The keys a tenant's role gives the signed-in person there, where it is narrower than a tenant administrator's.
  scopeKeys: Record<string, PermissionKey[]>
  // The tenants whose scope the person holds in part across the site only (capacity site_admin), where it is not
  // tenant_admin.
  scopeSiteHeld: string[]
  // A tenant's own value and rule per setting key: tenant id, then key.
  tenantRules: Record<string, Record<string, NonNullable<TenantSetting['tenant']>>>
  // The space made from the server's built-in welcome pages (POST /api/admin/welcome/builtin), once there is one.
  builtinWelcome?: string
  plans: Plan[]
  // Each organization's custom roles (3.7 custom roles), by tenant id.
  roles: Record<string, RoleRec[]>
  groups: GroupRec[]
  secrets: { site: Record<string, SecretMeta>; tenants: Record<string, Record<string, SecretMeta>> }
  // Each tenant's claimed email domains (3.6 d2), by tenant id.
  domains: Record<string, TenantDomain[]>
  // Each tenant's requests to join by domain (3.6 d5), by tenant id, newest first.
  joinRequests: Record<string, JoinRequest[]>
  // The domains whose record "Check now" finds (the fixtures' DNS).
  publishedDomains: string[]
  // The host of the server's public address, which a CNAME points under ('' for none, as the contract's server).
  siteHost: string
  // Each tenant's own addresses (5.14), by tenant id.
  hosts: Record<string, TenantHost[]>
  // The SCIM tokens of each organization (never a secret: the answer that makes one has it).
  scimTokens: Record<string, ScimToken[]>
  // What people sent to the administrators, and the screenshots waiting for one (data/feedback.ts).
  feedback: FeedbackStore
  // What people reported (data/reports.ts).
  reports: ReportStore
  filter: FilterStore
  // The hosts whose TXT record "Check now" finds.
  publishedHosts: string[]
  // The site's wildcard base (`{slug}.{base}` serves every organization) and the host a CNAME points at; '' for none.
  hostBase: string
  serverHost: string
  mail: MailSettings
  // Each tenant's own sender (3.6), by tenant id; one with no record is the defaults.
  tenantMail: Record<string, TenantMail>
  // Each tenant's own captcha provider (3.6), by tenant id; one with no record is the defaults.
  tenantCaptcha: Record<string, TenantCaptcha>
  // Each tenant's storage target (3.6) and the earlier ones, by tenant id; one with no record has none.
  storageTarget: Record<string, StorageTargets>
  // The site's storage organization, its earlier ones, and the rebuilds that run (data/siteStorage.ts).
  siteStorage: SiteStorageState
  // The site's bucket for attachments (data/bucket.ts).
  siteBucket: SiteBucketState
  // Each tenant's own daily text interfaces and built-in providers (3.6), by tenant id; none is the defaults.
  tenantDaily: Record<string, Pick<AdminDailyBody, 'apis' | 'providers'>>
  captcha: { siteKey: string; hasSecret: boolean }
  // What the sign-in security page is told besides the settings: whether passkeys can work here, and its notices.
  security: { passkeysAvailable: boolean; notices: SecurityNotice[] }
  providers: AuthProvider[]
  audit: AuditItem[]
  // The database of places, and the addresses whose details were asked (an answer is kept).
  ipPlaces: IpPlacesRec
  ipAsked: string[]
  // The links of the site, the built-in three among them, in their order.
  links: SiteLinksInput
  recycle: RecycleItem[]
  exports: ExportRec[]
  jobs: Job[]
  // What GET /api/admin/status/work says other than the quiet server the route makes up.
  work: Partial<ServerWork>
  tokens: AdminToken[]
  grants: AdminGrant[]
  daily: AdminDailyBody
  // The administrators' own lines of daily text, by language.
  dailyLines: Record<string, { text: string; author: string; source: string }[]>
  // Spaces the signed-in person is not a member of: the console lists them, their own list of spaces does not.
  otherSpaces: SpaceData[]
  // What each space sent for its public site.
  traffic: TrafficCounter[]
  // What the usage overview has counted.
  usage: UsageStore
  invites: (Invite & { tenant: string })[]
  // What a space has for the console beyond what a person's list of spaces says (its owner, its size, its storage).
  spaceExtra: Record<string, Partial<AdminSpace>>
  // Where new spaces go (the effective storage mode of the organizations; the server when a scene sets none), the mode
  // a space was set to by a scene or a move, and the moves that run, by space (data/moves.ts).
  storageEffective?: { mode: StorageMode; target: string; usable: boolean }
  // What /api/settings says beside storage.mode when a scene sets it: how far repositories of people's own are asked for,
  // and the wait after a move. A server does not say either yet.
  storageRules?: { level?: OwnLevel; cooldownHours?: number }
  spaceModes: Record<string, { mode: StorageMode; target: string }>
  storageMoves: Record<string, MoveRun>
  // The moves (job ids) an administrator made of a space they do not own: they start no cooldown.
  exemptMoves: string[]
  // The moves of spaces to another organization and the merges of organizations that run (data/tenantMoves.ts).
  tenantRuns: TenantRun[]
  // The restores that run, by space (data/archive.ts).
  restores: Record<string, { since: number; eta: number }>
  people: Record<string, PersonRec>
  // Whose view of a space or a person this session has open.
  views: Record<string, { since: string; until: string }>
  // The approvals and consents of administrators' views of people (data/safeguards.ts).
  safeguards: SafeguardData
  // The plan a confirmation was asked for, by token.
  // A test sign-in's result, kept until it is read once.
  providerTests: Record<string, ProviderTestResult>
  confirms: Record<
    string,
    { action: string; spaces: string[]; users: string[]; items: string[]; mode?: StorageMode; attachments?: 'stay' }
  >
}

const stamp = (now: number) => new Date(now).toISOString().replace(/\.\d{3}Z$/, 'Z')

// The audit kinds the server has, for the filters: the registry's, each category on or off by its default.
export const AUDIT_CATEGORIES = registries.auditCategories.map((c) => ({
  id: c.id,
  core: c.core,
  setting: c.setting,
  on: c.default,
  kinds: c.kinds,
}))

export function createAdminData(now: number, admin: { id: string; username: string; name: string }): AdminData {
  const at = stamp(now)
  const tenant: Tenant = {
    id: DEFAULT_TENANT,
    slug: 'default',
    name: 'Default',
    default: true,
    disabled: false,
    registration: { mode: 'invite' },
    quota: { people: null, spaces: null, bytes: null, pages: null },
    plan: null,
    origin: 'default',
    createdBy: '',
    usage: { people: 1, spaces: 1, bytes: 0, pages: 0, measuredAt: null, over: [] },
    created: at,
    updated: at,
  }
  return {
    settings: structuredClone(SETTING_DEFS),
    pressureBand: 'elevated',
    tenants: [tenant],
    members: {},
    scopeTenants: [],
    scopeKeys: {},
    scopeSiteHeld: [],
    tenantRules: {},
    plans: [],
    groups: [],
    secrets: {
      site: Object.fromEntries(
        [
          'github.appKey',
          'github.clientSecret',
          'github.webhookSecret',
          'mail.password',
          'captcha.secret',
          'signin.appleKey',
          'maxmind.licenseKey',
          'ipinfo.token',
          'ip2location.key',
          'ipregistry.key',
          'ipgeolocation.key',
          'ipdata.key',
          'ipPlaces.onlineSecret',
          'ipPlaces.databaseSecret',
        ].map((n) => [n, { name: n, set: false }]),
      ),
      tenants: {},
    },
    domains: {},
    joinRequests: {},
    publishedDomains: [],
    siteHost: '',
    hosts: {},
    scimTokens: {},
    feedback: createFeedback(),
    reports: createReports(),
    filter: createFilter(),
    publishedHosts: [],
    hostBase: '',
    serverHost: '',
    mail: {
      enabled: false,
      host: '',
      port: 587,
      security: 'starttls',
      username: '',
      hasPassword: false,
      from: '',
      fromName: '',
      replyTo: '',
      status: { ok: false, checked: null, message: '' },
      queue: { waiting: 0, sentLastHour: 0, failedLastHour: 0 },
    },
    tenantMail: {},
    tenantCaptcha: {},
    storageTarget: {},
    siteStorage: newSiteStorage(),
    siteBucket: newSiteBucket(),
    tenantDaily: {},
    roles: {},
    captcha: { siteKey: '', hasSecret: false },
    security: { passkeysAvailable: true, notices: [] },
    providers: [],
    audit: [
      {
        id: 'A00000001',
        at,
        kind: 'login',
        category: 'signins',
        capacity: null,
        actor: null,
        user: admin.id,
        username: admin.username,
        ip: '203.0.113.7',
        sensitive: false,
        detail: { method: 'password' },
      },
      // Older rows of other categories, for the purge to count.
      ...(
        [
          [40, 'login_failed', 'security'],
          [75, 'setting_changed', 'admin'],
          [120, 'space_deleted', 'data'],
          [200, 'login_failed', 'security'],
        ] as const
      ).map(([days, kind, category], i) => ({
        id: `A0000000${i + 2}`,
        at: stamp(now - days * 86_400_000),
        kind,
        category,
        capacity: null,
        actor: null,
        user: null,
        username: '',
        ip: '203.0.113.7',
        sensitive: false,
        detail: {},
      })),
    ],
    ipPlaces: newIpPlaces(),
    ipAsked: [],
    links: newSiteLinks(),
    recycle: [],
    exports: [],
    jobs: [],
    work: {},
    tokens: [],
    grants: [],
    daily: {
      knownLanguages: DAILY_LANGUAGES,
      apis: [],
      providers: structuredClone(DAILY_PROVIDERS),
      lines: { total: 0, byLang: {}, max: 5000 },
    },
    dailyLines: {},
    otherSpaces: [],
    traffic: [],
    usage: { since: null, rows: [], versions: [], missed: [] },
    home: emptyHome(),
    invites: [],
    spaceExtra: {},
    restores: {},
    spaceModes: {},
    storageMoves: {},
    exemptMoves: [],
    tenantRuns: [],
    people: {},
    views: {},
    safeguards: emptySafeguards(),
    providerTests: {},
    confirms: {},
  }
}

const SITE = 'https://notes.example.com'

// The presets the server ships (internal/auth/templates.go), as GET /api/admin/provider-templates lists them.
export const PROVIDER_TEMPLATES: ProviderTemplate[] = [
  {
    id: 'google',
    name: 'Google',
    kind: 'oidc',
    class: 'social',
    icon: 'preset:google',
    issuer: 'https://accounts.google.com',
    authorizationEndpoint: 'https://accounts.google.com/o/oauth2/v2/auth',
    tokenEndpoint: 'https://oauth2.googleapis.com/token',
    jwksUri: 'https://www.googleapis.com/oauth2/v3/certs',
    scopes: ['openid', 'email', 'profile'],
    secret: 'client',
    common: true,
    region: 'global',
  },
  {
    id: 'microsoft',
    name: 'Microsoft',
    kind: 'oidc',
    class: 'social',
    icon: 'preset:microsoft',
    issuer: 'https://login.microsoftonline.com/{tenantid}/v2.0',
    authorizationEndpoint: 'https://login.microsoftonline.com/common/oauth2/v2.0/authorize',
    tokenEndpoint: 'https://login.microsoftonline.com/common/oauth2/v2.0/token',
    jwksUri: 'https://login.microsoftonline.com/common/discovery/v2.0/keys',
    scopes: ['openid', 'email', 'profile'],
    secret: 'client',
    common: true,
    region: 'global',
  },
  {
    id: 'apple',
    name: 'Apple',
    kind: 'oidc',
    class: 'social',
    icon: 'preset:apple',
    issuer: 'https://appleid.apple.com',
    authorizationEndpoint: 'https://appleid.apple.com/auth/authorize',
    tokenEndpoint: 'https://appleid.apple.com/auth/token',
    jwksUri: 'https://appleid.apple.com/auth/keys',
    scopes: ['openid', 'email', 'name'],
    responseMode: 'form_post',
    secret: 'apple',
    common: true,
    region: 'global',
  },
  {
    id: 'github',
    name: 'GitHub',
    kind: 'github',
    class: 'social',
    icon: 'preset:github',
    issuer: 'https://github.com',
    scopes: ['read:user', 'user:email'],
    secret: 'client',
    common: true,
    region: 'global',
  },
  {
    id: 'gitlab-com',
    name: 'GitLab.com',
    kind: 'oidc',
    class: 'social',
    icon: 'preset:gitlab',
    issuer: 'https://gitlab.com',
    authorizationEndpoint: 'https://gitlab.com/oauth/authorize',
    tokenEndpoint: 'https://gitlab.com/oauth/token',
    jwksUri: 'https://gitlab.com/oauth/discovery/keys',
    scopes: ['openid', 'email', 'profile'],
    secret: 'client',
    common: false,
    region: 'global',
  },
]

// A create from a template as the create it stands for, as the server makes it.
function fromTemplate(input: ProviderInput & { slug?: string }): ProviderInput & { slug: string } {
  const tm = PROVIDER_TEMPLATES.find((x) => x.id === input.template)
  if (!tm) return { ...input, slug: input.slug ?? '' }
  const { clientId, clientSecret, ...rest } = input
  const out: ProviderInput & { slug: string } = {
    ...rest,
    slug: input.slug ?? tm.id,
    kind: tm.kind,
    class: 'social',
    name: input.name ?? tm.name,
    icon: input.icon ?? tm.icon,
  }
  if (tm.kind === 'github') out.github = { baseUrl: tm.issuer, clientId, clientSecret, ...input.github }
  else out.oidc = { issuer: tm.issuer, scopes: tm.scopes, clientId, clientSecret, ...input.oidc }
  return out
}

// A sign-in provider as the console lists it, made from what a person typed: the secrets only as "set", and the
// addresses the identity provider needs worked out from the slug.
export function makeProvider(
  given: ProviderInput & { slug?: string },
  at: string,
  order: number,
  id?: string,
): AuthProvider {
  const input = fromTemplate(given)
  const kind = input.kind ?? 'oidc'
  const url = `${SITE}/api/auth/${kind}/${input.slug}`
  const owner = input.owner ?? 'site'
  const cls = input.class ?? (kind === 'github' || kind === 'oauth2' ? 'social' : 'sso')
  const p: AuthProvider = {
    // A site provider's id is its slug; a tenant's is made for it.
    id: id ?? input.slug,
    owner,
    slug: input.slug,
    kind,
    class: cls,
    template: given.template && kind === 'oidc' ? given.template : '',
    name: input.name ?? input.slug,
    icon: input.icon ?? '',
    enabled: input.enabled ?? true,
    order: input.order ?? order,
    mergeVerifiedEmail: input.mergeVerifiedEmail ?? false,
    tenant: owner === 'site' ? '0000000000' : owner,
    tenants: owner === 'site' && cls === 'sso' ? (input.tenants ?? 'all') : null,
    domains: [],
    groups: { enabled: false, claim: '', missing: 'keep', map: [], allow: [], ...input.groups },
    status: { ok: true, checked: at, message: '' },
    people: 0,
    created: at,
    updated: at,
  }
  if (kind === 'oidc') {
    const { clientSecret, ...rest } = input.oidc ?? {}
    p.oidc = {
      issuer: '',
      clientId: '',
      scopes: ['openid', 'email', 'profile'],
      ...rest,
      hasSecret: !!clientSecret || !!input.apple?.privateKey,
      redirectUrl: `${url}/callback`,
    }
    if (given.template === 'apple')
      p.apple = {
        teamId: input.apple?.teamId ?? '',
        keyId: input.apple?.keyId ?? '',
        hasKey: !!input.apple?.privateKey,
      }
  }
  if (kind === 'github') {
    const { clientSecret, ...rest } = input.github ?? {}
    p.github = {
      baseUrl: '',
      clientId: '',
      ...rest,
      hasSecret: !!clientSecret,
      redirectUrl: `${url}/callback`,
    }
  }
  if (kind === 'oauth2') {
    const { clientSecret, fields, ...rest } = input.oauth2 ?? {}
    p.oauth2 = {
      authorizationEndpoint: '',
      tokenEndpoint: '',
      userinfoEndpoint: '',
      scopes: [],
      authMethod: 'client_secret_basic',
      clientId: '',
      ...rest,
      fields: { subject: 'id', email: '', emailVerified: '', name: '', ...fields },
      hasSecret: !!clientSecret,
      redirectUrl: `${url}/callback`,
    }
  }
  if (kind === 'saml') {
    p.saml = {
      metadataUrl: '',
      metadataXml: '',
      nameIdFormat: '',
      signRequests: false,
      allowIdpInitiated: false,
      singleLogout: true,
      attributes: { email: 'email', name: 'name' },
      ...input.saml,
      idpEntityId: '',
      entityId: `${url}/metadata`,
      acsUrl: `${url}/acs`,
      metadataPath: `/api/auth/saml/${input.slug}/metadata`,
      certificate: '-----BEGIN CERTIFICATE-----\nMIIB\n-----END CERTIFICATE-----\n',
      certificateExpires: '2036-11-20T08:00:00Z',
      sloUrl: `${url.replace(/\/(callback|acs)$/, '')}/slo`,
      idpSloUrl: '',
      nextCertificate: '',
      idpCertificates: [],
    }
  }
  return p
}

// A change to a provider: the fields sent, a secret kept as "set".
export function changeProvider(p: AuthProvider, input: ProviderInput, at: string): AuthProvider {
  const {
    oidc,
    saml,
    github,
    oauth2,
    groups,
    apple,
    kind: _kind,
    slug: _slug,
    class: _class,
    template: _template,
    clientId: _clientId,
    clientSecret: _clientSecret,
    ...top
  } = input
  void [_kind, _slug, _class, _template, _clientId, _clientSecret]
  Object.assign(p, top, { updated: at })
  if (apple && p.apple) {
    if (apple.teamId !== undefined) p.apple.teamId = apple.teamId
    if (apple.keyId !== undefined) p.apple.keyId = apple.keyId
    if (apple.privateKey) p.apple.hasKey = true
  }
  if (groups) p.groups = { ...p.groups, ...groups }
  if (oidc && p.oidc) {
    const { clientSecret, ...rest } = oidc
    Object.assign(p.oidc, rest)
    if (clientSecret !== undefined) p.oidc.hasSecret = clientSecret !== ''
  }
  if (github && p.github) {
    const { clientSecret, ...rest } = github
    Object.assign(p.github, rest)
    if (clientSecret !== undefined) p.github.hasSecret = clientSecret !== ''
  }
  if (oauth2 && p.oauth2) {
    const { clientSecret, fields, ...rest } = oauth2
    Object.assign(p.oauth2, rest)
    if (fields) Object.assign(p.oauth2.fields, fields)
    if (clientSecret !== undefined) p.oauth2.hasSecret = clientSecret !== ''
  }
  if (saml && p.saml) Object.assign(p.saml, saml)
  return p
}
