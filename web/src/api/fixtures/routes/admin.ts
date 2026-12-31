// The administration console: people, invites, spaces, storage, usage, the recycle bin, tenants, plans, settings,
// secrets, groups, mail, sign-in security, the audit log, tokens and the daily text. Each route reads or writes the
// records in data/admin.ts. None checks who asks, what a value may be, a quota or a name's form: a test that needs the
// server's refusal says it with `fx.fail`.

import { confirmAnnouncement } from './announcements.ts'
import { stayRefusal } from '../data/apart.ts'
import { dueOfPerson, noticesOf } from '../data/ownMoves.ts'
import { levelsOf, previewOf, refusalOf, siteAdministrator } from './ownMoves.ts'
import { canonicalTag } from '../../../lib/langTags.ts'
import { resolveLanguage } from '../../../i18n/languages.ts'
import { settleAvatars } from '../data/avatars.ts'
import { chooseUsername, madeUsername } from '../usernames.ts'
import type {
  DomainJoinMode,
  EmergencyPlanLine,
  JoinOffPlanLine,
  JoinRequest,
  JoinRequestList,
  LegalNotice,
  LegalStatus,
  AuthProvider,
  AdminSpace,
  AdminStorageBody,
  AuditItem,
  CapabilityPlanLine,
  ConfirmResult,
  AdminDailyBody,
  DailyApi,
  TenantDaily,
  Group,
  GroupPerson,
  StorageMode,
  PermissionKey,
  IpPlacesInput,
  IpPlacesState,
  IpSecretName,
  ExportRec,
  Job,
  PeriodicWork,
  ServerWork,
  WorkQueue,
  WorkQueueKey,
  PersonUsage,
  ProviderInput,
  RecycleItem,
  RestoreResult,
  SettingLower,
  SiteSetting,
  StoragePerson,
  MissingPart,
  OwnLevel,
  PutStorageRules,
  RemoteNotice,
  StoragePreview,
  SpaceDeletionPreview,
  Tenant,
  TenantDomain,
  TenantMail,
  StorageTarget,
  StorageTargets,
  TenantCaptcha,
  TenantSetting,
  User,
  UserDeletionPlan,
  ThirdPartyAppsDoc,
} from '../../types.ts'
import registries from '../../generated/registries.json' with { type: 'json' }
import { isLooser } from '../../strictness.ts'
import { TENANT_KEYS } from '../data/settingDefs.ts'
import { welcomeCheck, WELCOME_KEY } from './welcome.ts'
import { siteRefuses } from './thirdParty.ts'
import { DAILY_PROVIDERS } from '../data/dailyRegistry.ts'
import { isBand, pressureOf } from '../data/pressure.ts'
import { restoreNote, settleRestore, startRestore } from '../data/archive.ts'
import { effectiveStorage, isMoving, modeOfSpace, MOVE_STEPS, retryAtOf } from '../data/moves.ts'
import { connectActive } from '../data/connect.ts'
import { mergePlan, peopleOf, spaceMovePlan, tenantNamed, tenantOf, TENANT_JOB_STEPS } from '../data/tenantMoves.ts'
import { HELD_INSTALLATION, PERSONAL_INSTALLATION, REBUILD_STEPS, siteTarget, siteUsable } from '../data/siteStorage.ts'
import {
  changeProvider,
  makeProvider,
  PROVIDER_TEMPLATES,
  AUDIT_CATEGORIES,
  DEFAULT_TENANT,
  type GroupRec,
  type OrgMemberRec,
  type PersonRec,
} from '../data/admin.ts'
import type { FixtureData, SpaceData } from '../data/model.ts'
import { openToOf } from '../data/sharing.ts'
import type { UserRec } from '../data/people.ts'
import { add, find, newId, paged, Refusal, remove, reply, rfc3339, type Ctx, type Route } from '../kit.ts'
import { actsAsSite, contactOf, HOME_ID, refuseSites } from '../places.ts'
import { checkPlaces, databaseOf, detailsOf, hasSecretFor, IP_SECRETS, placeOf, testOf } from '../ipPlaces.ts'
import { holdExport } from './safeguards.ts'
import { serving } from './publish.ts'
import {
  forgeCheck,
  forgeCreate,
  forgeDelete,
  forgeGet,
  forgePatch,
  gitHubMoreCreate,
  gitHubMoreDelete,
  gitHubMoreGet,
  isForge,
  isGitHubMore,
  repoItems,
} from './connections.ts'
import { refuseName } from '../data/words.ts'

const now = (c: Ctx) => rfc3339(c.now())
type ProviderInputLike = ProviderInput & { slug?: string }
const A = (c: Ctx) => c.data.admin

const ipStored = (c: Ctx) => (name: IpSecretName) => !!A(c).secrets.site[IP_SECRETS[name]]?.set

// What GET /api/admin/ip-places answers. A fetch that was asked for is done by the next reading.
function ipPlacesState(c: Ctx, finish = true): IpPlacesState {
  const s = A(c).ipPlaces
  const { source, automatic, credit } = s.settings.database
  if (s.running && finish) {
    s.running = false
    s.lastTry = { at: now(c), error: s.updateError }
    if (!s.updateError && source !== 'off') s.database = databaseOf(source, now(c), credit)
  }
  if (source === 'off') s.database = null
  const stored = ipStored(c)
  return {
    settings: structuredClone(s.settings),
    secrets: Object.fromEntries(
      (Object.keys(IP_SECRETS) as IpSecretName[]).map((n) => [n, stored(n)]),
    ) as IpPlacesState['secrets'],
    database: s.database,
    automatic: source === 'off' || !automatic ? 'off' : s.automatic,
    running: s.running,
    lastTry: s.lastTry,
    nextTry: s.nextTry,
  }
}

// PUT /api/admin/ip-places: all of it or none.
function putIpPlaces(c: Ctx): IpPlacesState {
  const s = A(c).ipPlaces
  const input = c.body as IpPlacesInput
  const next = input.settings ?? s.settings
  const secrets = input.secrets ?? {}
  checkPlaces(s.settings, next, secrets, ipStored(c), false)
  const fetches = ['source', 'address', 'header'] as const
  const moved = fetches.some((k) => next.database[k] !== s.settings.database[k])
  s.settings = structuredClone(next)
  for (const [name, value] of Object.entries(secrets) as [IpSecretName, string | null][]) {
    const key = IP_SECRETS[name]
    A(c).secrets.site[key] = value === null ? { name: key, set: false } : { name: key, set: true, updatedAt: now(c) }
  }
  if (moved && next.database.automatic && next.database.source !== 'off') s.running = true
  return ipPlacesState(c, false)
}

// PUT of storage.advanced keeps the fields left out and a null puts a field back to its preset (docs/api.md): one level
// down for `bands` and `prefetch`, which are documents of their own.
function mergedAdvanced(stored: unknown, put: unknown): Record<string, unknown> {
  const out: Record<string, unknown> = { ...(stored as Record<string, unknown>) }
  for (const [k, v] of Object.entries((put ?? {}) as Record<string, unknown>)) {
    if (v === null) delete out[k]
    else if (k === 'prefetch' && typeof v === 'object') {
      const inner: Record<string, unknown> = { ...((out.prefetch as Record<string, unknown> | undefined) ?? {}) }
      for (const [ik, iv] of Object.entries(v)) {
        if (iv === null) delete inner[ik]
        else inner[ik] = iv
      }
      out.prefetch = inner
    } else out[k] = v
  }
  return out
}
// Every space of the server: the ones the signed-in person belongs to, and the ones they only administer.
const spacesOf = (c: Ctx) => [...c.data.spaces, ...A(c).otherSpaces]
const signedIn = (d: FixtureData) => d.auth.users.find((u) => u.id === d.auth.signedIn) ?? d.auth.users[0]
const who = (u: Pick<UserRec, 'id' | 'username' | 'name'>) => ({ id: u.id, username: u.username, name: u.name })
const has = (text: string, q: string | null) => !q || text.toLowerCase().includes(q.toLowerCase())
const page = <T>(c: Ctx, rows: T[]) => paged(rows, c.query, 50)

// Whether what is not done fits the `missing` filter; without one everything does.
function missingFits(want: string | null, missing: MissingPart[] = []): boolean {
  if (!want) return true
  if (want !== 'notes' && want !== 'assets' && want !== 'any')
    throw new Refusal(400, 'invalid', 'missing is notes, assets or any')
  return want === 'any' ? missing.length > 0 : missing.includes(want)
}

// --- people ---------------------------------------------------------------------------------------------------------

function person(c: Ctx, id: string): PersonRec {
  return (A(c).people[id] ??= { sessions: [], links: [], passkeys: [] })
}
function userOf(c: Ctx, id: string): UserRec {
  return find(c.data.auth.users, (u) => u.id === id || u.username === id, 'the person')
}
// The list has the counts and when the person was last active, one person's page the counts, a change neither.
function userView(c: Ctx, u: UserRec, shown: 'list' | 'one' | 'change' = 'list'): User {
  const { password: _p, passkeys, permissions: _perm, ...rest } = u
  void _p
  void _perm
  const rec = person(c, u.id)
  return {
    ...rest,
    lang: u.lang ?? '',
    quota: rec.quota ?? { spaces: null, bytes: null, pages: null, fileBytes: null },
    ...(shown !== 'change' ? { passkeys: passkeys ?? rec.passkeys.length, sso: rec.links.length } : {}),
    ...(shown === 'list' ? { lastActive: rec.lastActive ?? u.created } : {}),
  }
}

// --- spaces ---------------------------------------------------------------------------------------------------------

function adminSpace(c: Ctx, id: string): AdminSpace {
  const s = find(spacesOf(c), (x) => x.info.id === id, 'the space')
  settleRestore(c.data, id, c.now())
  const restore = restoreNote(c.data, id, c.now())
  const owner = who(c.data.auth.users.find((u) => u.id === c.data.auth.signedIn) ?? c.data.auth.users[0] ?? DEAD)
  const extra = A(c).spaceExtra[id] ?? {}
  const notices = noticesOf(c.data, id, c.now())
  const storage = { ...notices, ...extra.storage }
  return {
    id: s.info.id,
    name: s.info.name,
    personal: s.info.personal,
    inbox: s.info.inbox,
    created: now(c),
    disabled: !!s.info.disabled,
    disabledBy: s.info.disabled ? (s.disabledBySite ? 'site' : 'organisation') : null,
    owner,
    members: 1,
    sizeBytes: null,
    sizeAt: null,
    sync: s.info.sync ?? 'local',
    location: modeOfSpace(c.data, id).mode === 'site' ? 'site' : 'server',
    counted: true,
    publishing: s.publishing.section.slug
      ? {
          slug: s.publishing.section.slug,
          site: s.publishing.section.site,
          takenDown: s.publishing.takenDown !== null,
          takenDownBy: s.publishing.takenDown?.by ?? null,
        }
      : null,
    view: A(c).views[id] ?? null,
    openTo: openToOf(c.data, s),
    ...({ tenant: s.tenant ?? DEFAULT_TENANT } as object),
    ...extra,
    storage: {
      cache: 'local',
      pinned: false,
      exempt: false,
      kept: false,
      archivedAt: null,
      lastUsed: now(c),
      cloneBytes: 0,
      indexBytes: 0,
      assetCacheBytes: 0,
      removedBytes: s.removedAttachments.reduce((n, r) => n + r.bytes, 0),
      assets: spacesOf(c).find((s) => s.info.id === id)?.apart ? 'disk' : 'space',
      ...storage,
      missing: [...(storage.remote ? ['notes' as const] : []), ...(storage.assetsRemote ? ['assets' as const] : [])],
      ...modeOfSpace(c.data, id),
      ...(restore ? { restore } : {}),
    },
  }
}
// How many spaces are in each cache state, as the status and the storage summary say.
function cacheCounts(c: Ctx) {
  const out = { local: 0, full: 0, partial: 0, evicted: 0, archived: 0, restoring: 0 }
  for (const s of spacesOf(c)) out[adminSpace(c, s.info.id).storage.cache]++
  return out
}
const DEAD = { id: '', username: '', name: '' }

// A job as GET /api/admin/jobs has it: done, unless the caller says otherwise.
function jobOf(c: Ctx, init: Pick<Job, 'kind'> & Partial<Job>): Job {
  const me = signedIn(c.data)
  const at = rfc3339(c.now())
  return add(A(c).jobs, {
    id: newId(c.data, '01JB'),
    subject: '',
    state: 'done',
    total: 0,
    done: 0,
    bytesTotal: 0,
    bytesDone: 0,
    failed: [],
    error: '',
    created: at,
    updated: at,
    expires: null,
    madeBy: { id: me.id, username: me.username },
    ...init,
  })
}

// The work of a server with nothing to do: every queue empty, every piece of work done a while ago.
function quietWork(c: Ctx): ServerWork {
  const at = (ms: number) => rfc3339(c.now() + ms)
  const queue = (key: WorkQueueKey, failedHours?: number): WorkQueue => ({
    key,
    running: 0,
    waiting: 0,
    later: 0,
    waitSeconds: null,
    failed: failedHours ? 0 : null,
    ...(failedHours ? { failedHours } : {}),
  })
  const work = (key: string, everySeconds: number, ago: number, tookMs: number): PeriodicWork => ({
    key,
    everySeconds,
    state: 'ok',
    startedAt: at(-ago * 60_000),
    tookMs,
    error: '',
    nextAt: everySeconds ? at(everySeconds * 1000 - ago * 60_000) : null,
    late: false,
  })
  return {
    at: now(c),
    startedAt: at(-86_400_000),
    attention: {
      checked: [
        'restoreHeld',
        'storageCritical',
        'mailFailing',
        'queueSlow',
        'workFailed',
        'workLate',
        'serverJobsFailed',
        'jobsFailed',
      ],
      items: [],
    },
    queues: [
      queue('mail', 1),
      queue('connect', 24),
      queue('changes', 24),
      queue('exports', 24),
      queue('recycle', 24),
      queue('other', 24),
      queue('restores'),
      queue('indexes'),
    ],
    periodic: [
      work('accountDeletions', 3600, 12, 4),
      work('domains', 0, 50, 230),
      work('recycle', 3600, 12, 1800),
      work('reminders', 0, 3, 6),
      work('sessions', 3600, 12, 35),
      work('sizes', 60, 0, 90),
      work('usage', 86_400, 700, 64_000),
    ],
    memory: { used: 180 * 1024 ** 2, budget: 1024 ** 3 },
  }
}

// What the server tells of an export being made: its progress, and how it goes, only to a site administrator; anyone else
// is told its state (docs/api.md, "Exports"). A ready export keeps its size for everyone.
function exportFor(c: Ctx, e: ExportRec): ExportRec {
  const { detail: stored, ...rest } = e
  if (e.state !== 'queued' && e.state !== 'running') return { ...rest, total: 0, done: 0, bytesDone: 0 }
  if (!signedIn(c.data).siteAdmin) return { ...rest, total: 0, done: 0, bytesDone: 0 }
  return {
    ...rest,
    detail: stored ?? {
      started: e.state === 'running' ? e.created : '',
      progressed: e.state === 'running' ? e.created : '',
      attempt: e.state === 'running' ? 1 : 0,
      paused: '',
      ...(e.state === 'queued' ? { waiting: { ahead: 0, paused: '' as const } } : {}),
    },
  }
}
function jobFor(c: Ctx, job: Job): Job {
  // The repository a connection is for is told by the space's own routes only.
  const j = { ...job }
  delete j.address
  delete j.branch
  if (j.kind !== 'export' || signedIn(c.data).siteAdmin) return j
  return { ...j, total: 0, done: 0, bytesTotal: 0, bytesDone: j.state === 'done' ? j.bytesDone : 0 }
}

function recycled(c: Ctx, init: Partial<RecycleItem>): RecycleItem {
  const me = signedIn(c.data)
  const at = c.now()
  return add(A(c).recycle, {
    id: newId(c.data, '01RC'),
    kind: 'space',
    tenant: DEFAULT_TENANT,
    space: null,
    user: null,
    with: [],
    bytes: 0,
    deletedAt: rfc3339(at),
    deletedBy: { id: me.id, username: me.username },
    purgeAt: rfc3339(at + 30 * 86_400_000),
    reason: '',
    state: 'ready',
    job: null,
    restorable: true,
    problems: null as unknown as string[],
    ...init,
  })
}

// --- settings and tenants -------------------------------------------------------------------------------------------

const siteOf = (c: Ctx, key: string): SiteSetting => find(A(c).settings, (s) => s.key === key, 'the setting')

// The rule the tenant's layer is held to: the site's rule for this tenant when it has one in effect, else the site's.
function aboveOf(def: SiteSetting, own: TenantSetting['tenant']) {
  const rule = own?.rules?.find((r) => r.inEffect)
  // A key that governs the site's own people holds no tenant by its site layer (the server's TenantDefault).
  const site = def.ownPeopleOnly
    ? { lower: { mode: 'allow' } as SettingLower, floor: 'invite' }
    : { lower: def.site.lower, floor: def.site.value }
  return { lower: rule?.lower ?? site.lower, floor: rule?.value ?? site.floor, byRule: !!rule?.lower }
}

// `notify` is for the terms version only (anything else with it is 400).
function noticeRefusal(c: Ctx) {
  if ('notify' in c.body && c.params.key !== 'legal.version')
    throw new Refusal(400, 'invalid', 'notify is for legal.version only')
}
// A new, non-empty terms version with `notify` mails the layer's people one notice each.
function termsNotice(c: Ctx, layer: string, before: unknown, after: unknown) {
  if (c.params.key !== 'legal.version' || c.body.notify !== true || after === before || !after) return
  const people =
    layer === 'site'
      ? c.data.auth.users.map((u) => u.id)
      : (A(c).members[layer] ?? []).filter((m) => m.state === 'active').map((m) => m.userId)
  for (const id of people)
    c.data.sent.mail.push({ to: c.data.auth.users.find((u) => u.id === id)?.email ?? id, kind: 'terms_notice' })
}

// The default organization has no settings layer of its own (docs/api.md, "Settings by layer"): it follows the site, and
// every write of its layer (its values, the site's rules and locks for it, its plan) is refused.
function followsSite(tenant: string) {
  if (tenant === DEFAULT_TENANT)
    throw new Refusal(
      409,
      'default_follows_site',
      "The default organization has no settings of its own: it follows the site's. Change the site's settings instead.",
    )
}

export function tenantSetting(c: Ctx, tenant: string, def: SiteSetting): TenantSetting {
  if (tenant === DEFAULT_TENANT)
    return {
      key: def.key,
      kind: def.kind,
      layers: def.layers,
      ...(def.choices ? { choices: def.choices } : {}),
      ...(def.strictness ? { strictness: def.strictness } : {}),
      site: { value: def.site.value, lower: def.site.lower },
      tenant: null,
      effective: def.site.value,
    }
  const own = A(c).tenantRules[tenant]?.[def.key] ?? null
  const above = aboveOf(def, own)
  // A tenant's value under a minimum counts only while it is not looser than it (kept, not in effect, otherwise).
  if (own && own.value != null && !own.siteLocked && above.lower.mode === 'tighten')
    own.inEffect = !isLooser(def.strictness, def.kind, def.choices, own.value, above.floor)
  return {
    key: def.key,
    kind: def.kind,
    layers: def.layers,
    ...(def.choices ? { choices: def.choices } : {}),
    ...(def.strictness ? { strictness: def.strictness } : {}),
    site: { value: def.site.value, lower: def.site.lower },
    tenant: own ?? { value: null, lower: null, inEffect: true, siteLocked: false },
    ...(above.lower.mode === 'allow'
      ? {}
      : {
          reason: {
            by: above.byRule ? ('rule' as const) : ('site' as const),
            ...above.lower,
            // The server leaves out a floor that is no limit.
            ...(above.lower.mode === 'tighten' && above.floor !== null ? { floor: above.floor } : {}),
          },
        }),
    // A rule that is not in effect leaves the site's value.
    effective: own && own.inEffect && own.value !== null && own.value !== undefined ? own.value : above.floor,
  }
}

// A write of the allowed apps says which document of the layer it was made from (docs/api.md, "Third-party apps and tokens").
function thirdPartyBase(key: string, body: Record<string, unknown>, stored: unknown) {
  if (key !== 'thirdParty.apps' || !('value' in body)) return
  if (JSON.stringify(body.base ?? null) !== JSON.stringify(stored ?? null))
    throw new Refusal(409, 'conflict', 'thirdParty.apps was changed meanwhile', { current: stored ?? null })
}

// A rule as a write sends it: without a note it keeps the stored one, with one (even empty) it replaces it, and a
// rule that allows everything has none.
function ruleWritten(sent: SettingLower | null | undefined, stored: SettingLower | null | undefined): SettingLower {
  if (!sent || sent.mode === 'allow') return { mode: 'allow' }
  const note = sent.note !== undefined ? sent.note : stored?.note
  if ((note ?? '').length > 200) throw new Refusal(400, 'invalid', 'note is at most 200 characters')
  const { note: _drop, ...rest } = sent
  void _drop
  return note ? { ...rest, note } : rest
}

// A write does not newly allow an app that the site refuses; what was listed before stays.
function checkAllowedApps(c: Ctx, tenant: string, key: string, value: unknown, before: unknown) {
  if (key !== 'thirdParty.apps' || !value) return
  const had = (before as ThirdPartyAppsDoc | null)?.allow ?? []
  const entry = (value as ThirdPartyAppsDoc).allow.find((app) => !had.includes(app) && siteRefuses(c, tenant, app))
  if (entry !== undefined) throw new Refusal(409, 'app_not_allowed', 'This app is not allowed.', { entry })
}

// What the server refuses of a tenant's value under the rule above it.
function checkTenantValue(def: SiteSetting, above: ReturnType<typeof aboveOf>, v: unknown) {
  if (v === null || v === undefined) return
  if (above.lower.mode === 'lock') throw new Refusal(409, 'setting_locked', `${def.key} is locked`)
  if (above.lower.mode === 'tighten' && isLooser(def.strictness, def.kind, def.choices, v, above.floor))
    throw new Refusal(409, 'setting_restricted', `${def.key}: at least as strict as the site's value`)
  if (above.lower.mode === 'restrict') {
    const l = above.lower
    if (l.max !== undefined && typeof v === 'number' && v > l.max)
      throw new Refusal(409, 'setting_restricted', `${def.key}: at most ${l.max}`)
    if (l.options && !l.options.includes(v as string | boolean))
      throw new Refusal(409, 'setting_restricted', `${def.key}: one of the site's options`)
  }
}

function tenantView(c: Ctx, t: Tenant): Tenant {
  if (!t.default) return t
  return { ...t, usage: { ...t.usage, people: c.data.auth.users.length, spaces: spacesOf(c).length } }
}

function secretsOf(c: Ctx, tenant?: string) {
  const rows = tenant
    ? (A(c).secrets.tenants[tenant] ??= {
        'mail.password': { name: 'mail.password', set: false },
        'captcha.secret': { name: 'captcha.secret', set: false },
      })
    : A(c).secrets.site
  return rows
}

// A tenant's own sender as the server shows it, with whose mailer its messages go by now: its own when enabled, else the
// site's while mail.useSite is in effect and the site's mail is on, else none.
function tenantMailOf(c: Ctx): TenantMail {
  const base: TenantMail = A(c).tenantMail[c.params.id] ?? {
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
    sender: '',
  }
  const useSite = A(c).tenantRules[c.params.id]?.['mail.useSite']
  const lent = (useSite?.rules?.[0]?.value ?? useSite?.value) !== false
  return { ...base, sender: base.enabled ? 'tenant' : lent && A(c).mail.enabled ? 'site' : '' }
}

// The site's storage organization as the server shows it: the one in use (none: null) and the earlier ones.
function siteTargetsOf(c: Ctx) {
  const s = A(c).siteStorage
  return { target: s.target, old: [...s.old], toDelete: [...s.toDelete] }
}
function siteOnly(c: Ctx): void {
  if (!signedIn(c.data).siteAdmin) throw new Refusal(403, 'forbidden', 'site administrators only')
}

// A tenant's storage target as the server shows it: the one in use (none: null) and the earlier ones with spaces on them.
function storageTargetsOf(c: Ctx): StorageTargets {
  const s = A(c).storageTarget[c.params.id]
  return s ? { target: s.target, old: [...s.old] } : { target: null, old: [] }
}

// A tenant's own captcha provider as the server shows it: in force (`ready`) when it is on and complete.
function tenantCaptchaOf(c: Ctx): TenantCaptcha {
  const base: TenantCaptcha = A(c).tenantCaptcha[c.params.id] ?? {
    enabled: false,
    provider: 'image',
    siteKey: '',
    hasSecret: false,
    ready: false,
  }
  return { ...base, ready: base.enabled && (base.provider === 'image' || (base.siteKey !== '' && base.hasSecret)) }
}

// --- a tenant's own single sign-on (3.6 d3): the same providers, owned by the tenant ---

function tenantProvidersOf(c: Ctx): AuthProvider[] {
  return A(c).providers.filter((p) => p.owner === c.params.id)
}
// A provider as the server shows it: with the tenant's verified domains routed to it.
function withRoutes(c: Ctx, p: AuthProvider): AuthProvider {
  const routed = (A(c).domains[p.owner] ?? []).filter((d) => d.provider === p.id).map((d) => d.domain)
  return { ...p, domains: routed.sort() }
}
// The rotation of a SAML provider's signing key, as the server does it: a next certificate beside the current one, which a
// finish (a day later, or forced) makes the current one.
function samlRotate(c: Ctx, p: AuthProvider, step: 'start' | 'finish' | 'cancel'): AuthProvider {
  const s = p.saml
  if (!s) throw new Refusal(400, 'invalid', 'Only a SAML provider has a signing key to rotate.')
  if (step === 'start') {
    if (s.nextCertificate) throw new Refusal(409, 'rotation_in_progress', 'A rotation is under way.')
    s.nextCertificate = '-----BEGIN CERTIFICATE-----\nMIIC\n-----END CERTIFICATE-----\n'
    s.nextCertificateExpires = '2036-12-10T08:00:00Z'
    s.rotationStarted = now(c)
    return p
  }
  if (!s.nextCertificate) throw new Refusal(409, 'no_rotation', 'No rotation is under way.')
  if (step === 'finish') {
    const day = 24 * 3600 * 1000
    if (c.body.force !== true && c.now() - Date.parse(s.rotationStarted ?? '') < day)
      throw new Refusal(409, 'rotation_too_early', 'The identity provider needs time to read the next certificate.')
    s.certificate = s.nextCertificate
    s.certificateExpires = s.nextCertificateExpires ?? s.certificateExpires
  }
  s.nextCertificate = ''
  delete s.nextCertificateExpires
  delete s.rotationStarted
  return p
}
function tenantProvider(c: Ctx): AuthProvider {
  return find(tenantProvidersOf(c), (p) => p.id === c.params.provider, 'the provider')
}
// Turned on only once the tenant has a verified domain.
function needDomain(c: Ctx, on: boolean | undefined) {
  if (on && !(A(c).domains[c.params.id] ?? []).some((d) => d.verifiedAt))
    throw new Refusal(409, 'domain_required', 'Verify a domain for this organization first.')
}

// --- email domains ---

function domainsOf(c: Ctx, tenant: string): TenantDomain[] {
  return (A(c).domains[tenant] ??= [])
}
function domainOf(c: Ctx): TenantDomain {
  const key = decodeURIComponent(c.params.domain).toLowerCase()
  return find(domainsOf(c, c.params.id), (d) => d.domain === key || d.display === key, 'the domain')
}
// A code of the right form, the same for the same input (the fixtures have no randomness of their own).
export function codeFor(seed: string): string {
  let h = 2166136261
  for (const ch of seed) h = Math.imul(h ^ ch.charCodeAt(0), 16777619) >>> 0
  const abc = 'abcdefghijklmnopqrstuvwxyz234567'
  let out = ''
  for (let i = 0; i < 26; i++) {
    h = Math.imul(h ^ i, 16777619) >>> 0
    out += abc[h % 32]
  }
  return out
}
export function newDomain(key: string, at: string, codeExpires: string): TenantDomain {
  return {
    domain: key,
    display: key,
    mixedScript: false,
    state: 'unverified',
    verifiedAt: null,
    missingSince: null,
    lapsedAt: null,
    checkedAt: null,
    nextCheckAt: null,
    codeExpires,
    codeExpired: false,
    lastCheck: null,
    nextCheckAllowedAt: null,
    restrictOrgs: false,
    provider: null,
    join: 'off',
    recordName: `_petalbook.${key}`,
    code: null,
    records: null,
    created: at,
  }
}
// An administrator approves (the account is made, a member of the tenant) or denies a request that waits.
function decideJoin(c: Ctx, approve: boolean): JoinRequest {
  const j = find(A(c).joinRequests[c.params.id] ?? [], (x) => x.id === c.params.req, 'the request')
  if (j.state !== 'pending') throw new Refusal(409, 'join_decided', 'This request is no longer waiting.')
  const me = c.data.auth.users.find((u) => u.id === c.data.auth.signedIn)
  j.state = approve ? 'approved' : 'denied'
  j.decidedAt = rfc3339(c.now())
  j.decidedBy = me ? { id: me.id, name: me.name } : null
  if (approve) j.user = newId(c.data, '01JU')
  return { ...j }
}
// As a list shows it: never the code.
const listed = (d: TenantDomain): TenantDomain => ({ ...d, code: null, records: null })
// The CNAME only when the server has a public address (A(c).siteHost), as the server's.
const withCode = (c: Ctx, d: TenantDomain, code: string): TenantDomain => ({
  ...d,
  code,
  records: {
    txt: { name: d.recordName, value: `petalbook-verify=${code}` },
    cname: A(c).siteHost ? { name: d.recordName, target: `${code}.verify.${A(c).siteHost}` } : null,
  },
})

// What deleting a person does, worked out from the spaces they own: the ones nobody else is in go to the bin with
// them, the shared ones go to the heir named (and need one when none is).
function deletionPlan(c: Ctx, u: UserRec, heir?: string): UserDeletionPlan {
  const owned = spacesOf(c)
    .map((s) => adminSpace(c, s.info.id))
    .filter((s) => s.owner?.id === u.id)
  const ref = (s: AdminSpace) => ({ id: s.id, name: s.name, personal: s.personal })
  const shared = owned.filter((s) => !s.personal && s.members > 1)
  const to = heir ? c.data.auth.users.find((x) => x.id === heir) : undefined
  return {
    user: { id: u.id, username: u.username },
    recycle: owned.filter((s) => !shared.includes(s)).map((s) => ({ space: ref(s), bytes: 0 })),
    transfer: to ? shared.map((s) => ({ space: ref(s), to: { id: to.id, username: to.username }, why: 'heir' })) : [],
    leave: [],
    revoke: { tokens: 0, grants: 0, passkeys: 0, identities: 0, github: false, sessions: 0, connections: [] },
    groups: 0,
    needsHeir: to ? [] : shared.map(ref),
    blockers: u.id === c.data.auth.signedIn ? [{ reason: 'self' }] : [],
    bytes: 0,
    recycleDays: 30,
  }
}

function spacePreview(c: Ctx, s: SpaceData): SpaceDeletionPreview {
  return {
    space: { id: s.info.id, name: s.info.name },
    pages: s.pages.length,
    bytes: 0,
    heldBytes: 0,
    attachments: { inSpace: null, repository: false },
    members: adminSpace(c, s.info.id).members,
    groups: 0,
    drafts: 0,
    remote: { url: '', kept: false },
    assetsRemote: { url: '', kept: false },
    cache: 'local',
    exportable: true,
    recycleDays: 30,
  }
}

// --- a confirmed action ---------------------------------------------------------------------------------------------

// The features whose use is counted: switching one off while a tenant uses it needs change_capabilities'
// confirmation first (features.domains: its claims; features.ownSso: its own sign-in providers, 3.6 d3).
const COUNTED = ['features.domains', 'features.ownSso', 'features.ownCaptcha']

// Switching a counted feature off while tenants use it needs change_capabilities' confirmation first.
function capabilityRefusal(c: Ctx, tenant?: string) {
  const b = c.body as { value?: unknown; siteRule?: { value?: unknown } | null; confirm?: string }
  if (!COUNTED.includes(c.params.key) || b.confirm) return
  if (b.value !== false && b.siteRule?.value !== false) return
  refuseOff(c, capabilityLines(c, tenant, c.params.key))
}
// A plan whose rule has a counted feature off, given to (or changed for) tenants that use it.
function planRefusal(c: Ctx, rules: Record<string, unknown> | undefined, tenants: string[]) {
  if ((c.body as { confirm?: string }).confirm) return
  for (const key of COUNTED) {
    const r = rules?.[key] as { value?: unknown } | null | undefined
    if (r?.value !== false) continue
    refuseOff(
      c,
      capabilityLines(c, undefined, key).filter((l) => tenants.includes(l.tenant)),
    )
  }
}
function refuseOff(_c: Ctx, lines: CapabilityPlanLine[]) {
  if (lines.length) throw new Refusal(409, 'confirm_required', 'The feature is in use', { plan: lines })
}
function capabilityLines(c: Ctx, tenant?: string, key = 'features.domains'): CapabilityPlanLine[] {
  if (key === 'features.ownCaptcha') {
    return Object.entries(A(c).tenantCaptcha)
      .filter(([id, v]) => v.enabled && (!tenant || id === tenant))
      .map(([id, v]) => {
        const t = A(c).tenants.find((x) => x.id === id)
        return { tenant: id, slug: t?.slug ?? id, name: t?.name ?? id, feature: key, captcha: v.provider }
      })
  }
  if (key === 'features.ownSso') {
    const by = new Map<string, AuthProvider[]>()
    for (const p of A(c).providers)
      if (p.owner !== 'site' && (!tenant || p.owner === tenant)) by.set(p.owner, [...(by.get(p.owner) ?? []), p])
    return [...by].map(([id, list]) => {
      const t = A(c).tenants.find((x) => x.id === id)
      return {
        tenant: id,
        slug: t?.slug ?? id,
        name: t?.name ?? id,
        feature: key,
        providers: list.length,
        enabled: list.filter((p) => p.enabled).length,
      }
    })
  }
  return Object.entries(A(c).domains)
    .filter(([id, list]) => list.length > 0 && (!tenant || id === tenant))
    .map(([id, list]) => {
      const t = A(c).tenants.find((x) => x.id === id)
      return {
        tenant: id,
        slug: t?.slug ?? id,
        name: t?.name ?? id,
        feature: 'features.domains',
        domains: list.length,
        verified: list.filter((d) => d.verifiedAt).length,
        requests: waitingJoins(c, id).length,
      }
    })
}

// The requests to join a tenant that wait (by one of its domains, or any).
function waitingJoins(c: Ctx, tenant: string, domain?: string): JoinRequest[] {
  return (A(c).joinRequests[tenant] ?? []).filter((j) => j.state === 'pending' && (!domain || j.domain === domain))
}
// Turning a domain's join off, or removing it, while requests wait needs domain_join_off's confirmation first; with
// it, they are canceled.
function joinOff(c: Ctx, domain: string, confirm: string | undefined) {
  const waiting = waitingJoins(c, c.params.id, domain)
  if (waiting.length === 0) return
  if (!confirm) {
    const line: JoinOffPlanLine = { tenant: c.params.id, domain, requests: waiting.length }
    throw new Refusal(409, 'confirm_required', 'People are waiting to join by this domain', { plan: [line] })
  }
  for (const j of waiting) {
    j.state = 'cancelled'
    j.decidedAt = rfc3339(c.now())
  }
}

// What set_emergency would do to the membership, and what would refuse it.
function emergencyPlan(c: Ctx, m: OrgMemberRec, on: boolean) {
  const u = find(c.data.auth.users, (x) => x.id === m.userId, 'the person')
  const tenant = c.params.tenant ?? ''
  const others = membersOf(c, tenant).filter((x) => x.emergency && x.userId !== m.userId).length
  const count = others + (m.emergency ? 1 : 0)
  const ready = m.role === 'admin' && m.state === 'active' && !!u.passkeys
  const ssoOnly = A(c).tenantRules[tenant]?.['signin.ssoOnly']?.value === true
  const blockers: { reason: 'emergency_not_ready' | 'emergency_limit' | 'last_emergency_account' }[] = []
  if (on && !m.emergency && !ready) blockers.push({ reason: 'emergency_not_ready' })
  else if (on && !m.emergency && count >= 2) blockers.push({ reason: 'emergency_limit' })
  else if (!on && m.emergency && ssoOnly && others === 0) blockers.push({ reason: 'last_emergency_account' })
  const line: EmergencyPlanLine = {
    tenant,
    user: u.id,
    username: u.username,
    name: u.name,
    emergency: on,
    current: m.emergency,
    ready,
    count,
    ssoOnly,
  }
  return { plan: [line], blockers }
}

function confirmPlan(c: Ctx): ConfirmResult {
  const b = c.body as { action: string; spaces?: string[]; users?: string[]; items?: string[]; heir?: string }
  const token = `c_${newId(c.data, '')}`
  if (b.action === 'set_emergency') {
    const body = c.body as { tenant?: string; users?: string[]; emergency?: boolean }
    c.params.tenant = body.tenant ?? ''
    const m = find(membersOf(c, c.params.tenant), (x) => x.userId === body.users?.[0], 'the member')
    const p = emergencyPlan(c, m, body.emergency === true)
    A(c).confirms[token] = { action: 'set_emergency', spaces: [], users: body.users ?? [], items: [] }
    return {
      confirm: token,
      expires: rfc3339(c.now() + 600_000),
      count: 3,
      plan: p.plan as unknown as ConfirmResult['plan'],
      bytes: 0,
      needsHeir: [],
      blockers: p.blockers,
    }
  }
  if (b.action === 'rebuild_site') {
    if (!signedIn(c.data).siteAdmin) throw new Refusal(404, 'not_found', 'Not found.')
    const target = A(c).siteStorage.target
    if (!target || target.state === 'broken')
      throw new Refusal(409, 'no_site_storage' as never, 'The site has no usable storage organization.')
    A(c).confirms[token] = { action: 'rebuild_site', spaces: [], users: [], items: [] }
    const line = { action: 'rebuild_site', target: target.id, owner: target.owner, installation: target.installation }
    return {
      confirm: token,
      expires: rfc3339(c.now() + 600_000),
      count: 1,
      plan: [line] as unknown as ConfirmResult['plan'],
      bytes: 0,
      needsHeir: [],
      blockers: [],
    }
  }
  if (b.action === 'domain_join_off') {
    const { tenant = '', domain = '' } = c.body as { tenant?: string; domain?: string }
    const line: JoinOffPlanLine = { tenant, domain, requests: waitingJoins(c, tenant, domain).length }
    return {
      confirm: token,
      expires: rfc3339(c.now() + 600_000),
      count: 2,
      plan: [line] as unknown as ConfirmResult['plan'],
      bytes: 0,
      needsHeir: [],
      blockers: [],
    }
  }
  if (b.action === 'change_capabilities') {
    const plan = capabilityLines(c, (c.body as { tenant?: string }).tenant, (c.body as { key?: string }).key)
    return {
      confirm: token,
      expires: rfc3339(c.now() + 600_000),
      count: 2,
      plan: plan as unknown as ConfirmResult['plan'],
      bytes: 0,
      needsHeir: [],
      blockers: [],
    }
  }
  const mode = (c.body as { mode?: StorageMode }).mode
  const attachments = (c.body as { attachments?: 'stay' }).attachments
  A(c).confirms[token] = {
    action: b.action,
    spaces: b.spaces ?? [],
    users: b.users ?? [],
    items: b.items ?? [],
    mode,
    attachments,
  }
  const spaces = (b.spaces ?? []).map((id) => {
    const s = spacesOf(c).find((x) => x.info.id === id)
    if (s && b.action === 'delete_spaces') return spacePreview(c, s)
    if (s && b.action === 'move_storage') {
      const at = modeOfSpace(c.data, id)
      const held = mode === 'server' ? undefined : s.apart
      return {
        space: { id, name: s.info.name },
        action: b.action,
        from: at.mode,
        target: at.target,
        to: mode,
        ...(held && { files: held.files, bytes: held.bytes, attachments: held.attachments ?? 'stay' }),
      }
    }
    return { space: { id, name: s?.info.name ?? id }, action: b.action }
  })
  const needsHeir: ConfirmResult['needsHeir'] = []
  const blockers: ConfirmResult['blockers'] = []
  // The spaces a move could not start for now: the bulk job lists them as failed, and the rest move.
  if (b.action === 'move_storage')
    for (const id of b.spaces ?? []) {
      const why = moveRefusal(c, id, mode)
      const wait = why ? null : cooldownRefusal(c, id)
      if (why) blockers.push({ space: id, reason: why.code, message: why.message })
      else if (wait) blockers.push({ space: id, reason: wait.code, message: wait.message, retryAt: wait.retryAt })
    }
  const users = (b.users ?? []).map((id) => {
    const u = c.data.auth.users.find((x) => x.id === id)
    if (u && b.action === 'delete_users') {
      const p = deletionPlan(c, u, b.heir)
      if (p.needsHeir.length) needsHeir.push({ user: id, spaces: p.needsHeir })
      for (const k of p.blockers) blockers.push({ user: id, reason: k.reason })
      return p
    }
    return { user: { id, username: u?.username ?? id }, action: b.action }
  })
  const items = (b.items ?? []).map((id) => {
    const r = A(c).recycle.find((x) => x.id === id)
    return {
      item: id,
      kind: r?.kind ?? 'space',
      name: r?.space?.name ?? r?.user?.username ?? id,
      bytes: 0,
      action: b.action,
      deletedAt: r?.deletedAt ?? now(c),
    }
  })
  const plan = [...spaces, ...users, ...items] as ConfirmResult['plan']
  return {
    confirm: token,
    expires: rfc3339(c.now() + 300_000),
    count: plan.length,
    plan,
    bytes: 0,
    needsHeir,
    blockers,
  }
}

// What a confirmed action does to the things it named: the job is done at once, and the records show the result.
function applyBulk(
  c: Ctx,
  plan: {
    action: string
    spaces: string[]
    users: string[]
    items: string[]
    mode?: StorageMode
    attachments?: 'stay'
  },
): Job['failed'] {
  const failed: Job['failed'] = []
  for (const id of plan.spaces) {
    const s = spacesOf(c).find((x) => x.info.id === id)
    if (!s) continue
    if (plan.action === 'move_storage') {
      // Each space that can be moved gets a move of its own, which then runs as one started alone does.
      const why =
        moveRefusal(c, id, plan.mode) ??
        (plan.mode === 'server' ? null : stayRefusal(s, plan)) ??
        cooldownRefusal(c, id)
      if (why) failed.push({ id, error: why.message, code: why.code })
      else if (plan.mode) startMove(c, id, plan.mode)
      continue
    }
    const extra = A(c).spaceExtra[id] ?? {}
    const storage = (patch: object) =>
      (A(c).spaceExtra[id] = { ...extra, storage: { ...adminSpace(c, id).storage, ...patch } })
    if (plan.action === 'disable_spaces') {
      s.disabledBySite = s.disabledBySite || actsAsSite(c)
      s.info.disabled = true
    } else if (plan.action === 'enable_spaces') {
      if (s.disabledBySite && !actsAsSite(c))
        failed.push({ id, error: 'The site’s administrators did this.', code: 'site_decision' })
      else {
        s.disabledBySite = false
        s.info.disabled = false
      }
    } else if (plan.action === 'pin') storage({ pinned: true })
    else if (plan.action === 'unpin') storage({ pinned: false })
    else if (plan.action === 'evict') storage({ cache: 'evicted' })
    else if (plan.action === 'delete_spaces') {
      for (const list of [c.data.spaces, A(c).otherSpaces]) if (list.includes(s)) remove(list, s)
      recycled(c, { kind: 'space', space: { id, name: s.info.name, personal: s.info.personal } })
    }
  }
  for (const id of plan.users) {
    const u = c.data.auth.users.find((x) => x.id === id)
    if (!u) continue
    if (plan.action === 'disable_users') u.disabled = true
    else if (plan.action === 'enable_users') u.disabled = false
    else if (plan.action === 'delete_users') {
      remove(c.data.auth.users, u)
      recycled(c, { kind: 'user', user: { id, username: u.username } })
    }
  }
  if (plan.action === 'restore' || plan.action === 'purge')
    A(c).recycle = A(c).recycle.filter((r) => !plan.items.includes(r.id))
  return failed
}

function startMove(c: Ctx, id: string, to: StorageMode): Job {
  const job = jobOf(c, { kind: 'storage.move', subject: id, state: 'queued', total: MOVE_STEPS, done: 0 })
  A(c).storageMoves[id] = { job: job.id, space: id, to, since: c.now() }
  if (!ownsSpace(c, id)) A(c).exemptMoves.push(job.id)
  return job
}

const ownsSpace = (c: Ctx, id: string) => spacesOf(c).find((s) => s.info.id === id)?.info.role === 'owner'

// The cooldown holds a space's owner; an administrator who does not own the space moves it for somebody else.
function cooldownRefusal(c: Ctx, id: string): { code: string; message: string; retryAt: string } | null {
  const retryAt = retryAtOf(c.data, id, c.now())
  if (!retryAt || !ownsSpace(c, id)) return null
  return {
    code: 'move_cooldown',
    message: 'The space was moved a short time ago: it can be moved again after the time given.',
    retryAt,
  }
}

// Why a space cannot be moved to the mode now, as the server's planning says (null: it can).
function moveRefusal(c: Ctx, id: string, to: StorageMode | undefined): { code: string; message: string } | null {
  if (to !== 'tenant' && to !== 'server' && to !== 'own' && to !== 'site')
    return { code: 'invalid', message: 'Mode is server, own, tenant or site.' }
  if (isMoving(c.data, id))
    return { code: 'busy', message: 'it is being moved to another storage place; wait for the move to end' }
  if (connectActive(c.data, id))
    return { code: 'busy', message: 'it is being connected to a repository; wait for that to end' }
  const at = modeOfSpace(c.data, id)
  if (to === 'tenant') {
    const eff = effectiveStorage(c.data)
    if (!eff.usable || eff.mode !== 'tenant')
      return { code: 'no_storage_target', message: 'This organization has no storage target to make a space at.' }
    if (at.mode === 'tenant' && at.target === eff.target)
      return { code: 'conflict', message: "it is stored at the organization's storage target already" }
  }
  if (to === 'site') {
    if (!siteUsable(c.data))
      return { code: 'no_site_storage', message: 'The site has no storage organization to make a space in.' }
    if (at.mode === 'site') return { code: 'conflict', message: 'it is stored in the site’s storage already' }
  }
  if (to === 'server' && at.mode === 'server')
    return { code: 'conflict', message: 'it is stored on the server already' }
  if (to === 'own' && at.mode === 'own') return { code: 'conflict', message: 'it follows a remote of its own already' }
  if (to === 'own' && (at.mode === 'tenant' || at.mode === 'site'))
    return {
      code: 'conflict',
      message:
        'a space made at the organization’s storage target stays at it; move it to the server first, then connect a remote of its own',
    }
  return null
}

// An organization's memberships as the members list shows them: the name and address of the account and nothing else.
// The console's warning: the tenant requires single sign-on and no emergency account of it is ready.
function emergencyWarning(c: Ctx, tenant: string): boolean {
  if (A(c).tenantRules[tenant]?.['signin.ssoOnly']?.value !== true) return false
  return !membersOf(c, tenant).some((m) => m.emergency && memberView(c, m).ready)
}

function memberView(c: Ctx, m: OrgMemberRec) {
  const u = find(c.data.auth.users, (x) => x.id === m.userId, 'the person')
  return {
    userId: u.id,
    username: u.username,
    name: u.name,
    email: u.email,
    role: m.role,
    via: m.via,
    state: m.state,
    emergency: m.emergency,
    // An active administrator with a password and a passkey.
    ready: m.role === 'admin' && m.state === 'active' && !!u.passkeys,
    joined: m.joined,
    disabled: u.disabled,
    you: u.id === c.data.auth.signedIn,
  }
}
const membersOf = (c: Ctx, tenant: string): OrgMemberRec[] => (A(c).members[tenant] ??= [])
const memberOf = (c: Ctx): OrgMemberRec =>
  find(membersOf(c, c.params.tenant), (m) => m.userId === c.params.id, 'the member')

// What the site's terms and contact address lack, as the status page warns of it.
function legalOf(c: Ctx): LegalStatus {
  const text = (key: string) => String(A(c).settings.find((s) => s.key === key)?.site.value ?? '')
  const registrationOpen = text('registration.mode') === 'open'
  const publicSpaces = spacesOf(c).some(serving)
  const terms = text('legal.termsUrl')
  const reached = registrationOpen || publicSpaces
  const notices: LegalNotice[] = []
  if (reached && contactOf(c) === '') notices.push('contact_missing')
  if (reached && terms === '') notices.push('terms_missing')
  if ((terms || text('legal.privacyUrl')) && text('legal.version') === '') notices.push('version_missing')
  return { registrationOpen, publicSpaces, notices }
}

// What GET /api/admin/storage answers without a level.
function storageBody(c: Ctx): AdminStorageBody {
  const levels = levelsOf(c)
  const asked = (level: string) => level === 'new' || level === 'all'
  const spaces = spacesOf(c).map((s) => adminSpace(c, s.info.id).storage)
  const affected = (notices: (RemoteNotice | null | undefined)[]) => ({
    inGrace: notices.filter((n) => n && !n.overdue).length,
    overdue: notices.filter((n) => n?.overdue).length,
    exempt: 0,
  })
  return {
    // Each pair is told only while its level asks for repositories.
    remotes: {
      ...(asked(levels.notes) ? { from: now(c), since: now(c) } : {}),
      ...(asked(levels.assets) ? { assetsFrom: now(c), assetsSince: now(c) } : {}),
    },
    git: { version: '2.53.0', partialClone: true },
    affected: {
      ...affected(spaces.map((s) => s.remote)),
      assets: affected(spaces.map((s) => s.assetsRemote)),
    },
    summary: {
      tenant: null,
      spaces: cacheCounts(c),
      people: c.data.auth.users.length,
      dormant: 0,
      heldBytes: 0,
      usageBytes: 0,
      assetCacheBytes: 0,
      recycle: { items: A(c).recycle.length, bytes: 0 },
      exports: { items: A(c).exports.length, bytes: 0 },
      remotes: { inGrace: 0, overdue: 0 },
      recycleDays: 30,
      diskFreeBytes: 50 * 1024 ** 3,
      measuredAt: now(c),
    },
  }
}

// The storage rules in one write: all of it, or nothing. Only where it ends is checked.
function putStorageRules(c: Ctx): AdminStorageBody {
  siteAdministrator(c)
  const { remotes = {}, assets = {} } = c.body as PutStorageRules
  const given = new Map<string, unknown>()
  for (const [part, values] of [
    ['remotes', remotes],
    ['assets', assets],
  ] as const)
    for (const [name, value] of Object.entries(values)) given.set(`storage.${part}.${name}`, value)
  const invalid = (key: string) => new Refusal(400, 'invalid', `${key} cannot be that`, { key })
  for (const [key, value] of given) {
    const s = siteOf(c, key)
    if (s.site.fromFlag) throw new Refusal(409, 'setting_restricted', `${key} is fixed by the server`, { key })
    if (s.choices && !s.choices.includes(value as string)) throw invalid(key)
    if (s.kind === 'boolean' && typeof value !== 'boolean') throw invalid(key)
    if (s.kind === 'limit' && !(Number.isInteger(value) && (value as number) >= 0 && (value as number) <= 365))
      throw invalid(key)
  }
  // A level of their own that begins takes the notes' values, unless this write names its own.
  if (given.get('storage.assets.separate') === true && siteOf(c, 'storage.assets.separate').site.value !== true)
    for (const name of ['scope', 'graceDays'])
      if (!given.has(`storage.assets.${name}`))
        given.set(
          `storage.assets.${name}`,
          given.get(`storage.remotes.${name}`) ?? siteOf(c, `storage.remotes.${name}`).site.value,
        )
  const end = <T>(key: string) => (given.has(key) ? given.get(key) : siteOf(c, key).site.value) as T
  const separate = end<boolean>('storage.assets.separate')
  const notes = end<OwnLevel>('storage.remotes.scope')
  const to = { notes, separate, assets: separate ? end<OwnLevel>('storage.assets.scope') : notes }
  if (refusalOf(c, to))
    throw new Refusal(409, 'conflict', 'the attachments would have no place', {
      key: 'storage.assets.scope',
      ...(to.assets === 'off' ? { current: { setting: 'storage.bucket' } } : {}),
    })
  for (const [key, value] of given) siteOf(c, key).site.value = value
  return storageBody(c)
}

export const adminRoutes: Route[] = [
  // --- an organization's members: role, suspension and removal; never the account ---
  [
    'GET',
    '/api/admin/tenants/:tenant/members',
    (c) => {
      // The default organization has no memberships (its people are accounts): as the server, no such tenant here.
      if (c.params.tenant === DEFAULT_TENANT) throw new Refusal(404, 'not_found', 'No such tenant.')
      const q = c.query
      const rows = membersOf(c, c.params.tenant)
        .map((m) => memberView(c, m))
        .filter((m) => has(`${m.username} ${m.name}`, q.get('q')))
        .filter((m) => !q.get('role') || m.role === q.get('role'))
        .filter((m) => !q.get('state') || m.state === q.get('state'))
      rows.sort((a, b) => a.name.localeCompare(b.name))
      const p = page(c, rows)
      return { members: p.items, next: p.next, emergencyWarning: emergencyWarning(c, c.params.tenant) }
    },
  ],
  [
    'PATCH',
    '/api/admin/tenants/:tenant/members/:id',
    (c) => {
      const m = memberOf(c)
      const b = c.body as { role?: OrgMemberRec['role']; state?: OrgMemberRec['state'] }
      if (b.role) m.role = b.role
      if (b.state) m.state = b.state
      return { member: memberView(c, m) }
    },
  ],
  [
    'PUT',
    '/api/admin/tenants/:tenant/members/:id/emergency',
    (c) => {
      const m = memberOf(c)
      const b = c.body as { emergency?: boolean; confirm?: string }
      if (typeof b.emergency !== 'boolean') throw new Refusal(400, 'invalid', 'Send emergency as true or false.')
      const plan = emergencyPlan(c, m, b.emergency)
      if (!b.confirm)
        throw new Refusal(
          409,
          'confirm_required',
          'Designating an emergency account changes how the organization is entered',
          {
            plan: plan.plan,
          },
        )
      if (!A(c).confirms[b.confirm]) throw new Refusal(404, 'not_found', 'No such confirmation.')
      delete A(c).confirms[b.confirm]
      const refusal = plan.blockers[0]
      if (refusal) throw new Refusal(409, refusal.reason, refusal.reason)
      m.emergency = b.emergency
      return { member: memberView(c, m) }
    },
  ],
  [
    'DELETE',
    '/api/admin/tenants/:tenant/members/:id',
    (c) => {
      remove(membersOf(c, c.params.tenant), memberOf(c))
    },
  ],
  // --- people ---
  [
    'GET',
    '/api/users',
    (c) => {
      const q = c.query
      const rows = c.data.auth.users
        .filter((u) => has(`${u.username} ${u.name}`, q.get('q')))
        .filter((u) => !q.get('role') || (q.get('role') === 'site' ? u.siteAdmin : u.role === q.get('role')))
        .filter((u) => !q.get('state') || (q.get('state') === 'disabled') === u.disabled)
        .filter((u) => !q.get('enabled') || !u.disabled)
        .filter((u) => !q.get('tenant') || peopleOf(c.data, q.get('tenant')!).has(u.id))
        .map((u) => userView(c, u))
      // The order the list was asked in (the oldest first when it was not).
      const by = c.query.get('sort') === 'name' ? 'name' : 'created'
      const sign = c.query.get('order') === 'desc' ? -1 : 1
      rows.sort((a, b) => sign * String(a[by]).localeCompare(String(b[by])))
      const p = page(c, rows)
      return { users: p.items, next: p.next }
    },
  ],
  [
    'GET',
    '/api/users/:id',
    (c) => {
      const u = userOf(c, c.params.id)
      const v = userView(c, u, 'one')
      return {
        user: {
          ...v,
          emails: u.email ? [{ email: u.email, primary: true, verified: u.emailVerified, created: u.created }] : [],
        },
      }
    },
  ],
  [
    'PATCH',
    '/api/users/:id',
    (c) => {
      const u = userOf(c, c.params.id)
      const { quota, emailMode: _mode, ...rest } = c.body
      void _mode
      // The address stays unique on the whole server: another account's, verified or not, is refused (docs/api.md).
      if (typeof rest.email === 'string' && rest.email !== '' && rest.email !== u.email) {
        const holder = c.data.auth.users.find((o) => o.id !== u.id && o.email === rest.email)
        if (holder) throw new Refusal(409, 'email_taken', 'That address belongs to another account.')
      }
      if (rest.username !== undefined) rest.username = chooseUsername(c, u, rest.username, true)
      Object.assign(u, rest)
      if (quota)
        person(c, u.id).quota = {
          spaces: null,
          bytes: null,
          pages: null,
          fileBytes: null,
          ...person(c, u.id).quota,
          ...quota,
        }
      return { user: userView(c, u, 'change') }
    },
  ],
  [
    'DELETE',
    '/api/users/:id',
    (c) => {
      const u = userOf(c, c.params.id)
      remove(c.data.auth.users, u)
      return recycled(c, { kind: 'user', user: { id: u.id, username: u.username } })
    },
  ],
  [
    'GET',
    '/api/users/:id/memberships',
    (c) => ({
      // The spaces a person owns (the console's records know no other membership).
      spaces: spacesOf(c)
        .filter((s) => adminSpace(c, s.info.id).owner?.id === userOf(c, c.params.id).id)
        .map((s) => ({ id: s.info.id, name: s.info.name, role: 'owner', personal: s.info.personal })),
      groups: A(c)
        .groups.filter((g) => g.members.includes(c.params.id))
        .map((g) => ({ id: g.id, name: g.name, source: g.source })),
    }),
  ],
  [
    'GET',
    '/api/users/:id/sessions',
    (c) => ({
      sessions: person(c, c.params.id).sessions.map((s) => ({ ...s, client: s.client ?? null })),
    }),
  ],
  [
    'DELETE',
    '/api/users/:id/sessions',
    (c) => {
      const p = person(c, c.params.id)
      const ended = p.sessions.length
      p.sessions = []
      return { ended }
    },
  ],
  [
    'DELETE',
    '/api/users/:id/sessions/:session',
    (c) => {
      const p = person(c, c.params.id)
      p.sessions = p.sessions.filter((s) => s.id !== c.params.session)
    },
  ],
  ['GET', '/api/users/:id/links', (c) => ({ links: person(c, c.params.id).links })],
  [
    'DELETE',
    '/api/users/:id/links/:link',
    (c) => {
      const p = person(c, c.params.id)
      p.links = p.links.filter((l) => l.id !== c.params.link)
    },
  ],
  ['GET', '/api/users/:id/passkeys', (c) => ({ passkeys: person(c, c.params.id).passkeys })],
  [
    'DELETE',
    '/api/users/:id/passkeys/:passkey',
    (c) => {
      const p = person(c, c.params.id)
      p.passkeys = p.passkeys.filter((k) => k.id !== c.params.passkey)
    },
  ],
  ['POST', '/api/users/:id/password', () => undefined],
  [
    'POST',
    '/api/users/:id/password-reset',
    (c) => {
      const u = userOf(c, c.params.id)
      c.data.sent.mail.push({ to: u.email, kind: 'reset' })
      return { sent: true }
    },
  ],
  [
    // An account made by hand: no password, a one-time link that sets it (mailed too when mail is on and there is an
    // address). Not gated by the registration mode.
    'POST',
    '/api/admin/users',
    (c) => {
      const { name, email = '', role = 'member' } = c.body
      const acting = /^tenant:(.+)$/.exec(c.fx.requests.at(-1)?.scope ?? '')?.[1]
      // An organization's administrator gives only an address of its verified domains, said before anybody is looked
      // up (docs/api.md, "Creating an account", "Which address").
      if (email && (acting || !signedIn(c.data).siteAdmin)) {
        const own = c.body.tenant ?? acting ?? signedIn(c.data).tenant?.id ?? ''
        const domain = String(email)
          .slice(String(email).lastIndexOf('@') + 1)
          .toLowerCase()
        if (!(A(c).domains[own] ?? []).some((d) => d.verifiedAt && d.domain === domain))
          throw new Refusal(403, 'address_needs_invite', 'Only addresses of the organization can be set.')
      }
      const username = c.body.username || madeUsername(c.data.auth.users, name)
      if (c.data.auth.users.some((u) => u.username === username))
        throw new Refusal(409, 'exists', 'That username is taken.')
      if (email && c.data.auth.users.some((u) => u.email === email))
        throw new Refusal(409, 'email_taken', 'That address belongs to an account.')
      const tenant = A(c).tenants.find((t) => t.id === (c.body.tenant ?? acting ?? DEFAULT_TENANT))
      if (!tenant) throw new Refusal(404, 'not_found', 'No such tenant.')
      if (role === 'admin' && tenant.default && signedIn(c.data).siteAdmin && c.body.siteAdmin === undefined)
        throw new Refusal(400, 'site_admin_explicit', 'Say whether this makes a site administrator.')
      const me = signedIn(c.data)
      const rec: UserRec = {
        ...me,
        id: newId(c.data, '01FU'),
        username,
        name: name || username,
        email,
        emailVerified: false,
        role,
        siteAdmin: role === 'admin' && tenant.default && c.body.siteAdmin === true,
        passkeys: undefined,
        password: '',
        tenant: { id: tenant.id, name: tenant.name, slug: tenant.slug },
        created: now(c),
        // The language an administrator gave, else none yet (docs/api.md, "The account's language").
        lang: resolveLanguage(c.body.lang),
        permissions: undefined,
      }
      add(c.data.auth.users, rec)
      const { password: _p, passkeys: _k, permissions: _perm, ...made } = rec
      void _p
      void _k
      void _perm
      const mailed = c.data.auth.forgot && email !== ''
      const token = `welcome-${rec.id}`
      if (mailed) c.data.sent.mail.push({ to: email, kind: 'welcome', token: `${token}-mail` })
      return reply(201, {
        user: made,
        signIn: 'link',
        link: `https://notes.example.test/reset-password#${token}`,
        expires: rfc3339(c.now() + 7 * 86_400_000),
        mail: mailed ? 'sent' : 'none',
      })
    },
  ],
  ['GET', '/api/invites', (c) => ({ invites: A(c).invites })],
  [
    'POST',
    '/api/invites',
    (c) => {
      const me = signedIn(c.data)
      const inv = add(A(c).invites, {
        id: newId(c.data, '01IV'),
        role: c.body.role ?? 'member',
        created: now(c),
        expires: rfc3339(c.now() + (c.body.days ?? 7) * 86_400_000),
        createdBy: me.username,
        tenant: DEFAULT_TENANT,
      })
      const { createdBy: _by, ...made } = inv
      void _by
      return reply(201, { ...made, token: `invite-${inv.id}`, siteAdmin: false })
    },
  ],
  [
    'DELETE',
    '/api/invites/:id',
    (c) =>
      remove(
        A(c).invites,
        find(A(c).invites, (i) => i.id === c.params.id),
      ),
  ],
  [
    'GET',
    '/api/admin/users/:id/deletion',
    (c) => deletionPlan(c, userOf(c, c.params.id), c.query.get('heir') ?? undefined),
  ],
  // --- spaces ---
  [
    'GET',
    '/api/admin/spaces',
    (c) => {
      const q = c.query
      const rows = spacesOf(c)
        .map((s) => adminSpace(c, s.info.id))
        .filter((s) => has(s.name, q.get('q')))
        .filter((s) => !q.get('cache') || s.storage.cache === q.get('cache'))
        .filter((s) => !q.get('owner') || s.owner?.id === q.get('owner'))
        .filter((s) => !q.get('overdue') || s.storage.remote?.overdue)
        .filter((s) => missingFits(q.get('missing'), s.storage.missing))
        .filter((s) => !q.get('pinned') || s.storage.pinned)
        .filter((s) => !q.get('exempt') || s.storage.exempt)
      // Sorted only when asked for, as the server does; a space never measured or never used goes last.
      const sort = q.get('sort')
      if (sort === 'bytes' || sort === 'name') {
        const dir = (q.get('order') ?? (sort === 'name' ? 'asc' : 'desc')) === 'asc' ? 1 : -1
        const key = (s: AdminSpace) => (sort === 'name' ? s.name : s.sizeBytes)
        rows.sort((a, b) => {
          const x = key(a)
          const y = key(b)
          if (x === null || y === null) return x === y ? 0 : x === null ? 1 : -1
          return (x < y ? -1 : x > y ? 1 : 0) * dir
        })
      }
      return page(c, rows)
    },
  ],
  ['GET', '/api/admin/spaces/:id', (c) => adminSpace(c, c.params.id)],
  [
    'PUT',
    '/api/admin/spaces/:id/storage',
    (c) => {
      const cur = adminSpace(c, c.params.id)
      const storage = { ...cur.storage }
      if ('pin' in c.body) storage.pinned = !!c.body.pin
      if ('exempt' in c.body) storage.exempt = !!c.body.exempt
      if ('keep' in c.body) storage.kept = !!c.body.keep
      A(c).spaceExtra[c.params.id] = { ...A(c).spaceExtra[c.params.id], storage }
      return adminSpace(c, c.params.id)
    },
  ],
  [
    'POST',
    '/api/admin/spaces/:id/evict',
    (c) => {
      const cur = adminSpace(c, c.params.id)
      A(c).spaceExtra[c.params.id] = { ...A(c).spaceExtra[c.params.id], storage: { ...cur.storage, cache: 'evicted' } }
    },
  ],
  [
    'POST',
    '/api/admin/spaces/:id/archive',
    (c) => {
      const cur = adminSpace(c, c.params.id)
      if (cur.sync === 'local') throw new Refusal(409, 'archive_needs_remote', 'The space has no remote.')
      if (cur.storage.pinned || cur.storage.kept)
        throw new Refusal(409, 'busy', 'The space is not archived: it is pinned or kept.', {
          reason: cur.storage.pinned ? 'it is pinned' : 'it is kept',
        })
      const { restore: _r, ...storage } = cur.storage
      void _r
      A(c).spaceExtra[c.params.id] = {
        ...A(c).spaceExtra[c.params.id],
        storage: { ...storage, cache: 'archived', archivedAt: now(c), cloneBytes: 0, indexBytes: 0 },
      }
      return reply(202, { space: c.params.id, cache: 'archived' })
    },
  ],
  [
    'POST',
    '/api/admin/spaces/:id/restore',
    (c) => {
      const cur = adminSpace(c, c.params.id)
      if (cur.storage.cache === 'restoring') return reply(202, { space: c.params.id, cache: 'restoring' })
      if (cur.storage.cache !== 'archived' && cur.storage.cache !== 'evicted')
        throw new Refusal(409, 'conflict', 'The space is not evicted or archived.')
      startRestore(c.data, c.params.id, c.now())
      return reply(202, { space: c.params.id, cache: 'restoring' })
    },
  ],
  [
    'POST',
    '/api/admin/spaces/:id/size',
    (c) => {
      // What measuring finds is what a test put in the space's record (nothing: an empty directory).
      const had = A(c).spaceExtra[c.params.id]
      const out = { sizeBytes: had?.sizeBytes ?? 0, sizeAt: had?.sizeAt ?? now(c) }
      A(c).spaceExtra[c.params.id] = { ...had, ...out }
      return out
    },
  ],
  [
    'POST',
    '/api/admin/spaces/:id/transfer',
    (c) => {
      const u = userOf(c, c.body.userId)
      A(c).spaceExtra[c.params.id] = { ...A(c).spaceExtra[c.params.id], owner: who(u) }
    },
  ],
  [
    'POST',
    '/api/admin/spaces/:id/takeover',
    (c) => {
      A(c).spaceExtra[c.params.id] = { ...A(c).spaceExtra[c.params.id], owner: who(signedIn(c.data)) }
    },
  ],
  [
    'POST',
    '/api/admin/spaces/:id/disable',
    (c) => {
      const s = find(spacesOf(c), (x) => x.info.id === c.params.id)
      s.disabledBySite = s.disabledBySite || actsAsSite(c)
      s.info.disabled = true
    },
  ],
  [
    'POST',
    '/api/admin/spaces/:id/enable',
    (c) => {
      const s = find(spacesOf(c), (x) => x.info.id === c.params.id)
      if (!actsAsSite(c)) refuseSites(!!s.disabledBySite)
      s.disabledBySite = false
      s.info.disabled = false
    },
  ],
  [
    'DELETE',
    '/api/admin/spaces/:id',
    (c) => {
      const s = find(spacesOf(c), (x) => x.info.id === c.params.id, 'the space')
      for (const list of [c.data.spaces, A(c).otherSpaces]) if (list.includes(s)) remove(list, s)
      return recycled(c, {
        kind: 'space',
        space: { id: s.info.id, name: s.info.name, personal: s.info.personal },
        reason: c.body.reason ?? '',
      })
    },
  ],
  [
    'GET',
    '/api/admin/spaces/:id/deletion',
    (c) =>
      spacePreview(
        c,
        find(spacesOf(c), (x) => x.info.id === c.params.id, 'the space'),
      ),
  ],
  [
    'POST',
    '/api/admin/spaces/:id/view',
    (c) => {
      const v = { since: now(c), until: rfc3339(c.now() + 3_600_000) }
      A(c).views[c.params.id] = v
      return { space: c.params.id, until: v.until }
    },
  ],
  ['DELETE', '/api/admin/spaces/:id/view', (c) => void delete A(c).views[c.params.id]],
  [
    'GET',
    '/api/admin/status',
    (c) => ({
      version: 'fixture',
      startedAt: now(c),
      uptimeSeconds: 0,
      database: 'sqlite',
      spaces: spacesOf(c).length,
      users: c.data.auth.users.length,
      openSpaces: spacesOf(c).length,
      diskFreeBytes: 50 * 1024 ** 3,
      goVersion: 'go1.27.4',
      build: { commit: '3f9c2ab', time: '2026-11-25T22:48:00Z', timeKind: 'commit', modified: false },
      storage: {
        spaces: cacheCounts(c),
        cloneBytes: 0,
        indexBytes: 0,
        assetCacheBytes: 0,
        siteBudget: null,
        assetsBudget: 5 * 1024 ** 3,
        restoresWaiting: 0,
        remotes: { inGrace: 0, overdue: 0 },
      },
      legal: legalOf(c),
    }),
  ],
  ['GET', '/api/admin/status/work', (c) => ({ ...quietWork(c), ...A(c).work })],
  ['GET', '/api/admin/permissions', () => ({ permissions: [] })],
  // Where the signed-in person may act: the site and the default organization for a site administrator, else their own
  // tenant, and every tenant they hold a role in besides (scopeTenants), the default organization first, then by name.
  [
    'GET',
    '/api/admin/scopes',
    (c) => {
      const me = signedIn(c.data)
      const mine = me.permissions ?? []
      const site = mine.includes('site.tenants.manage')
      const own = mine.includes('tenant.settings.read')
      // The keys a tenant's own role gives: every tenant key (the fixture has no narrower role).
      const tenantKeys = registries.permissions.filter((p) => p.scope === 'tenant').map((p) => p.name as PermissionKey)
      const ids = new Set([
        ...(site ? [DEFAULT_TENANT] : []),
        ...(!site && own ? [me.tenant?.id ?? DEFAULT_TENANT] : []),
        ...A(c).scopeTenants,
      ])
      const tenants = A(c)
        .tenants.filter((t) => ids.has(t.id))
        .sort(
          (a, b) =>
            Number(b.id === DEFAULT_TENANT) - Number(a.id === DEFAULT_TENANT) ||
            a.name.toLowerCase().localeCompare(b.name.toLowerCase()) ||
            a.id.localeCompare(b.id),
        )
        .map((t) => ({
          kind: 'tenant' as const,
          id: t.id,
          name: t.name,
          // A site administrator holds the default organization by the site's keys (no role of its own there).
          capacity:
            A(c).scopeSiteHeld.includes(t.id) || (site && t.id === DEFAULT_TENANT && !A(c).scopeTenants.includes(t.id))
              ? ('site_admin' as const)
              : ('tenant_admin' as const),
          permissions: A(c).scopeKeys[t.id] ?? tenantKeys,
        }))
      const scopes = [
        ...(site ? [{ kind: 'site' as const, capacity: 'site_admin' as const, permissions: mine }] : []),
        ...tenants,
      ]
      if (scopes.length === 0) throw new Refusal(403, 'forbidden', 'Only an administrator may do that.')
      return { scopes }
    },
  ],

  // --- storage and usage ---
  ['PUT', '/api/admin/storage/rules', putStorageRules],
  [
    'GET',
    '/api/admin/storage',
    (c): AdminStorageBody | { preview: StoragePreview } => {
      // With a level: what a change would do.
      if (c.query.has('level')) return { preview: previewOf(c) }
      return storageBody(c)
    },
  ],
  [
    'GET',
    '/api/admin/storage/pressure',
    (c) => {
      if (!signedIn(c.data).siteAdmin) throw new Refusal(403, 'forbidden', 'site administrators only')
      const budget = A(c).settings.find((s) => s.key === 'storage.siteBudget')?.site.value
      const p = pressureOf(A(c).pressureBand, typeof budget === 'number' ? budget : null, c.now())
      const waits = A(c).pressureWaits
      const slowed = A(c).pressureSlowed
      return { ...p, ...(waits ? { waits } : {}), ...(slowed === undefined ? {} : { slowed }) }
    },
  ],
  // A tenant's own usage and waits: no band, nothing of the site. A tenant's administrator reads their own tenant only
  // (another's is 404, as on the server).
  [
    'GET',
    '/api/admin/tenants/:tenant/storage/usage',
    (c) => {
      const me = signedIn(c.data)
      const own = me.tenant?.id ?? DEFAULT_TENANT
      const t = A(c).tenants.find((x) => x.id === c.params.tenant)
      if (!t || (!me.siteAdmin && own !== t.id)) throw new Refusal(404, 'not_found', 'no such tenant')
      const set = A(c).tenantUsage?.[t.id]
      const usedBytes = set?.usedBytes ?? 3 * 1024 ** 3
      const allocatedBytes = set ? set.allocatedBytes : null
      const p = pressureOf(A(c).pressureBand, null, c.now())
      return {
        usedBytes,
        allocatedBytes,
        overAllocation: allocatedBytes !== null && usedBytes > allocatedBytes,
        waits: set?.waits ?? A(c).pressureWaits ?? p.waits,
        next: p.next.map((n) => ({ ...n, space: n.space!, score: n.score ?? 0 })),
      }
    },
  ],
  // The spaces of a tenant that are not where its new spaces go (docs/api.md, "When the mode changes").
  [
    'GET',
    '/api/admin/tenants/:tenant/storage/moves',
    (c) => {
      const me = signedIn(c.data)
      const own = me.tenant?.id ?? DEFAULT_TENANT
      const t = A(c).tenants.find((x) => x.id === c.params.tenant)
      if (!t || (!me.siteAdmin && own !== t.id)) throw new Refusal(404, 'not_found', 'no such tenant')
      const eff = effectiveStorage(c.data)
      const from = c.query.get('mode')
      const rows = !eff.usable
        ? []
        : spacesOf(c)
            .filter((s) => !s.info.personal && (s.tenant ?? DEFAULT_TENANT) === t.id)
            .map((s) => ({ s, at: modeOfSpace(c.data, s.info.id) }))
            .filter(({ at }) => at.mode !== eff.mode || (eff.mode === 'tenant' && at.target !== eff.target))
            .filter(({ at }) => !from || at.mode === from)
            .map(({ s, at }) => ({
              space: { id: s.info.id, name: s.info.name },
              mode: at.mode,
              target: at.target,
              to: eff.mode,
              disabled: !!s.info.disabled,
            }))
      return { effective: eff, ...page(c, rows) }
    },
  ],
  // A move of a space: a job for `tenant` and `server`, a pointer to the connect flow for `own`.
  [
    'POST',
    '/api/spaces/:id/storage/move',
    (c) => {
      const s = find(spacesOf(c), (x) => x.info.id === c.params.id, 'the space')
      const to = (c.body as { mode?: StorageMode }).mode
      const why = moveRefusal(c, s.info.id, to)
      if (why) throw new Refusal(why.code === 'invalid' ? 400 : 409, why.code as never, why.message)
      if (to === 'own')
        return {
          space: s.info.id,
          mode: 'own',
          moved: false,
          by: 'owner',
          connect: `/api/spaces/${s.info.id}/remote`,
        }
      const staying = to === 'server' ? null : stayRefusal(s, c.body)
      if (staying) throw staying
      const cooling = cooldownRefusal(c, s.info.id)
      if (cooling) throw new Refusal(409, 'move_cooldown', cooling.message, { retryAt: cooling.retryAt })
      return reply(202, { job: startMove(c, s.info.id, to!) })
    },
  ],
  [
    'GET',
    '/api/spaces/:id/storage/move',
    (c) => {
      // The latest move of the space (a finished one leaves storageMoves, its job stays).
      const job = A(c)
        .jobs.filter((j) => j.kind === 'storage.move' && j.subject === c.params.id)
        .at(-1)
      if (!job) throw new Refusal(404, 'no_move', 'The space has not been moved.')
      const retryAt = retryAtOf(c.data, c.params.id, c.now())
      return { job, ...(retryAt ? { retryAt } : {}) }
    },
  ],
  // A space to another organization, or to the personal homes (docs/api.md, "Moving spaces and organizations"): the dry
  // run says what would happen, a real request is a job that does it when it ends.
  [
    'POST',
    '/api/admin/spaces/:id/move-tenant',
    (c) => {
      const me = signedIn(c.data)
      const s = find(spacesOf(c), (x) => x.info.id === c.params.id, 'the space')
      const body = c.body as { tenant?: string; owner?: string; dryRun?: boolean }
      if (!body.tenant) throw new Refusal(400, 'invalid', 'tenant is required')
      const target = tenantNamed(c.data, body.tenant)
      if (!target) throw new Refusal(404, 'not_found', 'no such organization')
      if (target.id === tenantOf(s)) throw new Refusal(400, 'invalid', 'the space is in that organization already')
      if (!me.siteAdmin) {
        const admins = (id: string) => me.tenants?.some((t) => t.id === id && t.role === 'admin') ?? false
        if (!admins(target.id) || !admins(tenantOf(s))) throw new Refusal(403, 'forbidden', 'not allowed')
      }
      if (body.owner && !peopleOf(c.data, target.id).has(body.owner))
        throw new Refusal(400, 'invalid', 'the owner is not a person of the target')
      const plan = spaceMovePlan(c.data, s, body.tenant, body.owner ?? '')
      if (body.dryRun) return plan
      if (plan.ownerRequired) throw new Refusal(400, 'invalid', 'an owner is required')
      if (!plan.quota.ok) throw new Refusal(507, 'quota_exceeded', 'over the quota of the target', { ...plan.quota })
      const job = jobOf(c, {
        kind: 'tenant.move',
        subject: s.info.id,
        state: 'queued',
        total: TENANT_JOB_STEPS,
        done: 0,
      })
      A(c).tenantRuns.push({
        job: job.id,
        kind: 'move',
        subject: s.info.id,
        target: body.tenant,
        owner: body.owner ?? '',
        since: c.now(),
      })
      return reply(202, { job })
    },
  ],
  // An organization into another (a merger), site administrators only.
  [
    'POST',
    '/api/admin/tenants/:id/merge-into',
    (c) => {
      const me = signedIn(c.data)
      if (!me.siteAdmin) throw new Refusal(403, 'forbidden', 'only a site administrator can merge organizations')
      const source = find(A(c).tenants, (t) => t.id === c.params.id, 'the tenant')
      const body = c.body as { target?: string; dryRun?: boolean }
      const target = body.target ? tenantNamed(c.data, body.target) : undefined
      if (!target) throw new Refusal(404, 'not_found', 'no such organization')
      if (source.default || target.default || source.id === target.id)
        throw new Refusal(400, 'invalid', 'an organization cannot be merged into itself or from the personal home')
      const plan = mergePlan(c.data, source, target)
      if (body.dryRun) return plan
      if (!plan.quota.ok) throw new Refusal(507, 'quota_exceeded', 'over the quota of the target', { ...plan.quota })
      const job = jobOf(c, {
        kind: 'tenant.merge',
        subject: source.id,
        state: 'queued',
        total: TENANT_JOB_STEPS,
        done: 0,
      })
      A(c).tenantRuns.push({
        job: job.id,
        kind: 'merge',
        subject: source.id,
        target: target.id,
        owner: '',
        since: c.now(),
      })
      return reply(202, { job })
    },
  ],
  // The mock's own: which band the pressure is in (MOCK_PRESSURE does the same at the start).
  [
    'PUT',
    '/api/_mock/pressure',
    (c) => {
      if (!isBand(c.body.band)) throw new Refusal(400, 'invalid', 'band must be normal, elevated, high or critical')
      A(c).pressureBand = c.body.band
      if (typeof c.body.slowed === 'boolean') A(c).pressureSlowed = c.body.slowed
      return { band: A(c).pressureBand }
    },
  ],
  [
    'GET',
    '/api/admin/storage/people',
    (c) => {
      if (!signedIn(c.data).siteAdmin && (c.query.get('sort') === 'lastActive' || c.query.get('inactiveDays')))
        throw new Refusal(403, 'forbidden', 'site administrators only')
      const missing = c.query.get('missing')
      // Who is not done is the site's to know.
      if (missing !== null) siteAdministrator(c)
      const rows = c.data.auth.users
        .filter((u) => has(`${u.username} ${u.name}`, c.query.get('q')))
        // With `missing`, those who are not done, each with what is left.
        .map((u): StoragePerson => ({ ...storagePerson(c, u), ...(missing ? dueOfPerson(c.data, u.id, c.now()) : {}) }))
        .filter((p) => missingFits(missing, p.missing))
      // Largest held first, as the server's default; only a measured person differs from the rest.
      if (c.query.get('sort') === 'held') rows.sort((a, b) => b.heldBytes - a.heldBytes)
      // The nearest last day first; those without one go last.
      const day = (p: StoragePerson) => [p.deadline, p.assetsDeadline].filter(Boolean).sort()[0] ?? '9'
      if (c.query.get('sort') === 'deadline') rows.sort((a, b) => day(a).localeCompare(day(b)))
      return page(c, rows)
    },
  ],
  [
    'GET',
    '/api/admin/storage/people/:id',
    (c) => {
      const u = userOf(c, c.params.id)
      return {
        ...storagePerson(c, u),
        items: spacesOf(c)
          .map((s) => adminSpace(c, s.info.id))
          .filter((s) => s.owner?.id === u.id),
      }
    },
  ],
  [
    'GET',
    '/api/admin/usage',
    (c) => {
      const num = (key: string) => (siteOf(c, key).site.value as number | null) ?? null
      const rows = c.data.auth.users
        .map((u): PersonUsage => {
          const rec = person(c, u.id)
          const own = rec.quota ?? { spaces: null, bytes: null, pages: null, fileBytes: null }
          return {
            user: who(u),
            tenant: u.tenant?.id ?? DEFAULT_TENANT,
            spaces: spacesOf(c).length,
            bytes: 0,
            pages: 0,
            limits: {
              spaces: own.spaces ?? num('quota.spacesPerPerson'),
              bytes: own.bytes ?? num('quota.bytesPerPerson'),
              pages: own.pages ?? num('quota.pagesPerPerson'),
              fileBytes: own.fileBytes ?? num('files.maxBytes'),
            },
            own,
            ownInEffect: { spaces: true, bytes: true, pages: true, fileBytes: true },
            over: [],
            near: [],
            ...rec.usage,
            measuredAt: signedIn(c.data).siteAdmin ? (rec.usage?.measuredAt ?? null) : undefined,
          }
        })
        .filter((r) => !c.query.get('over') || r.over.length > 0)
        .filter((r) => !c.query.get('near') || r.over.length > 0 || r.near.length > 0)
        .sort((a, b) => b.bytes - a.bytes)
      return page(c, rows)
    },
  ],

  // --- the recycle bin, confirmed actions, jobs, exports ---
  [
    'GET',
    '/api/admin/recycle',
    (c) =>
      page(
        c,
        A(c).recycle.filter((r) => !c.query.get('kind') || r.kind === c.query.get('kind')),
      ),
  ],
  [
    'POST',
    '/api/admin/recycle/:id/restore',
    (c): RestoreResult => {
      const item = find(A(c).recycle, (r) => r.id === c.params.id, 'the item')
      remove(A(c).recycle, item)
      return {
        restored: { item: item.id, ...(item.space ? { space: { id: item.space.id, name: item.space.name } } : {}) },
        skipped: [],
      }
    },
  ],
  [
    'DELETE',
    '/api/admin/recycle/:id',
    (c) => {
      const item = find(A(c).recycle, (r) => r.id === c.params.id, 'the item')
      remove(A(c).recycle, item)
      return reply(202, { ...item, state: 'purging', job: newId(c.data, '01JB') })
    },
  ],
  [
    'POST',
    '/api/admin/confirm',
    (c) => (c.body.action === 'send_announcement' ? confirmAnnouncement(c) : confirmPlan(c)),
  ],
  [
    'POST',
    '/api/admin/bulk',
    (c) => {
      const plan = find(Object.entries(A(c).confirms), ([k]) => k === c.body.confirm, 'the confirmation')[1]
      const total = plan.spaces.length + plan.users.length + plan.items.length
      const failed = applyBulk(c, plan)
      const job = jobOf(c, { kind: 'bulk', action: plan.action as never, total, done: total - failed.length, failed })
      return reply(202, { job })
    },
  ],
  [
    'GET',
    '/api/admin/jobs',
    (c) =>
      page(
        c,
        [...A(c).jobs]
          .map((j) => jobFor(c, j))
          .reverse()
          .filter((j) => !c.query.get('kind') || j.kind === c.query.get('kind'))
          .filter((j) =>
            c.query.get('state') === 'trouble'
              ? j.state === 'failed' || (j.state === 'done' && j.failed.length > 0)
              : !c.query.get('state') || j.state === c.query.get('state'),
          ),
      ),
  ],
  [
    'GET',
    '/api/admin/jobs/:id',
    (c) => ({
      job: jobFor(
        c,
        find(A(c).jobs, (j) => j.id === c.params.id, 'the job'),
      ),
    }),
  ],
  [
    'GET',
    '/api/admin/exports',
    (c) =>
      page(
        c,
        A(c).exports.map((e) => exportFor(c, e)),
      ),
  ],
  [
    'POST',
    '/api/admin/exports',
    (c) => {
      // An export of a person's data may wait for a second administrator (routes/safeguards.ts).
      holdExport(c, (id) => spacesOf(c).find((s) => s.info.id === id)?.info.name ?? id)
      const me = signedIn(c.data)
      const id = newId(c.data, '01EX')
      const ex = add(A(c).exports, {
        id,
        tenant: DEFAULT_TENANT,
        madeBy: { id: me.id, username: me.username },
        spaces: [
          ...((c.body.spaces ?? []) as string[]).map((id) => ({
            space: id,
            name: spacesOf(c).find((s) => s.info.id === id)?.info.name ?? id,
            spaceId: id,
            open: true,
          })),
          ...((c.body.items ?? []) as string[]).map((id) => ({ item: id, name: id, spaceId: id, open: false })),
        ],
        history: !!c.body.history,
        state: 'ready' as const,
        warnings: [],
        missing: 0,
        bytes: 0,
        created: now(c),
        expires: rfc3339(c.now() + 7 * 86_400_000),
        total: 0,
        done: 0,
        bytesDone: 0,
      })
      ex.total = ex.done = ex.spaces.length
      const job = jobOf(c, { id, kind: 'export', total: ex.total, done: ex.done, expires: ex.expires })
      return reply(202, { job })
    },
  ],
  [
    'DELETE',
    '/api/admin/exports/:id',
    (c) => {
      const ex = find(A(c).exports, (e) => e.id === c.params.id, 'the export')
      const job = A(c).jobs.find((j) => j.id === ex.id)
      if (job) remove(A(c).jobs, job)
      return remove(A(c).exports, ex)
    },
  ],

  // --- tenants, plans, settings, secrets ---
  [
    'GET',
    '/api/admin/tenants',
    (c) => {
      const rows = A(c)
        .tenants.filter((t) => has(`${t.name} ${t.slug}`, c.query.get('q')))
        .filter((t) => !c.query.get('origin') || t.origin === c.query.get('origin'))
        // The server's order: the default organization first, then by name.
        .sort(
          (a, b) =>
            Number(b.id === DEFAULT_TENANT) - Number(a.id === DEFAULT_TENANT) ||
            a.name.toLowerCase().localeCompare(b.name.toLowerCase()) ||
            a.id.localeCompare(b.id),
        )
        .map((t) => tenantView(c, t))
      return { ...page(c, rows), count: A(c).tenants.length }
    },
  ],
  [
    'POST',
    '/api/admin/tenants',
    (c) => {
      const at = now(c)
      const { admin, ...rest } = c.body
      const t = add(A(c).tenants, {
        id: newId(c.data, '01TN'),
        slug: rest.slug,
        name: rest.name,
        default: false,
        disabled: false,
        registration: { mode: 'invite' },
        quota: { people: null, spaces: null, bytes: null, pages: null },
        plan: null,
        origin: 'admin' as const,
        createdBy: '',
        usage: { people: 0, spaces: 0, bytes: 0, pages: 0, measuredAt: null, over: [] },
        created: at,
        updated: at,
      })
      settleAvatars(c.data) // no logo yet, in this very answer
      // A first administrator named: the invite they accept (the token is shown once).
      if (admin) {
        const inv = {
          id: newId(c.data, '01IV'),
          token: `invite-${t.id}`,
          role: 'admin' as const,
          created: at,
          expires: rfc3339(c.now() + 7 * 86_400_000),
          name: admin.name ?? '',
          email: admin.email ?? '',
          you: false,
        }
        return reply(201, { ...t, invite: inv })
      }
      return reply(201, t)
    },
  ],
  [
    'GET',
    '/api/admin/tenants/:id',
    (c) => ({
      ...tenantView(
        c,
        find(A(c).tenants, (t) => t.id === c.params.id, 'the tenant'),
      ),
      emergencyWarning: emergencyWarning(c, c.params.id),
    }),
  ],
  [
    'GET',
    '/api/admin/tenants/:id/overview',
    (c) => {
      const t = tenantView(
        c,
        find(A(c).tenants, (x) => x.id === c.params.id, 'the tenant'),
      )
      const admins = c.data.auth.users.filter((u) => u.role === 'admin' && (u.tenant?.id ?? DEFAULT_TENANT) === t.id)
      return {
        tenant: t,
        createdByName: '',
        groups: A(c).groups.length,
        admins: admins.map((u) => ({ ...who(u), siteAdmin: !!u.siteAdmin, disabled: u.disabled })),
        adminCount: admins.length,
        recentAdminActivity: [],
        featuresOff: Object.entries(c.data.features)
          .filter(([, on]) => !on)
          .map(([k]) => k),
      }
    },
  ],
  [
    'PATCH',
    '/api/admin/tenants/:id',
    (c) => {
      const t = find(A(c).tenants, (x) => x.id === c.params.id, 'the tenant')
      // An organization's own administrator is held to the filter; the site's is not.
      if (!actsAsSite(c) && c.body.name !== t.name) refuseName(c.data, HOME_ID, 'organizationName', c.body.name)
      return Object.assign(t, c.body, { updated: now(c) })
    },
  ],
  [
    'DELETE',
    '/api/admin/tenants/:id',
    (c) =>
      remove(
        A(c).tenants,
        find(A(c).tenants, (t) => t.id === c.params.id, 'the tenant'),
      ),
  ],
  [
    'PUT',
    '/api/admin/tenants/:id/plan',
    (c) => {
      const t = find(A(c).tenants, (x) => x.id === c.params.id, 'the tenant')
      followsSite(t.id)
      const plan = c.body.plan ? find(A(c).plans, (p) => p.slug === c.body.plan, 'the plan') : null
      planRefusal(c, plan?.rules as Record<string, unknown> | undefined, [t.id])
      t.plan = plan ? { slug: plan.slug, name: plan.name } : null
      return { plan: t.plan, cleared: [], ssoOnlyUncovered: { tenants: [], count: 0 } }
    },
  ],
  [
    'GET',
    '/api/admin/tenants/:id/settings',
    (c) => ({
      settings: A(c)
        .settings.filter((s) => TENANT_KEYS.includes(s.key))
        .map((s) => tenantSetting(c, c.params.id, s)),
    }),
  ],
  [
    'PUT',
    '/api/admin/tenants/:id/settings/:key',
    (c) => {
      followsSite(c.params.id)
      capabilityRefusal(c, c.params.id)
      const def = siteOf(c, c.params.key)
      noticeRefusal(c)
      if (def.key === WELCOME_KEY) welcomeCheck(c, c.params.id, c.body.value ?? c.body.siteRule?.value)
      const rules = (A(c).tenantRules[c.params.id] ??= {})
      const own = (rules[def.key] ??= { value: null, lower: null, inEffect: true, siteLocked: false })
      const b = c.body
      const before = own.value
      thirdPartyBase(def.key, b, before)
      if ('value' in b) {
        if (!('siteLock' in b) && !('siteRule' in b)) {
          checkTenantValue(def, aboveOf(def, own), b.value)
          checkAllowedApps(c, c.params.id, def.key, b.value, before)
        }
        own.value = b.value
      }
      // An organization's begins with `all` when its notes have that of its own, else with nothing.
      if (def.key === 'storage.assets.separate' && own.value === true && before !== true) {
        if (rules['storage.remotes.scope']?.value === 'all')
          rules['storage.assets.scope'] = { value: 'all', lower: null, inEffect: true, siteLocked: false }
        else delete rules['storage.assets.scope']
      }
      if ('lower' in b) own.lower = b.lower ? ruleWritten(b.lower, own.lower) : null
      if ('siteLock' in b) {
        own.siteLocked = !!b.siteLock
        // The site's lock is a manual rule that forces the value.
        if (own.siteLocked)
          own.rules = [
            {
              source: 'manual',
              value: own.value,
              lower: { mode: 'lock' },
              inEffect: true,
              setBy: signedIn(c.data).username,
            },
          ]
        else delete own.rules
      }
      if ('siteRule' in b) {
        if (b.siteRule === null) {
          own.value = null
          delete own.rules
        } else {
          own.value = b.siteRule.value ?? null
          own.rules = [
            {
              source: 'manual',
              value: b.siteRule.value,
              inEffect: true,
              setBy: signedIn(c.data).username,
              ...b.siteRule,
              lower: b.siteRule.lower
                ? ruleWritten(
                    b.siteRule.lower,
                    own.rules?.find((r: { source: string }) => r.source === 'manual')?.lower,
                  )
                : null,
            },
          ]
        }
      }
      termsNotice(c, c.params.id, before, own.value)
      return tenantSetting(c, c.params.id, def)
    },
  ],
  // --- a tenant's email domains: a claim shows its records once; "Check now" finds the record when the test or the
  // demo marked the domain published (`published`), and waits a minute after each check ---
  [
    'GET',
    '/api/admin/tenants/:id/domains',
    (c) => ({ domains: domainsOf(c, c.params.id).map(listed), siteHost: A(c).siteHost }),
  ],
  [
    'POST',
    '/api/admin/tenants/:id/domains',
    (c) => {
      const b = c.body as { domain?: string }
      const key = (b.domain ?? '').trim().toLowerCase().replace(/\.$/, '')
      if (!/^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(key)) throw new Refusal(400, 'invalid', 'Not a domain')
      const list = domainsOf(c, c.params.id)
      if (list.some((d) => d.domain === key)) throw new Refusal(409, 'domain_exists', 'Claimed already')
      const at = c.now()
      const d = newDomain(key, rfc3339(at), rfc3339(at + 7 * 86_400_000))
      list.push(d)
      list.sort((a, b) => (a.domain < b.domain ? -1 : 1))
      return reply(201, withCode(c, d, codeFor(key)))
    },
  ],
  [
    'POST',
    '/api/admin/tenants/:id/domains/:domain/verify',
    (c) => {
      const d = domainOf(c)
      const at = rfc3339(c.now())
      if (d.nextCheckAllowedAt && d.nextCheckAllowedAt > at)
        throw new Refusal(429, 'rate_limited', 'Checked a moment ago')
      if (d.state !== 'verified' && d.state !== 'missing' && d.codeExpired)
        throw new Refusal(409, 'domain_code_expired', 'The code expired')
      const found = A(c).publishedDomains.includes(d.domain)
      d.lastCheck = {
        at,
        by: 'manual',
        result: found ? 'found' : 'missing',
        via: found ? 'txt' : '',
        seen: [],
        error: '',
      }
      d.checkedAt = at
      d.nextCheckAllowedAt = rfc3339(c.now() + 60_000)
      if (found) {
        d.missingSince = null
        if (d.state !== 'verified') {
          d.state = 'verified'
          d.verifiedAt = at
          d.lapsedAt = null
          d.nextCheckAt = rfc3339(c.now() + 86_400_000)
        }
      }
      return listed(d)
    },
  ],
  [
    'POST',
    '/api/admin/tenants/:id/domains/:domain/code',
    (c) => {
      const d = domainOf(c)
      if (d.state === 'verified' || d.state === 'missing') throw new Refusal(409, 'domain_verified', 'Verified')
      d.codeExpires = rfc3339(c.now() + 7 * 86_400_000)
      d.codeExpired = false
      return withCode(c, d, codeFor(d.domain + d.codeExpires))
    },
  ],
  [
    'PATCH',
    '/api/admin/tenants/:id/domains/:domain',
    (c) => {
      const d = domainOf(c)
      const b = c.body as { restrictOrgs?: boolean; provider?: string | null; join?: DomainJoinMode; confirm?: string }
      if (b.join !== undefined) {
        if (!['off', 'auto', 'request'].includes(b.join))
          throw new Refusal(400, 'invalid', 'Join is off, auto or request.')
        if (b.join !== 'off' && !d.verifiedAt)
          throw new Refusal(409, 'domain_required', 'Verify the domain first: people join by a verified domain only.')
        if (b.join === 'off') joinOff(c, d.domain, b.confirm)
        d.join = b.join
      }
      if (b.restrictOrgs !== undefined) d.restrictOrgs = b.restrictOrgs === true
      if (b.provider !== undefined) {
        if (b.provider !== null) find(tenantProvidersOf(c), (p) => p.id === b.provider, 'the provider')
        if (b.provider !== null && !d.verifiedAt)
          throw new Refusal(409, 'domain_required', 'Verify the domain first: only a verified domain is routed.')
        d.provider = b.provider
      }
      return listed(d)
    },
  ],
  [
    'DELETE',
    '/api/admin/tenants/:id/domains/:domain',
    (c) => {
      const d = domainOf(c)
      joinOff(c, d.domain, c.query.get('confirm') ?? undefined)
      remove(domainsOf(c, c.params.id), d)
      return reply(204)
    },
  ],
  // --- a tenant's requests to join by domain (3.6 d5) ---
  [
    'GET',
    '/api/admin/tenants/:id/join-requests',
    (c) => {
      const all = c.query.get('state') === 'all'
      const items = (A(c).joinRequests[c.params.id] ?? []).filter((j) => all || j.state === 'pending')
      return { items: items.map((j) => ({ ...j })), next: null } satisfies JoinRequestList
    },
  ],
  ['POST', '/api/admin/tenants/:id/join-requests/:req/approve', (c) => decideJoin(c, true)],
  ['POST', '/api/admin/tenants/:id/join-requests/:req/deny', (c) => decideJoin(c, false)],
  [
    'GET',
    '/api/admin/domains',
    (c) => {
      const rows = Object.entries(A(c).domains).flatMap(([id, list]) => {
        const t = A(c).tenants.find((x) => x.id === id)
        return list.map((d) => ({ ...listed(d), tenant: { id, slug: t?.slug ?? '', name: t?.name ?? '' } }))
      })
      const shown = c.query.get('verified') === 'true' ? rows.filter((d) => d.verifiedAt) : rows
      const out = paged(
        shown.sort((a, b) => (a.domain < b.domain ? -1 : 1)),
        c.query,
        100,
      )
      return { domains: out.items, next: out.next || null }
    },
  ],
  [
    'POST',
    '/api/admin/domains/:domain/assign',
    (c) => {
      const to = (c.body as { tenant?: string }).tenant ?? ''
      const from = Object.keys(A(c).domains).find((id) =>
        A(c).domains[id].some((d) => d.domain === c.params.domain && d.verifiedAt),
      )
      if (!from) throw new Refusal(404, 'not_found', 'No organization has verified that domain')
      const d = find(A(c).domains[from], (x) => x.domain === c.params.domain, 'the domain')
      remove(A(c).domains[from], d)
      const list = domainsOf(c, to)
      const had = list.find((x) => x.domain === d.domain)
      if (had) remove(list, had)
      list.push(d)
      const t = A(c).tenants.find((x) => x.id === to)
      return { ...listed(d), tenant: { id: to, slug: t?.slug ?? '', name: t?.name ?? '' } }
    },
  ],
  ['GET', '/api/admin/tenants/:id/secrets', (c) => ({ secrets: Object.values(secretsOf(c, c.params.id)) })],
  [
    'PUT',
    '/api/admin/tenants/:id/secrets/:name',
    (c) => {
      secretsOf(c, c.params.id)[c.params.name] = { name: c.params.name, set: true, updatedAt: now(c) }
      return { secrets: Object.values(secretsOf(c, c.params.id)) }
    },
  ],
  [
    'DELETE',
    '/api/admin/tenants/:id/secrets/:name',
    (c) => {
      secretsOf(c, c.params.id)[c.params.name] = { name: c.params.name, set: false }
      return { secrets: Object.values(secretsOf(c, c.params.id)) }
    },
  ],
  ['GET', '/api/admin/secrets', (c) => ({ secrets: Object.values(secretsOf(c)) })],
  [
    'PUT',
    '/api/admin/secrets/:name',
    (c) => {
      secretsOf(c)[c.params.name] = { name: c.params.name, set: true, updatedAt: now(c) }
      return { secrets: Object.values(secretsOf(c)) }
    },
  ],
  [
    'DELETE',
    '/api/admin/secrets/:name',
    (c) => {
      secretsOf(c)[c.params.name] = { name: c.params.name, set: false }
      return { secrets: Object.values(secretsOf(c)) }
    },
  ],
  ['GET', '/api/admin/settings', (c) => ({ settings: A(c).settings })],
  [
    'PUT',
    '/api/admin/settings/:key',
    (c) => {
      capabilityRefusal(c)
      const s = siteOf(c, c.params.key)
      noticeRefusal(c)
      if (s.key === WELCOME_KEY && 'value' in c.body) welcomeCheck(c, '', c.body.value)
      const before = s.site.value
      thirdPartyBase(s.key, c.body, before)
      // A level of their own begins as the notes': the switch alone changes nothing.
      if (s.key === 'storage.assets.separate' && c.body.value === true && before !== true)
        for (const name of ['scope', 'graceDays'])
          siteOf(c, `storage.assets.${name}`).site.value = siteOf(c, `storage.remotes.${name}`).site.value
      if ('value' in c.body)
        s.site.value = s.key === 'storage.advanced' ? mergedAdvanced(s.site.value, c.body.value) : c.body.value
      if ('lower' in c.body) {
        if (s.ownPeopleOnly && c.body.lower && c.body.lower.mode !== 'allow')
          throw new Refusal(400, 'invalid', `${s.key} governs the site's own people only: set a rule for the tenant`)
        if (c.body.lower?.mode === 'tighten' && !s.strictness)
          throw new Refusal(400, 'invalid', `${s.key} has no order of strictness, so it cannot be tightened`)
        s.site.lower = ruleWritten(c.body.lower, s.site.lower)
      }
      // A feature's switch is what GET /api/settings tells the pages.
      if (typeof s.site.value === 'boolean' && s.key in c.data.features) c.data.features[s.key] = s.site.value
      if (s.key === 'thirdParty.access' || s.key === 'tokens.access') c.data.features[s.key] = s.site.value !== 'off'
      termsNotice(c, 'site', before, s.site.value)
      return s
    },
  ],
  [
    'GET',
    '/api/admin/plans',
    (c) => ({
      plans: A(c).plans.map((p) => ({ ...p, tenants: A(c).tenants.filter((t) => t.plan?.slug === p.slug).length })),
    }),
  ],
  [
    'POST',
    '/api/admin/plans',
    (c) => {
      const { slug, name, description = '', rules = {} } = c.body
      return reply(201, add(A(c).plans, { slug, name, description, rules, tenants: 0 }))
    },
  ],
  [
    'PATCH',
    '/api/admin/plans/:slug',
    (c) => {
      const p = find(A(c).plans, (x) => x.slug === c.params.slug, 'the plan')
      const { rules, ...rest } = c.body
      delete rest.confirm
      planRefusal(
        c,
        rules,
        A(c)
          .tenants.filter((t) => t.plan?.slug === p.slug)
          .map((t) => t.id),
      )
      Object.assign(p, rest)
      for (const [k, v] of Object.entries((rules ?? {}) as Record<string, unknown>)) {
        if (v === null) delete p.rules[k]
        else p.rules[k] = v as never
      }
      return {
        ...p,
        affected: A(c)
          .tenants.filter((t) => t.plan?.slug === p.slug)
          .map((t) => t.id),
        ssoOnlyUncovered: { tenants: [], count: 0 },
      }
    },
  ],
  [
    'DELETE',
    '/api/admin/plans/:slug',
    (c) =>
      remove(
        A(c).plans,
        find(A(c).plans, (x) => x.slug === c.params.slug, 'the plan'),
      ),
  ],

  // --- groups ---
  [
    'GET',
    '/api/admin/groups',
    (c) => {
      const rows = A(c)
        .groups.filter((g) => has(g.name, c.query.get('q')))
        .filter((g) => !c.query.get('source') || g.source === c.query.get('source'))
        .filter((g) => !c.query.get('user') || g.members.includes(c.query.get('user')!))
        .map(groupView)
      return page(c, rows)
    },
  ],
  [
    'POST',
    '/api/admin/groups',
    (c) => {
      const at = now(c)
      const g = add(A(c).groups, {
        id: newId(c.data, '01GP'),
        name: c.body.name,
        description: c.body.description ?? '',
        source: c.body.source ?? 'local',
        people: 0,
        admins: 0,
        spaces: 0,
        mappedFrom: [],
        created: at,
        updated: at,
        members: [],
        adminIds: [],
        spaceRefs: [],
      })
      return reply(201, groupView(g))
    },
  ],
  ['GET', '/api/admin/groups/:id', (c) => groupView(find(A(c).groups, (g) => g.id === c.params.id, 'the group'))],
  [
    'PATCH',
    '/api/admin/groups/:id',
    (c) =>
      groupView(
        Object.assign(
          find(A(c).groups, (g) => g.id === c.params.id, 'the group'),
          c.body,
          { updated: now(c) },
        ),
      ),
  ],
  [
    'DELETE',
    '/api/admin/groups/:id',
    (c) =>
      remove(
        A(c).groups,
        find(A(c).groups, (g) => g.id === c.params.id, 'the group'),
      ),
  ],
  [
    'GET',
    '/api/admin/groups/:id/members',
    (c) => {
      const g = find(A(c).groups, (x) => x.id === c.params.id, 'the group')
      const rows = g.members
        .map((id) => c.data.auth.users.find((u) => u.id === id))
        .filter((u): u is UserRec => !!u && has(`${u.username} ${u.name}`, c.query.get('q')))
        .map((u) => groupPerson(g, u))
      return page(c, rows)
    },
  ],
  [
    'POST',
    '/api/admin/groups/:id/members',
    (c) => {
      const g = find(A(c).groups, (x) => x.id === c.params.id, 'the group')
      const ids = c.body.userIds as string[]
      const fresh = ids.filter((id) => !g.members.includes(id))
      g.members.push(...fresh)
      return { added: fresh.length, already: ids.length - fresh.length }
    },
  ],
  [
    'POST',
    '/api/admin/groups/:id/members/batch',
    (c) => {
      const g = find(A(c).groups, (x) => x.id === c.params.id, 'the group')
      const summary: Record<string, number> = {}
      const results = (c.body.rows as { user: string }[]).map((r, i) => {
        const u = c.data.auth.users.find((x) => x.id === r.user || x.username === r.user)
        const status = !u ? 'not_found' : g.members.includes(u.id) ? 'already_member' : 'ok'
        if (u && status === 'ok' && !c.body.dryRun) g.members.push(u.id)
        summary[status] = (summary[status] ?? 0) + 1
        return { row: i + 1, user: r.user, status, ...(u ? { userId: u.id, username: u.username, name: u.name } : {}) }
      })
      return { dryRun: !!c.body.dryRun, results, summary }
    },
  ],
  [
    'DELETE',
    '/api/admin/groups/:id/members/:user',
    (c) => {
      const g = find(A(c).groups, (x) => x.id === c.params.id, 'the group')
      g.members = g.members.filter((id) => id !== c.params.user)
      g.adminIds = g.adminIds.filter((id) => id !== c.params.user)
    },
  ],
  [
    'PATCH',
    '/api/admin/groups/:id/members/:user',
    (c) => {
      const g = find(A(c).groups, (x) => x.id === c.params.id, 'the group')
      if (!g.members.includes(c.params.user)) throw new Refusal(404, 'not_found', 'That user is not in this group.')
      const u = find(c.data.auth.users, (x) => x.id === c.params.user, 'the user')
      g.adminIds = g.adminIds.filter((id) => id !== u.id)
      if (c.body.admin === true) g.adminIds.push(u.id)
      return groupPerson(g, u)
    },
  ],
  [
    'GET',
    '/api/admin/groups/:id/spaces',
    (c) => page(c, find(A(c).groups, (x) => x.id === c.params.id, 'the group').spaceRefs),
  ],

  // --- mail ---
  ['GET', '/api/admin/mail', (c) => A(c).mail],
  [
    'PUT',
    '/api/admin/mail',
    (c) => {
      const { password, ...rest } = c.body
      Object.assign(A(c).mail, rest)
      if (password !== undefined) A(c).mail.hasPassword = password !== ''
      return A(c).mail
    },
  ],
  [
    'POST',
    '/api/admin/mail/test',
    (c) => {
      c.data.sent.mail.push({ to: c.body.to, kind: 'test' })
      return { ok: true }
    },
  ],

  // --- a tenant's own sender (3.6) ---
  ['GET', '/api/admin/tenants/:id/mail', (c) => tenantMailOf(c)],
  [
    'PUT',
    '/api/admin/tenants/:id/mail',
    (c) => {
      const { password, ...rest } = c.body
      const next = { ...tenantMailOf(c), ...rest }
      if (next.security === 'none')
        throw new Refusal(400, 'mail_insecure', 'Security none is not allowed for an organization.')
      if (/^(localhost|127\.|10\.|192\.168\.|169\.254\.)/.test(next.host))
        throw new Refusal(400, 'mail_host_not_public', 'The mail server must be at a public address.')
      if (next.enabled && !next.from)
        throw new Refusal(400, 'mail_from_required', 'Give the address mail is sent from.')
      A(c).tenantMail[c.params.id] = next
      if (password !== undefined) {
        next.hasPassword = password !== ''
        secretsOf(c, c.params.id)['mail.password'] = { name: 'mail.password', set: password !== '' }
      }
      return tenantMailOf(c)
    },
  ],
  [
    'DELETE',
    '/api/admin/tenants/:id/mail',
    (c) => {
      delete A(c).tenantMail[c.params.id]
      secretsOf(c, c.params.id)['mail.password'] = { name: 'mail.password', set: false }
    },
  ],
  [
    'POST',
    '/api/admin/tenants/:id/mail/test',
    (c) => {
      if (!tenantMailOf(c).host) throw new Refusal(409, 'mail_not_configured', 'Set up the mail server first.')
      c.data.sent.mail.push({ to: c.body.to, kind: 'test' })
      return { ok: true }
    },
  ],

  // --- a tenant's own captcha provider (3.6) ---
  ['GET', '/api/admin/tenants/:id/captcha', (c) => tenantCaptchaOf(c)],
  [
    'PUT',
    '/api/admin/tenants/:id/captcha',
    (c) => {
      const { secret, ...rest } = c.body
      const cur = tenantCaptchaOf(c)
      const next: TenantCaptcha = { ...cur, ...rest }
      let hasSecret = cur.hasSecret
      if (rest.provider !== undefined && rest.provider !== cur.provider) {
        next.siteKey = rest.siteKey ?? ''
        hasSecret = false
      }
      if (secret !== undefined) hasSecret = secret !== ''
      if (next.provider === 'image' && (next.siteKey || secret))
        throw new Refusal(400, 'invalid', 'The built-in image has no keys.')
      if (next.enabled && next.provider !== 'image') {
        if (!next.siteKey) throw new Refusal(400, 'captcha_site_key_required', 'Give the site key.')
        if (!hasSecret) throw new Refusal(400, 'captcha_secret_required', 'Give the secret.')
      }
      A(c).tenantCaptcha[c.params.id] = { ...next, hasSecret }
      secretsOf(c, c.params.id)['captcha.secret'] = { name: 'captcha.secret', set: hasSecret }
      return tenantCaptchaOf(c)
    },
  ],
  [
    'DELETE',
    '/api/admin/tenants/:id/captcha',
    (c) => {
      delete A(c).tenantCaptcha[c.params.id]
      secretsOf(c, c.params.id)['captcha.secret'] = { name: 'captcha.secret', set: false }
    },
  ],
  [
    'POST',
    '/api/admin/tenants/:id/captcha/test',
    (c) => {
      const v = tenantCaptchaOf(c)
      if (v.provider === 'image') throw new Refusal(400, 'invalid', 'The built-in image needs no test.')
      if (!v.siteKey || !v.hasSecret)
        throw new Refusal(409, 'captcha_not_configured', 'Set the site key and the secret first.')
      return c.body.token === 'good'
        ? { ok: true }
        : { ok: false, message: 'the provider did not accept the token or the secret' }
    },
  ],

  // --- a tenant's storage target (3.6): the GitHub organization its spaces' repositories are made in ---
  ['GET', '/api/admin/tenants/:id/storage/target', (c) => storageTargetsOf(c)],
  [
    'PUT',
    '/api/admin/tenants/:id/storage/target',
    (c) => {
      const inst = c.data.area.connections.installations.find(
        (i) => i.id === c.body.installation && i.owner.kind === 'organization' && i.accountType === 'Organization',
      )
      if (!inst)
        throw new Refusal(400, 'invalid', 'That installation is not one of this organization’s.', {
          reason: 'installation_not_yours',
        })
      const cur = storageTargetsOf(c)
      const prefix = String(c.body.prefix ?? '')
      const at = now(c)
      let target: StorageTarget
      if (cur.target && cur.target.installation === inst.id) {
        target = { ...cur.target, prefix, state: 'ok', reason: '', checkedAt: at, updated: at }
      } else {
        if (cur.target && cur.target.spaces > 0) cur.old.unshift({ ...cur.target, inUse: false })
        target = {
          id: newId(c.data),
          kind: 'github',
          app: 'site',
          installation: inst.id,
          owner: inst.account,
          accountId: String(inst.id * 10),
          prefix,
          state: 'ok',
          reason: '',
          checkedAt: at,
          spaces: 0,
          inUse: true,
          updatedBy: c.data.auth.users[0]?.id ?? '',
          updated: at,
          leftovers: [],
        }
      }
      A(c).storageTarget[c.params.id] = { target, old: cur.old }
      return storageTargetsOf(c)
    },
  ],
  [
    'DELETE',
    '/api/admin/tenants/:id/storage/target',
    (c) => {
      const cur = storageTargetsOf(c)
      if (!cur.target) throw new Refusal(404, 'not_found', 'This organization has no storage target.')
      if (cur.target.spaces > 0)
        throw new Refusal(409, 'conflict', 'Spaces are made at this target.', { spaces: cur.target.spaces })
      A(c).storageTarget[c.params.id] = { target: null, old: cur.old }
    },
  ],
  [
    'POST',
    '/api/admin/tenants/:id/storage/target/check',
    (c) => {
      const cur = storageTargetsOf(c)
      if (!cur.target) throw new Refusal(404, 'not_found', 'This organization has no storage target.')
      cur.target = { ...cur.target, checkedAt: now(c) }
      A(c).storageTarget[c.params.id] = cur
      return cur
    },
  ],

  // --- the site's storage organization (3.6): the GitHub organization that is the storage of every tenant ---
  ['GET', '/api/admin/storage/site-target', (c) => siteTargetsOf(c)],
  [
    'PUT',
    '/api/admin/storage/site-target',
    (c) => {
      siteOnly(c)
      const id = Number(c.body.installation)
      if (c.body.kind !== 'github' || !Number.isInteger(id) || id <= 0)
        throw new Refusal(400, 'invalid', 'Installation is the id of the site’s GitHub installation.')
      if (id === HELD_INSTALLATION)
        throw new Refusal(400, 'invalid', 'That installation is held by another owner.', { reason: 'not_site' })
      if (id === PERSONAL_INSTALLATION)
        throw new Refusal(400, 'invalid', 'That installation is on a user account.', { reason: 'not_organization' })
      const s = A(c).siteStorage
      const at = now(c)
      if (s.target && s.target.installation === id) s.target = { ...s.target, state: 'ok', reason: '', checkedAt: at }
      else {
        if (s.target && s.target.spaces > 0) s.old.unshift({ ...s.target, inUse: false })
        s.target = siteTarget(`org-${id}`, id, {
          checkedAt: at,
          updated: at,
          updatedBy: c.data.auth.users[0]?.id ?? '',
        })
      }
      return siteTargetsOf(c)
    },
  ],
  [
    'DELETE',
    '/api/admin/storage/site-target',
    (c) => {
      siteOnly(c)
      const s = A(c).siteStorage
      if (!s.target) throw new Refusal(404, 'not_found', 'The site has no storage organization.')
      if (s.target.spaces > 0)
        throw new Refusal(409, 'conflict', 'Spaces are stored in this organization.', { spaces: s.target.spaces })
      s.target = null
    },
  ],
  [
    'POST',
    '/api/admin/storage/site-target/check',
    (c) => {
      siteOnly(c)
      const s = A(c).siteStorage
      if (!s.target) throw new Refusal(404, 'not_found', 'The site has no storage organization.')
      s.target = { ...s.target, checkedAt: now(c) }
      return siteTargetsOf(c)
    },
  ],
  [
    'POST',
    '/api/admin/storage/site-target/rebuild',
    (c) => {
      siteOnly(c)
      const s = A(c).siteStorage
      if (!s.target || s.target.state === 'broken')
        throw new Refusal(409, 'no_site_storage' as never, 'The site has no usable storage organization.')
      const token = String(c.body.confirm ?? c.query.get('confirm') ?? '')
      if (!token) throw new Refusal(400, 'invalid', 'The rebuild needs the confirmation of POST /api/admin/confirm.')
      const plan = A(c).confirms[token]
      if (!plan || plan.action !== 'rebuild_site')
        throw new Refusal(404, 'not_found', 'No such confirmation, or it was used or expired.')
      if (Object.keys(s.rebuilds).length > 0)
        throw new Refusal(409, 'busy', 'A rebuild of the site’s storage organization is running.')
      delete A(c).confirms[token]
      const job = jobOf(c, { kind: 'storage.rebuild', state: 'queued', total: REBUILD_STEPS, done: 0 })
      s.rebuilds[job.id] = { since: c.now() }
      return reply(202, { job })
    },
  ],

  // --- the site's bucket for attachments (5.5): an S3-compatible bucket where spaces may keep them ---
  [
    'GET',
    '/api/admin/storage/bucket',
    (c) => {
      siteOnly(c)
      return { bucket: A(c).siteBucket.bucket }
    },
  ],
  [
    'PUT',
    '/api/admin/storage/bucket',
    (c) => {
      siteOnly(c)
      const s = A(c).siteBucket
      const b = c.body as Record<string, unknown>
      const text = (k: string) => (typeof b[k] === 'string' ? (b[k] as string).trim() : '')
      const endpoint = text('endpoint')
      if (!/^https:\/\//.test(endpoint)) throw new Refusal(400, 'invalid', 'endpoint is an https address.')
      if (!/^[a-z0-9][a-z0-9.-]{2,62}$/.test(text('bucket')))
        throw new Refusal(400, 'invalid', 'bucket is the bucket’s name.')
      if (text('region') === '') throw new Refusal(400, 'invalid', 'region is not usable.')
      const accessKey = text('accessKey')
      const secretKey = typeof b.secretKey === 'string' ? b.secretKey : ''
      if ((accessKey === '') !== (secretKey === ''))
        throw new Refusal(400, 'invalid', 'accessKey and secretKey are given together.')
      if (!s.bucket && accessKey === '') throw new Refusal(400, 'invalid', 'accessKey and secretKey are required.')
      const prefix = text('prefix')
      if (prefix !== '' && !prefix.endsWith('/')) throw new Refusal(400, 'invalid', 'prefix ends in /.')
      const old = s.bucket
      if (
        old &&
        old.spaces > 0 &&
        (old.endpoint !== endpoint || old.bucket !== text('bucket') || old.prefix !== prefix)
      )
        throw new Refusal(409, 'in_use', 'Spaces keep attachments in the bucket.')
      if (s.fails)
        throw new Refusal(422, 'bucket_check_failed', 'The bucket did not pass its check.', { reason: s.fails })
      s.bucket = {
        endpoint,
        region: text('region'),
        bucket: text('bucket'),
        prefix,
        pathStyle: b.pathStyle === true,
        keySet: true,
        state: 'ok',
        reason: '',
        checkedAt: now(c),
        spaces: old?.spaces ?? 0,
        bytes: old?.bytes ?? 0,
      }
      return { bucket: s.bucket }
    },
  ],
  [
    'DELETE',
    '/api/admin/storage/bucket',
    (c) => {
      siteOnly(c)
      const s = A(c).siteBucket
      if (!s.bucket) throw new Refusal(404, 'not_found', 'The site has no bucket for attachments.')
      if (s.bucket.spaces > 0) throw new Refusal(409, 'in_use', 'Spaces keep attachments in the bucket.')
      s.bucket = null
    },
  ],
  [
    'POST',
    '/api/admin/storage/bucket/check',
    (c) => {
      siteOnly(c)
      const s = A(c).siteBucket
      if (!s.bucket) throw new Refusal(404, 'not_found', 'The site has no bucket for attachments.')
      s.bucket = { ...s.bucket, state: s.fails ? 'failing' : 'ok', reason: s.fails, checkedAt: now(c) }
      return { bucket: s.bucket }
    },
  ],

  // --- a tenant's own daily text interfaces (3.6) ---
  ['GET', '/api/admin/tenants/:id/daily', (c) => tenantDailyBody(c)],
  [
    'PUT',
    '/api/admin/tenants/:id/daily/apis/:api',
    (c) => {
      const s = tenantDailyState(c)
      const at = s.apis.findIndex((a) => a.id === c.params.api)
      if (at < 0 && s.apis.length >= 20) throw new Refusal(400, 'invalid', 'At most 20 interfaces.')
      const api = {
        langMap: {},
        ...c.body,
        headers: ((c.body.headers ?? []) as { name: string }[]).map((h) => ({ name: h.name, set: true })),
      }
      if (at >= 0) s.apis[at] = api
      else s.apis.push(api)
      return tenantDailyBody(c)
    },
  ],
  [
    'DELETE',
    '/api/admin/tenants/:id/daily/apis/:api',
    (c) => {
      const s = tenantDailyState(c)
      s.apis = s.apis.filter((a) => a.id !== c.params.api)
      return tenantDailyBody(c)
    },
  ],
  [
    'PUT',
    '/api/admin/tenants/:id/daily/providers/:api',
    (c) => {
      const p = find(tenantDailyState(c).providers, (x) => x.id === c.params.api, 'the provider')
      Object.assign(p, c.body)
      return tenantDailyBody(c)
    },
  ],
  ['POST', '/api/admin/tenants/:id/daily/try', (c) => ({ ok: true, message: '', url: c.body.api?.url ?? '' })],

  // --- sign-in security and providers ---
  ['GET', '/api/admin/security', (c) => securityBody(c)],
  [
    'PUT',
    '/api/admin/security',
    (c) => {
      const cap = c.body.captcha ?? {}
      if ('siteKey' in cap) A(c).captcha.siteKey = cap.siteKey
      if ('secret' in cap) A(c).captcha.hasSecret = cap.secret !== ''
      return securityBody(c)
    },
  ],
  // The one list of providers: those people sign in with, and the hosts that only hold repositories.
  [
    'GET',
    '/api/admin/providers',
    (c) => ({
      providers: [...A(c).providers.map((p) => ({ ...p, signin: true, repos: false })), ...repoItems(c)],
      linkCallback: 'https://notes.example.test/api/account/links/{id}/callback',
      addresses: { site: 'https://notes.example.test', host: 'https://notes.example.test' },
    }),
  ],
  ['GET', '/api/admin/provider-templates', () => ({ templates: structuredClone(PROVIDER_TEMPLATES) })],
  [
    'POST',
    '/api/admin/providers',
    (c) => {
      if (c.body.type === 'github' && c.body.kind === undefined) return gitHubMoreCreate(c)
      if (c.body.kind === 'gitlab' || c.body.kind === 'gitea' || c.body.type !== undefined) return forgeCreate(c)
      const p = makeProvider(c.body, now(c), A(c).providers.length + 1)
      // Slugs are the server's, whoever owns the provider.
      if (A(c).providers.some((x) => x.slug === p.slug)) throw new Refusal(409, 'exists', 'That slug is taken.')
      return reply(201, add(A(c).providers, p))
    },
  ],
  [
    'GET',
    '/api/admin/providers/:id',
    (c) =>
      isForge(c, c.params.id)
        ? forgeGet(c)
        : isGitHubMore(c, c.params.id)
          ? gitHubMoreGet(c)
          : find(A(c).providers, (p) => p.id === c.params.id, 'the provider'),
  ],
  [
    'PATCH',
    '/api/admin/providers/:id',
    (c) =>
      isForge(c, c.params.id)
        ? forgePatch(c)
        : changeProvider(
            find(A(c).providers, (p) => p.id === c.params.id, 'the provider'),
            c.body,
            now(c),
          ),
  ],
  [
    'DELETE',
    '/api/admin/providers/:id',
    (c) =>
      isForge(c, c.params.id)
        ? forgeDelete(c)
        : isGitHubMore(c, c.params.id)
          ? gitHubMoreDelete(c)
          : remove(
              A(c).providers,
              find(A(c).providers, (p) => p.id === c.params.id, 'the provider'),
            ),
  ],
  [
    'POST',
    '/api/admin/providers/:id/check',
    (c) => {
      if (isForge(c, c.params.id)) return forgeCheck(c)
      if (isGitHubMore(c, c.params.id)) return gitHubMoreGet(c)
      const p = find(A(c).providers, (x) => x.id === c.params.id, 'the provider')
      p.status = { ok: true, checked: now(c), message: '' }
      return p
    },
  ],
  [
    'POST',
    '/api/admin/providers/:id/saml/rotate',
    (c) =>
      samlRotate(
        c,
        find(A(c).providers, (x) => x.id === c.params.id, 'the provider'),
        'start',
      ),
  ],
  [
    'POST',
    '/api/admin/providers/:id/saml/rotate/finish',
    (c) =>
      samlRotate(
        c,
        find(A(c).providers, (x) => x.id === c.params.id, 'the provider'),
        'finish',
      ),
  ],
  [
    'DELETE',
    '/api/admin/providers/:id/saml/rotate',
    (c) =>
      samlRotate(
        c,
        find(A(c).providers, (x) => x.id === c.params.id, 'the provider'),
        'cancel',
      ),
  ],
  [
    'POST',
    '/api/admin/providers/:id/test',
    (c) => {
      const p = find(A(c).providers, (x) => x.id === c.params.id, 'the provider')
      A(c).providerTests[p.id] = {
        subject: `${p.slug}|subject-1`,
        email: 'tester@example.test',
        emailTrusted: true,
        name: 'Test Person',
        unresolved: p.kind === 'oauth2' ? ['data.user.avatar'] : [],
        // A GitHub provider's test sign-in lists the organizations and teams the person is in, by id.
        ...(p.kind === 'github'
          ? {
              groups: [
                { value: 'org:1000', label: 'kazuhahub' },
                { value: 'team:1000/55', label: 'kazuhahub/eng (Engineering)' },
              ],
            }
          : {}),
        at: now(c),
      }
      return { url: `/admin/security/providers?provider_test=${p.id}` }
    },
  ],
  [
    'GET',
    '/api/admin/providers/:id/test',
    (c) => {
      const result = A(c).providerTests[c.params.id] ?? null
      delete A(c).providerTests[c.params.id]
      return { result }
    },
  ],

  // --- a tenant's own single sign-on ---
  [
    'GET',
    '/api/admin/tenants/:id/providers',
    (c) => ({
      providers: tenantProvidersOf(c).map((p) => withRoutes(c, p)),
      // What a new provider's callbacks are on: the organization's own host (its slug under the base of the hosts).
      addresses: {
        site: 'https://notes.example.test',
        host: `https://${A(c).tenants.find((x) => x.id === c.params.id)?.slug ?? 'org'}.orgs.example.test`,
      },
      // The site's SSO offered to the tenant (to all, or by its list): a domain may be routed to it too (3.6 d4).
      offered: A(c)
        .providers.filter(
          (p) =>
            p.owner === 'site' &&
            p.class === 'sso' &&
            (p.tenants === 'all' || p.tenants === null || p.tenants.includes(c.params.id)),
        )
        .map((p) => ({ id: p.id, slug: p.slug, kind: p.kind, name: p.name, icon: p.icon, enabled: p.enabled })),
    }),
  ],
  [
    'POST',
    '/api/admin/tenants/:id/providers',
    (c) => {
      const b = c.body as ProviderInputLike
      if (b.template !== undefined || (b.kind !== 'oidc' && b.kind !== 'saml'))
        throw new Refusal(400, 'invalid', "An organization's single sign-on is OpenID Connect or SAML.")
      // Its slug starts with its tenant's and a hyphen (acme-okta).
      const t = A(c).tenants.find((x) => x.id === c.params.id)
      if (t && !(b.slug ?? '').startsWith(`${t.slug}-`))
        throw new Refusal(400, 'invalid', "An organization's provider slug starts with its own slug and a hyphen.")
      needDomain(c, b.enabled)
      if (A(c).providers.some((x) => x.slug === b.slug)) throw new Refusal(409, 'exists', 'That slug is taken.')
      const p = makeProvider(
        { ...b, owner: c.params.id, class: 'sso', enabled: b.enabled === true },
        now(c),
        A(c).providers.length + 1,
        newId(c.data, '01SS'),
      )
      return reply(201, withRoutes(c, add(A(c).providers, p)))
    },
  ],
  ['GET', '/api/admin/tenants/:id/providers/:provider', (c) => withRoutes(c, tenantProvider(c))],
  [
    'PATCH',
    '/api/admin/tenants/:id/providers/:provider',
    (c) => {
      const p = tenantProvider(c)
      const b = c.body as ProviderInputLike
      if (b.enabled && !p.enabled) needDomain(c, true)
      return withRoutes(c, changeProvider(p, b, now(c)))
    },
  ],
  [
    'DELETE',
    '/api/admin/tenants/:id/providers/:provider',
    (c) => {
      const p = tenantProvider(c)
      for (const d of A(c).domains[c.params.id] ?? []) if (d.provider === p.id) d.provider = null
      return remove(A(c).providers, p)
    },
  ],
  [
    'POST',
    '/api/admin/tenants/:id/providers/:provider/check',
    (c) => {
      const p = tenantProvider(c)
      p.status = { ok: true, checked: now(c), message: '' }
      return withRoutes(c, p)
    },
  ],
  [
    'POST',
    '/api/admin/tenants/:id/providers/:provider/saml/rotate',
    (c) => withRoutes(c, samlRotate(c, tenantProvider(c), 'start')),
  ],
  [
    'POST',
    '/api/admin/tenants/:id/providers/:provider/saml/rotate/finish',
    (c) => withRoutes(c, samlRotate(c, tenantProvider(c), 'finish')),
  ],
  [
    'DELETE',
    '/api/admin/tenants/:id/providers/:provider/saml/rotate',
    (c) => withRoutes(c, samlRotate(c, tenantProvider(c), 'cancel')),
  ],
  [
    'POST',
    '/api/admin/tenants/:id/providers/:provider/test',
    (c) => {
      const p = tenantProvider(c)
      A(c).providerTests[p.id] = {
        subject: `${p.slug}|subject-1`,
        email: 'tester@example.test',
        emailTrusted: true,
        name: 'Test Person',
        unresolved: p.kind === 'oauth2' ? ['data.user.avatar'] : [],
        at: now(c),
      }
      const back = (c.body as { return?: string } | undefined)?.return ?? '/admin/settings/signin'
      return { url: `${back}?provider_test=${p.id}` }
    },
  ],
  [
    'GET',
    '/api/admin/tenants/:id/providers/:provider/test',
    (c) => {
      tenantProvider(c)
      const result = A(c).providerTests[c.params.provider] ?? null
      delete A(c).providerTests[c.params.provider]
      return { result }
    },
  ],

  // --- the places of addresses ---
  ['GET', '/api/admin/ip-places', (c) => ipPlacesState(c)],
  ['PUT', '/api/admin/ip-places', putIpPlaces],
  [
    'POST',
    '/api/admin/ip-places/test',
    (c) => {
      const s = A(c).ipPlaces
      const input = c.body as IpPlacesInput
      const next = input.settings ?? s.settings
      const secrets = input.secrets ?? {}
      checkPlaces(s.settings, next, secrets, ipStored(c), true)
      return testOf(next, secrets, now(c))
    },
  ],
  [
    'POST',
    '/api/admin/ip-places/update',
    (c) => {
      const s = A(c).ipPlaces
      if (s.running) throw new Refusal(409, 'busy', 'A fetch is going on.')
      if (s.settings.database.source === 'off') throw new Refusal(409, 'ip_places_off', 'The source is off.')
      s.running = true
      return reply(202, { ...ipPlacesState(c, false), running: true })
    },
  ],
  [
    'POST',
    '/api/admin/audit/:id/ip-details',
    (c) => {
      if (!actsAsSite(c)) throw new Refusal(403, 'forbidden', 'Only a site administrator may ask.')
      const row = find(A(c).audit, (a) => a.id === c.params.id, 'the row')
      const { settings } = A(c).ipPlaces
      if (!settings.online.on) throw new Refusal(409, 'ip_details_off', 'Details online are off.')
      if (row.ip === '' || placeOf(row.ip, false, null)?.private)
        throw new Refusal(400, 'ip_not_public', 'The address is not a public one.')
      if (hasSecretFor(settings, ipStored(c))) throw new Refusal(409, 'ip_details_token', 'The source needs a key.')
      if (!A(c).ipAsked.includes(row.ip)) {
        A(c).ipAsked.push(row.ip)
        A(c).audit.unshift({
          id: newId(c.data, '01AU'),
          at: now(c),
          kind: 'ip_details_viewed',
          category: 'security',
          capacity: 'site_admin',
          actor: c.data.auth.users[0].id,
          user: null,
          username: null,
          ip: '203.0.113.7',
          sensitive: false,
          detail: { address: row.ip, entry: row.id, provider: settings.online.provider, ok: true },
        })
      }
      return detailsOf(row.ip, now(c), settings.online)
    },
  ],

  // --- the audit log ---
  [
    'GET',
    '/api/admin/audit',
    (c) => {
      const cats = (c.query.get('category') ?? '').split(',').filter(Boolean)
      const rows = A(c)
        .audit.filter((a: AuditItem) => !cats.length || cats.includes(a.category))
        .filter((a) => !c.query.get('kind') || a.kind === c.query.get('kind'))
        .filter((a) => !c.query.get('user') || a.user === c.query.get('user'))
      const { database, settings } = A(c).ipPlaces
      // The account's language, else the request's; the mock's names are Chinese or English.
      const chinese = !(c.headers?.get('Accept-Language') ?? 'zh').startsWith('en')
      const found = page(c, rows)
      return {
        items: found.items.map((a) => {
          const place = placeOf(a.ip, chinese, database)
          return place ? { ...a, place } : a
        }),
        next: found.next,
        places: {
          source: database?.source ?? null,
          credit: database?.credit ?? '',
          details: settings.online.on && actsAsSite(c),
        },
      }
    },
  ],
  ['GET', '/api/admin/audit/kinds', () => ({ categories: AUDIT_CATEGORIES })],
  // A purge by hand (site administrators): the same rules as the server's, the record of purges never deleted. A real
  // one is a job (202), done at once, with its one `audit_purged` row.
  [
    'POST',
    '/api/admin/audit/purge',
    (c) => {
      const category = typeof c.body.category === 'string' && c.body.category !== '' ? c.body.category : 'all'
      if (category !== 'all' && !AUDIT_CATEGORIES.some((k) => k.id === category))
        throw new Refusal(400, 'invalid', `Unknown category ${category}.`)
      const before = typeof c.body.before === 'string' ? c.body.before : ''
      const cutoff = before === '' ? Infinity : Date.parse(before)
      if (Number.isNaN(cutoff)) throw new Refusal(400, 'invalid', 'Before is a time (RFC 3339) or a day (YYYY-MM-DD).')
      const dry = c.query.get('dry_run') === 'true'
      const covers = (a: AuditItem) =>
        a.kind !== 'audit_purged' && (category === 'all' || a.category === category) && Date.parse(a.at) < cutoff
      const matched = A(c).audit.filter(covers).length
      const count = Math.min(matched, 1_000_000)
      if (dry) return { dryRun: true, count, more: matched > count, category, before: now(c) }
      A(c).audit = A(c).audit.filter((a) => !covers(a))
      A(c).audit.unshift({
        id: newId(c.data, '01AU'),
        at: now(c),
        kind: 'audit_purged',
        category: 'system',
        capacity: 'site_admin',
        actor: c.data.auth.signedIn,
        user: null,
        username: '',
        ip: '',
        sensitive: false,
        detail: { category, before: now(c), deleted: count },
      })
      // The purge is a job, done at once here.
      return reply(202, { job: jobOf(c, { kind: 'audit.purge', done: count }) })
    },
  ],

  // --- the daily text of the server ---
  ['GET', '/api/admin/daily', (c) => dailyBody(c)],
  [
    'PUT',
    '/api/admin/daily/apis/:id',
    (c) => {
      const d = A(c).daily
      const at = d.apis.findIndex((a) => a.id === c.params.id)
      const api = {
        langMap: {},
        ...c.body,
        headers: ((c.body.headers ?? []) as { name: string }[]).map((h) => ({ name: h.name, set: true })),
      }
      if (at >= 0) d.apis[at] = api
      else d.apis.push(api)
      return dailyBody(c)
    },
  ],
  [
    'DELETE',
    '/api/admin/daily/apis/:id',
    (c) => {
      const d = A(c).daily
      d.apis = d.apis.filter((a) => a.id !== c.params.id)
      return dailyBody(c)
    },
  ],
  ['GET', '/api/admin/daily/lines', (c) => ({ lines: A(c).dailyLines[c.query.get('lang') ?? ''] ?? [] })],
  [
    'PUT',
    '/api/admin/daily/lines',
    (c) => {
      const d = A(c).daily
      const given = c.body.lines as { text: string; author?: string; source?: string }[] | undefined
      const lines = given
        ? given.map((l) => ({ text: l.text, author: l.author ?? '', source: l.source ?? '' }))
        : linesOf(c.body.text ?? '')
      // The server writes a language as its full tag (`en` is `en-US`).
      A(c).dailyLines[canonicalTag(c.body.lang) ?? c.body.lang] = lines
      d.lines = countLines(A(c).dailyLines, d.lines.max)
      return dailyBody(c)
    },
  ],
  ['POST', '/api/admin/daily/lines/preview', (c) => ({ lines: linesOf(c.body.text ?? '') })],
  [
    'DELETE',
    '/api/admin/daily/lines',
    (c) => {
      const d = A(c).daily
      const lang = c.query.get('lang') ?? ''
      delete A(c).dailyLines[canonicalTag(lang) ?? lang]
      d.lines = countLines(A(c).dailyLines, d.lines.max)
      return dailyBody(c)
    },
  ],
  ['POST', '/api/admin/daily/try', (c) => ({ ok: true, message: '', url: c.body.api?.url ?? '' })],
  [
    'PUT',
    '/api/admin/daily/providers/:id',
    (c) => {
      const p = find(A(c).daily.providers, (x) => x.id === c.params.id, 'the provider')
      Object.assign(p, c.body)
      return dailyBody(c)
    },
  ],
]

// A line of text, with who said it after a tab; blank lines are not lines.
const linesOf = (text: string): { text: string; author: string; source: string }[] =>
  text
    .split('\n')
    .filter((l) => l.trim() !== '')
    .map((l) => {
      const [t, author] = l.split('\t')
      return { text: t, author: author ?? '', source: '' }
    })
const countLines = (byLang: Record<string, unknown[]>, max: number) => ({
  total: Object.values(byLang).reduce((n, l) => n + l.length, 0),
  byLang: Object.fromEntries(Object.entries(byLang).map(([k, v]) => [k, v.length])),
  max,
})

// What the sign-in page tells the console: the mode that works now (a single-sign-on mode with no provider to sign in
// through falls back to the password), who must have a passkey, and the keys of the captcha.
function securityBody(c: Ctx) {
  const mode = siteOf(c, 'signin.mode').site.value as string
  const providers = A(c).providers.filter((p) => p.enabled).length
  const required = c.data.auth.users.filter((u) => u.passkeyRequired)
  return {
    login: {
      effectiveMode: mode !== 'dual' && providers === 0 ? 'local_only' : mode,
      ssoOnlyInEffect: false,
      ssoAvailable: providers > 0,
    },
    passkeys: {
      available: A(c).security.passkeysAvailable,
      required: required.length,
      requiredWithout: required.filter((u) => !(u.passkeys ?? person(c, u.id).passkeys.length)).length,
    },
    captcha: A(c).captcha,
    passwordAdmins: c.data.auth.users.filter((u) => u.role === 'admin').length,
    notices: A(c).security.notices,
  }
}

// The daily-text page's body: the interfaces people saved, and each built-in provider that is switched on, which the
// page lists among them (and cannot edit).
function dailyBody(c: Ctx) {
  const d = A(c).daily
  return { ...d, apis: [...d.apis, ...builtinApis(d.providers)] }
}

// A tenant's own interfaces: what it keeps, with the built-in ones it switched on, and whose its people get.
function tenantDailyState(c: Ctx) {
  return (A(c).tenantDaily[c.params.id] ??= { apis: [], providers: structuredClone(DAILY_PROVIDERS) })
}
function tenantDailyBody(c: Ctx): TenantDaily {
  const s = tenantDailyState(c)
  const rule = A(c).tenantRules[c.params.id]?.['daily.useSiteApis']
  const useSiteApis = (rule?.rules?.[0]?.value ?? rule?.value) !== false
  const apis = [...s.apis, ...builtinApis(s.providers)]
  const source = apis.some((a) => a.enabled) ? 'own' : useSiteApis ? 'site' : 'none'
  return {
    knownLanguages: A(c).daily.knownLanguages,
    languages: ['zh-CN', 'en-US'],
    apis,
    providers: s.providers,
    source,
    useSiteApis,
    maxApis: 20,
  }
}

// The built-in providers that are switched on, as the page lists them among the interfaces (and cannot edit).
function builtinApis(providers: AdminDailyBody['providers']): DailyApi[] {
  return providers
    .filter((p) => p.enabled)
    .map((p): DailyApi => ({
      id: p.id,
      name: p.name,
      lang: p.languages[0] ?? '',
      url: '',
      headers: [],
      text: '',
      source: '',
      author: '',
      link: '',
      refresh: p.refresh,
      refreshMinutes: p.minutes,
      skipNew: p.skipNew,
      rps: p.rps,
      enabled: true,
      builtin: true,
      languages: p.languages,
      langMap: {},
    }))
}

export function groupView({ members, adminIds, spaceRefs, ...g }: GroupRec): Group {
  return { ...g, people: members.length, admins: adminIds.length, spaces: spaceRefs.length }
}

// One person of a group as the lists show them.
export function groupPerson(g: GroupRec, u: UserRec): GroupPerson {
  return {
    userId: u.id,
    username: u.username,
    name: u.name,
    disabled: u.disabled,
    admin: g.adminIds.includes(u.id),
    from: [],
    added: g.created,
  }
}

function storagePerson(c: Ctx, u: UserRec): StoragePerson {
  return {
    user: { ...who(u), disabled: u.disabled },
    tenant: u.tenant?.id ?? DEFAULT_TENANT,
    created: u.created,
    ...(signedIn(c.data).siteAdmin ? { lastActive: u.created, firstWrite: null, measuredAt: null } : {}),
    dormant: false,
    connected: false,
    spaces: spacesOf(c).length,
    remoteSpaces: 0,
    evictedSpaces: 0,
    pinnedSpaces: 0,
    graceSpaces: 0,
    overdueSpaces: 0,
    usageBytes: 0,
    heldBytes: person(c, u.id).held ?? 0,
  }
}
