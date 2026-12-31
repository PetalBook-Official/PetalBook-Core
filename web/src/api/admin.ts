// What only an administrator's pages use: the calls and the hooks over them. A
// module of its own so the administration, which loads on demand, carries them and
// the main bundle does not. (One space an administrator opens without being a member
// of it is `api.adminSpace`: the space list needs it.)

import { useMemo } from 'react'
import {
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueries,
  keepPreviousData,
  useQueryClient,
  type QueryClient,
  type UseQueryResult,
} from '@tanstack/react-query'
import { API_BASE, ApiError, enc, request } from './client'
import { keys, useSession } from './hooks'
import { appClients, clientOfTenant, mainClientOf } from '@/lib/tenantClient'
import { administers } from '@/lib/access'
import { runInScope, SCOPE_PARAM } from '@/lib/adminScope'
import { HOME_TENANT, keepMadeFor, runInTenant } from '@/lib/currentTenant'
import {
  dailyOf,
  K,
  machineOf,
  securityOf,
  storageOf,
  storageWrites,
  type StorageStep,
  pressureSettingsOf,
  pressureWrites,
} from './settingsFold'
import type {
  ReportChange,
  ReportCloseResult,
  ReportDetail,
  ReportFacts,
  ReportList,
  ReportsClose,
  ReportState,
  SessionInfo,
  SessionUser,
  FeedbackDetail,
  FeedbackList,
  FeedbackState,
  FeedbackTo,
  DomainJoinMode,
  JoinRequest,
  JoinRequestList,
  AdminForge,
  AdminProviderItem,
  AdminProviderRow,
  CreateAdminForgeInput,
  PatchAdminForgeInput,
  AdminStorage,
  AdminStorageBody,
  StorageAdvancedDoc,
  AdminSpace,
  CacheState,
  PutAdminStorage,
  PutStorageRules,
  StoragePreview,
  StoragePreviewParams,
  StoragePressure,
  TenantStorageUsage,
  TermsCounts,
  StorageMoves,
  SpaceMovePlan,
  SpaceMoveRequest,
  TenantMergePlan,
  Job,
  MailPatch,
  MailSettings,
  MailTestResult,
  TenantMail,
  TenantMailPatch,
  TenantCaptcha,
  TenantCaptchaPatch,
  CreatedTenant,
  AdminUsageList,
  OwnQuota,
  PermissionInfo,
  RuleWrite,
  SettingLower,
  SiteSetting,
  SecretMeta,
  TenantDomain,
  TenantDomainList,
  TenantHost,
  TenantHostList,
  ScimState,
  CreatedScimToken,
  Tenancy,
  ConsoleScope,
  Dashboard,
  Tenant,
  TenantList,
  TenantOverview,
  TenantOrigin,
  TenantSetting,
  TenantSettingWritten,
  Group,
  GroupList,
  GroupPerson,
  GroupPersonList,
  GroupSource,
  GroupSpaceList,
  AdminDaily,
  AdminDailyBody,
  TenantDaily,
  AdminSpaceList,
  WelcomeBuiltin,
  WelcomeStatus,
  AuditFilters,
  AuditKinds,
  AuditList,
  IpDetails,
  IpPlacesInput,
  IpPlacesState,
  IpPlacesTest,
  AuditPurgeInput,
  AuditPurgeCount,
  AuditPurgeStarted,
  AuthProvider,
  OfferedSSO,
  ProviderAddresses,
  ProviderTemplate,
  Passkey,
  ProviderInput,
  CaptchaCredentials,
  SecurityBody,
  SecuritySettings,
  AdminSpacesParams,
  CreatedAccount,
  CreatedInvite,
  DailyApi,
  DailyProvider,
  DailyTryResult,
  RecycleItem,
  Invite,
  DailyLine,
  LinesFormat,
  Role,
  ServerStatus,
  ServerWork,
  SpaceSize,
  User,
  UsersPage,
  UsersParams,
  MemberState,
  OrgMember,
  OrgMembersPage,
  OrgMembersParams,
  Link,
  ProviderTestResult,
  PersonMemberships,
  PersonSession,
  AdminGrantList,
  AdminTokenList,
  AdminGitHub,
  ClearedRule,
  Plan,
  PlanRef,
  PlanWrite,
  SSOOnlyUncovered,
  GitHubManifestStart,
  PutAdminGitHubInput,
  CreateGitHubProviderInput,
  OrgGitHubProviders,
  PublishTraffic,
  PublishSiteTraffic,
  TrafficPeriod,
  TrafficSort,
  TrafficState,
  UsageOverview,
  UsageVersions,
  UsagePeriod,
} from './types'

// What the traffic of public sites is asked for; an empty text is left out.
export interface TrafficParams {
  period?: TrafficPeriod
  sort?: TrafficSort
  order?: 'asc' | 'desc'
  q?: string
  state?: TrafficState | ''
  cursor?: string
  limit?: number
}

// A refused trial is a 400 that carries what the trial showed in `result`; it reads as a trial with errors.
async function tryDaily(
  path: string,
  api: Omit<DailyApi, 'note'>,
  lang: string,
  date: string,
): Promise<DailyTryResult> {
  try {
    return await request<DailyTryResult>(path, { method: 'POST', body: { api, lang, date } })
  } catch (e) {
    const b =
      e instanceof ApiError && e.status === 400
        ? (e.body as { result?: unknown; error?: string; field?: string; header?: string } | undefined)
        : undefined
    if (b && typeof b.result === 'object' && b.result !== null)
      return { ...(b.result as DailyTryResult), error: b.error, field: b.field, header: b.header }
    throw e
  }
}

// A GitHub provider's address: the site's under /admin/providers, an organization's own under /admin/github/providers.
const ghPath = (id: string, org: boolean) => `${org ? '/admin/github/providers' : '/admin/providers'}/${enc(id)}`

export const adminApi = {
  // --- users and invites ---
  // `q` keeps the users whose username or name contains it; `limit` caps the count (1 to 200);
  // `enabled` leaves out the disabled accounts before the limit counts.
  users: (params: UsersParams & { enabled?: boolean } = {}, signal?: AbortSignal) => {
    const q = new URLSearchParams()
    if (params.q) q.set('q', params.q)
    if (params.limit) q.set('limit', String(params.limit))
    if (params.cursor) q.set('cursor', params.cursor)
    if (params.sort) q.set('sort', params.sort)
    if (params.order) q.set('order', params.order)
    if (params.role) q.set('role', params.role)
    if (params.state) q.set('state', params.state)
    if (params.inactiveDays !== undefined) q.set('inactiveDays', String(params.inactiveDays))
    if (params.activeDays !== undefined) q.set('activeDays', String(params.activeDays))
    if (params.tenant) q.set('tenant', params.tenant)
    if (params.enabled) q.set('enabled', '1')
    const query = q.toString()
    return request<UsersPage>(`/users${query ? `?${query}` : ''}`, { signal })
  },
  // An organization's memberships (3.7), by keyset: its administrators change a role, suspend or remove; the account is
  // never theirs (403 account_not_held).
  orgMembers: (tenant: string, params: OrgMembersParams = {}, signal?: AbortSignal) => {
    const q = new URLSearchParams()
    if (params.q) q.set('q', params.q)
    if (params.role) q.set('role', params.role)
    if (params.state) q.set('state', params.state)
    if (params.sort) q.set('sort', params.sort)
    if (params.limit) q.set('limit', String(params.limit))
    if (params.cursor) q.set('cursor', params.cursor)
    const query = q.toString()
    return request<OrgMembersPage>(`/admin/tenants/${enc(tenant)}/members${query ? `?${query}` : ''}`, { signal })
  },
  patchOrgMember: (tenant: string, id: string, input: { role?: Role; state?: MemberState }) =>
    request<{ member: OrgMember }>(`/admin/tenants/${enc(tenant)}/members/${enc(id)}`, {
      method: 'PATCH',
      body: input,
    }),
  // Designating (or releasing) an emergency account needs the confirmation of POST /api/admin/confirm (set_emergency).
  setOrgMemberEmergency: (tenant: string, id: string, input: { emergency: boolean; confirm: string }) =>
    request<{ member: OrgMember }>(`/admin/tenants/${enc(tenant)}/members/${enc(id)}/emergency`, {
      method: 'PUT',
      body: input,
    }),
  removeOrgMember: (tenant: string, id: string) =>
    request<void>(`/admin/tenants/${enc(tenant)}/members/${enc(id)}`, { method: 'DELETE' }),
  // One person, as the list shows them.
  user: (id: string, signal?: AbortSignal) => request<{ user: User }>(`/users/${enc(id)}`, { signal }),
  // The spaces they are a member of and their groups.
  userMemberships: (id: string, signal?: AbortSignal) =>
    request<PersonMemberships>(`/users/${enc(id)}/memberships`, { signal }),
  // Site administrators only (a tenant's administrator is answered 404): the sessions and the connected accounts.
  userSessions: (id: string, signal?: AbortSignal) =>
    request<{ sessions: PersonSession[] }>(`/users/${enc(id)}/sessions`, { signal }),
  endUserSession: (id: string, session: string) =>
    request<void>(`/users/${enc(id)}/sessions/${enc(session)}`, { method: 'DELETE' }),
  endUserSessions: (id: string) => request<{ ended: number }>(`/users/${enc(id)}/sessions`, { method: 'DELETE' }),
  userLinks: (id: string, signal?: AbortSignal) => request<{ links: Link[] }>(`/users/${enc(id)}/links`, { signal }),
  disconnectUserLink: (id: string, link: string) =>
    request<void>(`/users/${enc(id)}/links/${enc(link)}`, { method: 'DELETE' }),
  // `quota` sets the person's own limits: a number each, or null to follow the tenant; the keys left out stay.
  // `remoteExempt` (site administrators) leaves the spaces the person owns out of the requirement of a remote.
  updateUser: (
    id: string,
    input: {
      name?: string
      username?: string
      role?: Role
      disabled?: boolean
      passkeyRequired?: boolean
      email?: string
      // What to do with a new `email`: send the person a link that proves it (the default) or say it is verified.
      emailMode?: 'verify' | 'mark'
      emailVerified?: boolean
      siteAdmin?: boolean
      quota?: Partial<OwnQuota>
      remoteExempt?: boolean
    },
  ) =>
    request<{ user: User; verification?: 'sent' | 'not_sent' }>(`/users/${enc(id)}`, { method: 'PATCH', body: input }),
  // The passkeys of one person, for an administrator who removes a lost one.
  userPasskeys: (id: string, signal?: AbortSignal) =>
    request<{ passkeys: Passkey[] }>(`/users/${enc(id)}/passkeys`, { signal }),
  deleteUserPasskey: (id: string, passkey: string) =>
    request<void>(`/users/${enc(id)}/passkeys/${enc(passkey)}`, { method: 'DELETE' }),
  createInvite: (input: { role?: Role; days?: number } = {}) =>
    request<CreatedInvite>('/invites', { method: 'POST', body: input }),
  // An account made by hand: the person gets a one-time link that sets the password (the answer has it, once).
  createAccount: (input: {
    // Left out, the server makes one from the name.
    username?: string
    name?: string
    email?: string
    role?: Role
    tenant?: string
    siteAdmin?: boolean
    lang?: string
  }) => request<CreatedAccount>('/admin/users', { method: 'POST', body: input }),
  invites: (signal?: AbortSignal) => request<{ invites: Invite[] }>('/invites', { signal }),
  revokeInvite: (id: string) => request<void>(`/invites/${enc(id)}`, { method: 'DELETE' }),

  // --- spaces ---
  adminSpaces: (params: AdminSpacesParams = {}, signal?: AbortSignal) => {
    const q = new URLSearchParams()
    if (params.q) q.set('q', params.q)
    if (params.cursor) q.set('cursor', params.cursor)
    if (params.limit) q.set('limit', String(params.limit))
    if (params.cache) q.set('cache', params.cache)
    if (params.overdue) q.set('overdue', '1')
    if (params.sort) q.set('sort', params.sort)
    if (params.order) q.set('order', params.order)
    if (params.tenant) q.set('tenant', params.tenant)
    if (params.owner) q.set('owner', params.owner)
    if (params.remote) q.set('remote', params.remote)
    if (params.deadline) q.set('deadline', params.deadline)
    if (params.missing) q.set('missing', params.missing)
    if (params.pinned) q.set('pinned', '1')
    if (params.exempt) q.set('exempt', '1')
    if (params.idleDays) q.set('idleDays', String(params.idleDays))
    const qs = q.toString()
    return request<AdminSpaceList>(`/admin/spaces${qs ? `?${qs}` : ''}`, { signal })
  },
  // The site's storage policy (docs/api.md, "Server storage").
  adminStorage: (signal?: AbortSignal) => request<AdminStorageBody>('/admin/storage', { signal }),
  // The levels and days of notes and attachments, all or nothing; a refusal names its `key`.
  putStorageRules: (input: PutStorageRules) =>
    request<AdminStorageBody>('/admin/storage/rules', { method: 'PUT', body: input }),
  // What a change of the policy would do, without making it (site administrators).
  storagePreview: (p: StoragePreviewParams, signal?: AbortSignal) => {
    const q = new URLSearchParams({ level: p.level })
    if (p.require) q.set('require', p.require)
    if (p.graceDays !== undefined) q.set('graceDays', String(p.graceDays))
    if (p.assetsSeparate !== undefined) q.set('assetsSeparate', String(p.assetsSeparate))
    if (p.assetsLevel) q.set('assetsLevel', p.assetsLevel)
    if (p.assetsGraceDays !== undefined) q.set('assetsGraceDays', String(p.assetsGraceDays))
    return request<{ preview: StoragePreview }>(`/admin/storage?${q}`, { signal })
  },
  // The pressure controller's state: site administrators only, computed once a minute by the server.
  storagePressure: (signal?: AbortSignal) => request<StoragePressure>('/admin/storage/pressure', { signal }),
  // A tenant's own storage usage and waits (docs/api.md, "Waits people see"): its administrators and site administrators.
  tenantStorageUsage: (tenant: string, signal?: AbortSignal) =>
    request<TenantStorageUsage>(`/admin/tenants/${encodeURIComponent(tenant)}/storage/usage`, { signal }),
  // The spaces of a tenant that are not where its new spaces go (docs/api.md, "When the mode changes").
  tenantStorageMoves: (
    tenant: string,
    p: { mode?: string; cursor?: string; limit?: number } = {},
    signal?: AbortSignal,
  ) => {
    const q = new URLSearchParams()
    if (p.mode) q.set('mode', p.mode)
    if (p.cursor) q.set('cursor', p.cursor)
    if (p.limit) q.set('limit', String(p.limit))
    const qs = q.toString()
    return request<StorageMoves>(`/admin/tenants/${encodeURIComponent(tenant)}/storage/moves${qs ? `?${qs}` : ''}`, {
      signal,
    })
  },
  // Moving a space to another organization (or to the personal homes: `personal`): a dry run says what would happen (200),
  // a real request is a job of kind `tenant.move` (202). docs/api.md, "Moving spaces and organizations".
  moveSpacePlan: (id: string, body: SpaceMoveRequest, signal?: AbortSignal) =>
    request<SpaceMovePlan>(`/admin/spaces/${enc(id)}/move-tenant`, {
      method: 'POST',
      body: { ...body, dryRun: true },
      signal,
    }),
  moveSpace: (id: string, body: SpaceMoveRequest) =>
    request<{ job: Job }>(`/admin/spaces/${enc(id)}/move-tenant`, { method: 'POST', body }),
  // Merging an organization into another (site administrators): the dry run, then the job of kind `tenant.merge`.
  mergePlan: (id: string, target: string, signal?: AbortSignal) =>
    request<TenantMergePlan>(`/admin/tenants/${enc(id)}/merge-into`, {
      method: 'POST',
      body: { target, dryRun: true },
      signal,
    }),
  merge: (id: string, target: string) =>
    request<{ job: Job }>(`/admin/tenants/${enc(id)}/merge-into`, { method: 'POST', body: { target, dryRun: false } }),
  // Keeps a space's files on the server (pin), leaves it out of the requirement of a remote (exempt), or keeps it from
  // being archived (keep).
  putSpaceStorage: (id: string, input: { pin?: boolean; exempt?: boolean; keep?: boolean }) =>
    request<AdminSpace>(`/admin/spaces/${enc(id)}/storage`, { method: 'PUT', body: input }),
  // Evicts the space now, if it may be.
  evictSpace: (id: string) => request<void>(`/admin/spaces/${enc(id)}/evict`, { method: 'POST' }),
  // Archives the space now, if it may be (202; 409 archive_needs_remote, 409 busy with a reason).
  archiveSpace: (id: string) =>
    request<{ space: string; cache: CacheState }>(`/admin/spaces/${enc(id)}/archive`, { method: 'POST' }),
  // Starts the restore of an evicted or archived space (202).
  restoreSpace: (id: string) =>
    request<{ space: string; cache: CacheState }>(`/admin/spaces/${enc(id)}/restore`, { method: 'POST' }),
  // Measures the space's directory now.
  adminResizeSpace: (id: string) => request<SpaceSize>(`/admin/spaces/${enc(id)}/size`, { method: 'POST' }),
  adminTransferSpace: (id: string, userId: string) =>
    request<void>(`/admin/spaces/${enc(id)}/transfer`, { method: 'POST', body: { userId } }),
  // Makes the caller the owner of a space they manage without being a member; audited, and the owners are told.
  adminTakeOverSpace: (id: string, reason: string) =>
    request<void>(`/admin/spaces/${enc(id)}/takeover`, { method: 'POST', body: { reason } }),
  // The registry of permission keys.
  adminPermissions: (signal?: AbortSignal) =>
    request<{ permissions: PermissionInfo[] }>('/admin/permissions', { signal }),
  // Takes a space's publishing down, with a reason its owners are told; 404 for a space with no public name.
  // Needs tenant.spaces.manage. Lifted by `adminLiftTakedown`.
  adminTakedown: (id: string, reason: string) =>
    request<void>(`/admin/spaces/${enc(id)}/publishing/takedown`, { method: 'POST', body: { reason } }),
  adminLiftTakedown: (id: string) =>
    request<void>(`/admin/spaces/${enc(id)}/publishing/takedown`, { method: 'DELETE' }),
  // The public sites that sent something or were opened in the last 30 days (docs/api.md, "Traffic of public sites").
  publishingTraffic: (params: TrafficParams, signal?: AbortSignal) => {
    const q = new URLSearchParams()
    for (const k of ['period', 'sort', 'order', 'q', 'state', 'cursor', 'limit'] as const) {
      const v = params[k]
      if (v !== undefined && v !== '') q.set(k, String(v))
    }
    const qs = q.toString()
    return request<PublishTraffic>(`/admin/publishing/traffic${qs ? `?${qs}` : ''}`, { signal })
  },
  usageClients: (period: UsagePeriod, signal?: AbortSignal) =>
    request<UsageOverview>(`/admin/usage/clients?period=${period}`, { signal }),
  usageVersions: ({ client, from, to }: UsageVersionsParams, signal?: AbortSignal) => {
    const q = new URLSearchParams()
    if (client) q.set('client', client)
    if (from && to) {
      q.set('from', from)
      q.set('to', to)
    }
    return request<UsageVersions>(`/admin/usage/versions${q.size ? `?${q}` : ''}`, { signal })
  },
  publishingSiteTraffic: (space: string, signal?: AbortSignal) =>
    request<PublishSiteTraffic>(`/admin/publishing/traffic/${enc(space)}`, { signal }),
  adminDisableSpace: (id: string) => request<void>(`/admin/spaces/${enc(id)}/disable`, { method: 'POST' }),
  adminEnableSpace: (id: string) => request<void>(`/admin/spaces/${enc(id)}/enable`, { method: 'POST' }),
  // Deleting recycles the space (3.5): the answer is the recycle item. `reason` is for the audit log.
  adminDeleteSpace: (id: string, reason = '') =>
    request<RecycleItem>(`/admin/spaces/${enc(id)}`, { method: 'DELETE', body: reason ? { reason } : {} }),
  adminStatus: (signal?: AbortSignal) => request<ServerStatus>('/admin/status', { signal }),
  serverWork: (signal?: AbortSignal) => request<ServerWork>('/admin/status/work', { signal }),
  dashboard: (signal?: AbortSignal) => request<Dashboard>('/admin/dashboard', { signal }),

  // --- usage (3.3): people by bytes, in the caller's scope; a site administrator may narrow to one tenant ---
  usage: (
    params: { tenant?: string; over?: boolean; near?: boolean; cursor?: string; limit?: number } = {},
    signal?: AbortSignal,
  ) => {
    const q = new URLSearchParams()
    if (params.tenant) q.set('tenant', params.tenant)
    if (params.over) q.set('over', '1')
    if (params.near) q.set('near', '1')
    if (params.cursor) q.set('cursor', params.cursor)
    if (params.limit) q.set('limit', String(params.limit))
    const qs = q.toString()
    return request<AdminUsageList>(`/admin/usage${qs ? `?${qs}` : ''}`, { signal })
  },

  // --- mail and password reset (3.3) ---
  mail: (signal?: AbortSignal) => request<MailSettings>('/admin/mail', { signal }),
  putMail: (input: MailPatch) => request<MailSettings>('/admin/mail', { method: 'PUT', body: input }),
  testMail: (to: string, lang?: string) =>
    request<MailTestResult>('/admin/mail/test', { method: 'POST', body: { to, ...(lang ? { lang } : {}) } }),
  // An organization's own sender (3.6).
  tenantMail: (tenant: string, signal?: AbortSignal) =>
    request<TenantMail>(`/admin/tenants/${enc(tenant)}/mail`, { signal }),
  putTenantMail: (tenant: string, input: TenantMailPatch) =>
    request<TenantMail>(`/admin/tenants/${enc(tenant)}/mail`, { method: 'PUT', body: input }),
  deleteTenantMail: (tenant: string) => request<void>(`/admin/tenants/${enc(tenant)}/mail`, { method: 'DELETE' }),
  testTenantMail: (tenant: string, to: string, lang?: string) =>
    request<MailTestResult>(`/admin/tenants/${enc(tenant)}/mail/test`, {
      method: 'POST',
      body: { to, ...(lang ? { lang } : {}) },
    }),
  // An organization's own captcha provider (3.6).
  tenantCaptcha: (tenant: string, signal?: AbortSignal) =>
    request<TenantCaptcha>(`/admin/tenants/${enc(tenant)}/captcha`, { signal }),
  putTenantCaptcha: (tenant: string, input: TenantCaptchaPatch) =>
    request<TenantCaptcha>(`/admin/tenants/${enc(tenant)}/captcha`, { method: 'PUT', body: input }),
  deleteTenantCaptcha: (tenant: string) => request<void>(`/admin/tenants/${enc(tenant)}/captcha`, { method: 'DELETE' }),
  testTenantCaptcha: (tenant: string, token: string) =>
    request<MailTestResult>(`/admin/tenants/${enc(tenant)}/captcha/test`, { method: 'POST', body: { token } }),
  // A password the administrator typed: the person must replace it at their next sign-in, and their sessions end.
  setTemporaryPassword: (id: string, password: string) =>
    request<void>(`/users/${enc(id)}/password`, { method: 'POST', body: { password } }),
  sendPasswordReset: (id: string, lang?: string) =>
    request<{ sent: boolean }>(`/users/${enc(id)}/password-reset`, { method: 'POST', body: lang ? { lang } : {} }),

  // --- tenants (3.3) ---
  // The organization's logo (docs/api.md, "An organization's logo"): the image as the body; removing it goes back to none.
  setTenantLogo: (tenant: string, file: Blob) =>
    request<{ logo: { url: string } | null }>(`/admin/tenants/${enc(tenant)}/logo`, {
      method: 'PUT',
      blob: file,
      contentType: file.type,
    }),
  removeTenantLogo: (tenant: string) => request<void>(`/admin/tenants/${enc(tenant)}/logo`, { method: 'DELETE' }),
  tenants: (
    params: { q?: string; origin?: TenantOrigin; cursor?: string; limit?: number } = {},
    signal?: AbortSignal,
  ) => {
    const q = new URLSearchParams()
    if (params.q) q.set('q', params.q)
    if (params.origin) q.set('origin', params.origin)
    if (params.cursor) q.set('cursor', params.cursor)
    if (params.limit) q.set('limit', String(params.limit))
    const qs = q.toString()
    return request<TenantList>(`/admin/tenants${qs ? `?${qs}` : ''}`, { signal })
  },
  // The places the console may act in: the site and every tenant the person administers. Never sent in a scope.
  scopes: (signal?: AbortSignal) => request<{ scopes: ConsoleScope[] }>('/admin/scopes', { signal }),
  tenant: (id: string, signal?: AbortSignal) => request<Tenant>(`/admin/tenants/${enc(id)}`, { signal }),
  tenantOverview: (id: string, signal?: AbortSignal) =>
    request<TenantOverview>(`/admin/tenants/${enc(id)}/overview`, { signal }),
  createTenant: (input: { slug: string; name: string; admin?: { name?: string; email?: string } }) =>
    request<CreatedTenant>('/admin/tenants', { method: 'POST', body: input }),
  updateTenant: (id: string, input: { name?: string; slug?: string; disabled?: boolean }) =>
    request<Tenant>(`/admin/tenants/${enc(id)}`, { method: 'PATCH', body: input }),
  deleteTenant: (id: string) => request<void>(`/admin/tenants/${enc(id)}`, { method: 'DELETE' }),
  // --- secrets: write-only; a tenant's is under its own path ---
  secrets: (tenant: string | undefined, signal?: AbortSignal) =>
    request<{ secrets: SecretMeta[] }>(tenant ? `/admin/tenants/${enc(tenant)}/secrets` : '/admin/secrets', { signal }),
  putSecret: (tenant: string | undefined, name: string, value: string) =>
    request<{ secrets: SecretMeta[] }>(`${tenant ? `/admin/tenants/${enc(tenant)}` : '/admin'}/secrets/${enc(name)}`, {
      method: 'PUT',
      body: { value },
    }),
  deleteSecret: (tenant: string | undefined, name: string) =>
    request<{ secrets: SecretMeta[] }>(`${tenant ? `/admin/tenants/${enc(tenant)}` : '/admin'}/secrets/${enc(name)}`, {
      method: 'DELETE',
    }),
  // --- a tenant's email domains (3.6 d2); `domain` takes any spelling ---
  tenantDomains: (tenant: string, signal?: AbortSignal) =>
    request<TenantDomainList>(`/admin/tenants/${enc(tenant)}/domains`, { signal }),
  claimDomain: (tenant: string, domain: string) =>
    request<TenantDomain>(`/admin/tenants/${enc(tenant)}/domains`, { method: 'POST', body: { domain } }),
  verifyDomain: (tenant: string, domain: string) =>
    request<TenantDomain>(`/admin/tenants/${enc(tenant)}/domains/${enc(domain)}/verify`, { method: 'POST' }),
  newDomainCode: (tenant: string, domain: string) =>
    request<TenantDomain>(`/admin/tenants/${enc(tenant)}/domains/${enc(domain)}/code`, { method: 'POST' }),
  // `confirm`: domain_join_off's token, when turning join off cancels requests that wait.
  patchDomain: (
    tenant: string,
    domain: string,
    input: { restrictOrgs?: boolean; provider?: string | null; join?: DomainJoinMode; confirm?: string },
  ) => request<TenantDomain>(`/admin/tenants/${enc(tenant)}/domains/${enc(domain)}`, { method: 'PATCH', body: input }),
  deleteDomain: (tenant: string, domain: string, confirm?: string) =>
    request<void>(`/admin/tenants/${enc(tenant)}/domains/${enc(domain)}${confirm ? `?confirm=${enc(confirm)}` : ''}`, {
      method: 'DELETE',
    }),
  // The organization's own addresses (docs/api.md, "An organization's own address"): the organization the console acts in.
  tenantHosts: (signal?: AbortSignal) => request<TenantHostList>('/admin/tenant/hosts', { signal }),
  addHost: (host: string) => request<TenantHost>('/admin/tenant/hosts', { method: 'POST', body: { host } }),
  checkHost: (host: string) => request<TenantHost>(`/admin/tenant/hosts/${enc(host)}/check`, { method: 'POST' }),
  deleteHost: (host: string) => request<void>(`/admin/tenant/hosts/${enc(host)}`, { method: 'DELETE' }),
  scim: (signal?: AbortSignal) => request<ScimState>('/admin/tenant/scim', { signal }),
  makeScimToken: (name: string) =>
    request<CreatedScimToken>('/admin/tenant/scim/tokens', { method: 'POST', body: { name } }),
  revokeScimToken: (id: string) => request<void>(`/admin/tenant/scim/tokens/${enc(id)}`, { method: 'DELETE' }),
  // A tenant's requests to join by domain (3.6 d5): the waiting ones, or all; approve or deny one.
  joinRequests: (tenant: string, params: { state?: 'pending' | 'all'; cursor?: string } = {}, signal?: AbortSignal) => {
    const q = new URLSearchParams()
    if (params.state) q.set('state', params.state)
    if (params.cursor) q.set('cursor', params.cursor)
    const qs = q.toString()
    return request<JoinRequestList>(`/admin/tenants/${enc(tenant)}/join-requests${qs ? `?${qs}` : ''}`, { signal })
  },
  // Makes the space of the built-in welcome pages, or uses the one made before, and sets it as the site's template.
  useBuiltinWelcome: () => request<WelcomeBuiltin>('/admin/welcome/builtin', { method: 'POST' }),
  // The welcome template in effect for the site (no tenant) or for one organization.
  welcome: (tenant: string | undefined, signal?: AbortSignal) =>
    request<WelcomeStatus>(tenant ? `/admin/tenants/${enc(tenant)}/welcome` : '/admin/welcome', { signal }),
  // The feedback sent to the organization the console acts in (`organisation`) or to the site (`site`), newest first.
  feedbackList: (
    params: { to: FeedbackTo; state?: FeedbackState; cursor?: string },
    signal?: AbortSignal,
  ): Promise<FeedbackList> => {
    const q = new URLSearchParams({ to: params.to })
    if (params.state) q.set('state', params.state)
    if (params.cursor) q.set('cursor', params.cursor)
    return request<FeedbackList>(`/admin/feedback?${q.toString()}`, { signal })
  },
  feedback: (id: string, signal?: AbortSignal) => request<FeedbackDetail>(`/admin/feedback/${enc(id)}`, { signal }),
  closeFeedback: (id: string, reply: string) =>
    request<FeedbackDetail>(`/admin/feedback/${enc(id)}`, {
      method: 'PATCH',
      body: reply === '' ? { state: 'closed' } : { state: 'closed', reply },
    }),
  // The reports the acting scope handles (docs/api.md, "Reports and content rules"): the site's in the site's console, an
  // organization's in its own. By due time; `limit: 1` is what the sidebar asks for the number overdue.
  reports: (
    params: { state?: ReportState; space?: string; person?: string; cursor?: string; limit?: number },
    signal?: AbortSignal,
  ): Promise<ReportList> => {
    const q = new URLSearchParams()
    if (params.state) q.set('state', params.state)
    if (params.space) q.set('space', params.space)
    if (params.person) q.set('person', params.person)
    if (params.cursor) q.set('cursor', params.cursor)
    if (params.limit) q.set('limit', String(params.limit))
    const qs = q.toString()
    return request<ReportList>(`/admin/reports${qs ? `?${qs}` : ''}`, { signal })
  },
  report: (id: string, signal?: AbortSignal) => request<ReportDetail>(`/admin/reports/${enc(id)}`, { signal }),
  // A copy that is not a page's HTML (that one is shown from its address, reportCopyUrl).
  reportText: (id: string, n: number, signal?: AbortSignal) =>
    request<{ text: string }>(`/admin/reports/${enc(id)}/copies/${n}`, { signal }),
  reportFacts: (id: string, n: number, signal?: AbortSignal) =>
    request<ReportFacts>(`/admin/reports/${enc(id)}/copies/${n}`, { signal }),
  changeReport: (id: string, change: ReportChange) =>
    request<ReportDetail>(`/admin/reports/${enc(id)}`, { method: 'PATCH', body: change }),
  closeReports: (input: ReportsClose) =>
    request<{ results: ReportCloseResult[] }>('/admin/reports/close', { method: 'POST', body: input }),
  approveJoin: (tenant: string, id: string) =>
    request<JoinRequest>(`/admin/tenants/${enc(tenant)}/join-requests/${enc(id)}/approve`, {
      method: 'POST',
      body: {},
    }),
  denyJoin: (tenant: string, id: string) =>
    request<JoinRequest>(`/admin/tenants/${enc(tenant)}/join-requests/${enc(id)}/deny`, { method: 'POST', body: {} }),
  // The site's: every tenant's claims, and the transfer of a verified one.
  siteDomains: (params: { verified?: boolean; cursor?: string; limit?: number } = {}, signal?: AbortSignal) => {
    const q = new URLSearchParams()
    if (params.verified) q.set('verified', 'true')
    if (params.cursor) q.set('cursor', params.cursor)
    if (params.limit) q.set('limit', String(params.limit))
    const qs = q.toString()
    return request<{ domains: TenantDomain[]; next: string | null }>(`/admin/domains${qs ? `?${qs}` : ''}`, { signal })
  },
  assignDomain: (domain: string, tenant: string) =>
    request<TenantDomain>(`/admin/domains/${enc(domain)}/assign`, { method: 'POST', body: { tenant } }),
  // --- layered settings (3.3) ---
  plans: (signal?: AbortSignal) => request<{ plans: Plan[] }>('/admin/plans', { signal }),
  createPlan: (input: PlanWrite & { slug: string; name: string }) =>
    request<Plan>('/admin/plans', { method: 'POST', body: input }),
  // `confirm`: change_capabilities' token, when the rules switch a feature off for a tenant on the plan that uses it.
  updatePlan: (slug: string, input: PlanWrite & { confirm?: string }) =>
    request<Plan & { affected: string[]; ssoOnlyUncovered: SSOOnlyUncovered }>(`/admin/plans/${enc(slug)}`, {
      method: 'PATCH',
      body: input,
    }),
  deletePlan: (slug: string) => request<void>(`/admin/plans/${enc(slug)}`, { method: 'DELETE' }),
  // Gives a tenant a plan (null: none). Every manual rule of the tenant is cleared, and the answer lists them.
  putTenantPlan: (tenant: string, plan: string | null, confirm?: string) =>
    request<{ plan: PlanRef | null; cleared: ClearedRule[]; ssoOnlyUncovered: SSOOnlyUncovered }>(
      `/admin/tenants/${enc(tenant)}/plan`,
      {
        method: 'PUT',
        body: confirm ? { plan, confirm } : { plan },
      },
    ),
  siteSettings: (signal?: AbortSignal) => request<{ settings: SiteSetting[] }>('/admin/settings', { signal }),
  // `confirm` is change_capabilities' token, for switching off a feature that is in use.
  // `notify`: for legal.version only, mails everyone the layer applies to a link-free notice once.
  putSiteSetting: (
    key: string,
    input: { value?: unknown; lower?: SettingLower | null; confirm?: string; notify?: boolean },
  ) => request<SiteSetting>(`/admin/settings/${enc(key)}`, { method: 'PUT', body: input }),
  // How many of the layer the request acts in have agreed to its terms version (docs/api.md, "Agreeing again to
  // changed terms"): the site's layer for the console across the site, the organization's in an organization's.
  termsCounts: (signal?: AbortSignal) => request<TermsCounts>('/admin/terms', { signal }),
  tenantSettings: (tenant: string, signal?: AbortSignal) =>
    request<{ settings: TenantSetting[] }>(`/admin/tenants/${enc(tenant)}/settings`, { signal }),
  putTenantSetting: (
    tenant: string,
    key: string,
    input: {
      value?: unknown
      lower?: SettingLower | null
      siteLock?: boolean
      siteRule?: RuleWrite | null
      confirm?: string
      notify?: boolean
    },
  ) =>
    request<TenantSettingWritten>(`/admin/tenants/${enc(tenant)}/settings/${enc(key)}`, { method: 'PUT', body: input }),

  // --- groups ---
  adminGroups: (
    params: { q?: string; source?: GroupSource | ''; user?: string; cursor?: string; limit?: number } = {},
    signal?: AbortSignal,
  ) => {
    const q = new URLSearchParams()
    if (params.q) q.set('q', params.q)
    if (params.source) q.set('source', params.source)
    if (params.user) q.set('user', params.user)
    if (params.cursor) q.set('cursor', params.cursor)
    if (params.limit) q.set('limit', String(params.limit))
    const qs = q.toString()
    return request<GroupList>(`/admin/groups${qs ? `?${qs}` : ''}`, { signal })
  },
  createGroup: (input: { name: string; description?: string; source: GroupSource }) =>
    request<Group>('/admin/groups', { method: 'POST', body: input }),
  updateGroup: (id: string, input: { name?: string; description?: string }) =>
    request<Group>(`/admin/groups/${enc(id)}`, { method: 'PATCH', body: input }),
  deleteGroup: (id: string, force = false) =>
    request<void>(`/admin/groups/${enc(id)}${force ? '?force=1' : ''}`, { method: 'DELETE' }),
  groupPeople: (id: string, params: { q?: string; cursor?: string; limit?: number } = {}, signal?: AbortSignal) => {
    const q = new URLSearchParams()
    if (params.q) q.set('q', params.q)
    if (params.cursor) q.set('cursor', params.cursor)
    if (params.limit) q.set('limit', String(params.limit))
    const qs = q.toString()
    return request<GroupPersonList>(`/admin/groups/${enc(id)}/members${qs ? `?${qs}` : ''}`, { signal })
  },
  // 1 to 500 users, all or nothing.
  addGroupPeople: (id: string, userIds: string[]) =>
    request<{ added: number; already: number }>(`/admin/groups/${enc(id)}/members`, {
      method: 'POST',
      body: { userIds },
    }),
  removeGroupPerson: (id: string, userId: string) =>
    request<void>(`/admin/groups/${enc(id)}/members/${enc(userId)}`, { method: 'DELETE' }),
  // Marks or unmarks a person of the group as its administrator.
  setGroupAdmin: (id: string, userId: string, admin: boolean) =>
    request<GroupPerson>(`/admin/groups/${enc(id)}/members/${enc(userId)}`, { method: 'PATCH', body: { admin } }),
  groupSpaces: (id: string, params: { cursor?: string; limit?: number } = {}, signal?: AbortSignal) => {
    const q = new URLSearchParams()
    if (params.cursor) q.set('cursor', params.cursor)
    if (params.limit) q.set('limit', String(params.limit))
    const qs = q.toString()
    return request<GroupSpaceList>(`/admin/groups/${enc(id)}/spaces${qs ? `?${qs}` : ''}`, { signal })
  },

  // --- security: settings, sign-in providers and the audit log ---
  security: (signal?: AbortSignal) => request<SecurityBody>('/admin/security', { signal }),
  // The captcha's credentials, the one thing this endpoint writes; `secret` is write-only ("" clears it).
  putSecurity: (captcha: CaptchaCredentials) =>
    request<SecurityBody>('/admin/security', { method: 'PUT', body: { captcha } }),
  // The providers people sign in with: the one list of providers, without those that only hold repositories.
  authProviders: (signal?: AbortSignal) =>
    request<{ providers: AuthProvider[]; addresses?: ProviderAddresses }>('/admin/providers', { signal }).then(
      ({ providers, addresses }) => ({
        providers: providers.filter((p) => p.signin === true),
        addresses: addresses ?? { site: '', host: '' },
      }),
    ),
  // The presets of social sign-in that ship with the server.
  providerTemplates: (signal?: AbortSignal) =>
    request<{ templates: ProviderTemplate[] }>('/admin/provider-templates', { signal }),
  createAuthProvider: (input: ProviderInput) =>
    request<AuthProvider>('/admin/providers', { method: 'POST', body: input }),
  patchAuthProvider: (id: string, input: ProviderInput) =>
    request<AuthProvider>(`/admin/providers/${enc(id)}`, { method: 'PATCH', body: input }),
  deleteAuthProvider: (id: string, force = false) =>
    request<void>(`/admin/providers/${enc(id)}${force ? '?force=1' : ''}`, { method: 'DELETE' }),
  checkAuthProvider: (id: string) => request<AuthProvider>(`/admin/providers/${enc(id)}/check`, { method: 'POST' }),
  // The rotation of a SAML provider's signing key: a next key is published beside the current one, then it signs.
  rotateSamlKey: (id: string) => request<AuthProvider>(`/admin/providers/${enc(id)}/saml/rotate`, { method: 'POST' }),
  finishSamlRotation: (id: string, force: boolean) =>
    request<AuthProvider>(`/admin/providers/${enc(id)}/saml/rotate/finish`, { method: 'POST', body: { force } }),
  cancelSamlRotation: (id: string) =>
    request<AuthProvider>(`/admin/providers/${enc(id)}/saml/rotate`, { method: 'DELETE' }),
  // A test sign-in: the address to send the browser to, even while the provider is off. It comes back to
  // /admin/security/providers?provider_test=<id>, where the result is read once.
  testAuthProvider: (id: string) => request<{ url: string }>(`/admin/providers/${enc(id)}/test`, { method: 'POST' }),
  authProviderTestResult: (id: string, signal?: AbortSignal) =>
    request<{ result: ProviderTestResult | null }>(`/admin/providers/${enc(id)}/test`, { signal }),
  // --- a tenant's own single sign-on (3.6 d3): the same Provider, owned by the tenant ---
  tenantProviders: (tenant: string, signal?: AbortSignal) =>
    request<{ providers: AuthProvider[]; offered: OfferedSSO[]; addresses?: ProviderAddresses }>(
      `/admin/tenants/${enc(tenant)}/providers`,
      {
        signal,
      },
    ),
  createTenantProvider: (tenant: string, input: ProviderInput) =>
    request<AuthProvider>(`/admin/tenants/${enc(tenant)}/providers`, { method: 'POST', body: input }),
  patchTenantProvider: (tenant: string, id: string, input: ProviderInput) =>
    request<AuthProvider>(`/admin/tenants/${enc(tenant)}/providers/${enc(id)}`, { method: 'PATCH', body: input }),
  deleteTenantProvider: (tenant: string, id: string, force = false) =>
    request<void>(`/admin/tenants/${enc(tenant)}/providers/${enc(id)}${force ? '?force=1' : ''}`, { method: 'DELETE' }),
  rotateTenantSamlKey: (tenant: string, id: string) =>
    request<AuthProvider>(`/admin/tenants/${enc(tenant)}/providers/${enc(id)}/saml/rotate`, { method: 'POST' }),
  finishTenantSamlRotation: (tenant: string, id: string, force: boolean) =>
    request<AuthProvider>(`/admin/tenants/${enc(tenant)}/providers/${enc(id)}/saml/rotate/finish`, {
      method: 'POST',
      body: { force },
    }),
  cancelTenantSamlRotation: (tenant: string, id: string) =>
    request<AuthProvider>(`/admin/tenants/${enc(tenant)}/providers/${enc(id)}/saml/rotate`, { method: 'DELETE' }),
  checkTenantProvider: (tenant: string, id: string) =>
    request<AuthProvider>(`/admin/tenants/${enc(tenant)}/providers/${enc(id)}/check`, { method: 'POST' }),
  // A test sign-in that comes back to `back` (a console address) with ?provider_test=<id>.
  testTenantProvider: (tenant: string, id: string, back: string) =>
    request<{ url: string }>(`/admin/tenants/${enc(tenant)}/providers/${enc(id)}/test`, {
      method: 'POST',
      body: { return: back },
    }),
  tenantProviderTestResult: (tenant: string, id: string, signal?: AbortSignal) =>
    request<{ result: ProviderTestResult | null }>(`/admin/tenants/${enc(tenant)}/providers/${enc(id)}/test`, {
      signal,
    }),
  audit: (params: Partial<AuditFilters> & { cursor?: string; limit?: number } = {}, signal?: AbortSignal) => {
    const q = auditQuery(params)
    if (params.cursor) q.set('cursor', params.cursor)
    if (params.limit) q.set('limit', String(params.limit))
    const qs = q.toString()
    return request<AuditList>(`/admin/audit${qs ? `?${qs}` : ''}`, { signal })
  },
  // The database of places and the online details (docs/api.md, "Places of addresses").
  ipPlaces: (signal?: AbortSignal) => request<IpPlacesState>('/admin/ip-places', { signal }),
  updateIpPlaces: () => request<IpPlacesState>('/admin/ip-places/update', { method: 'POST' }),
  // The settings and the secrets together, all or nothing.
  saveIpPlaces: (input: IpPlacesInput) => request<IpPlacesState>('/admin/ip-places', { method: 'PUT', body: input }),
  testIpPlaces: (input: IpPlacesInput) =>
    request<IpPlacesTest>('/admin/ip-places/test', { method: 'POST', body: input }),
  // By the row's id: only an address the asker can already read can be asked for.
  ipDetails: (id: string) => request<IpDetails>(`/admin/audit/${enc(id)}/ip-details`, { method: 'POST' }),
  // The registry of kinds with their categories, and which optional categories are on in the caller's scope.
  auditKinds: (signal?: AbortSignal) => request<AuditKinds>('/admin/audit/kinds', { signal }),
  // Counts what a purge by hand would delete (site administrators), at most a million; deletes nothing.
  countAuditPurge: (input: AuditPurgeInput, signal?: AbortSignal) =>
    request<AuditPurgeCount>('/admin/audit/purge?dry_run=true', { method: 'POST', body: input, signal }),
  // Starts the purge: a job (202) that deletes in the background; follow it with useJob.
  purgeAudit: (input: AuditPurgeInput, signal?: AbortSignal) =>
    request<AuditPurgeStarted>('/admin/audit/purge', { method: 'POST', body: input, signal }),
  // The address of the CSV of a filter (the browser downloads it; the server streams it). A link cannot carry the scope
  // header, so in a tenant's scope the address names it (?scope=, which the server reads as the header).
  auditDownloadUrl: (filters: Partial<AuditFilters>, scope: string | null = null) => {
    const q = auditQuery(filters)
    if (scope) q.set(SCOPE_PARAM, `tenant:${scope}`)
    const qs = q.toString()
    return `${API_BASE}/admin/audit/download${qs ? `?${qs}` : ''}`
  },

  // The address of a tenant's usage export (the browser downloads it; the server streams it).
  usageExportUrl: (tenant: string, range: { from: string; to: string; format: 'csv' | 'jsonl' }) => {
    const q = new URLSearchParams({ from: range.from, to: range.to, format: range.format })
    return `${API_BASE}/admin/tenants/${enc(tenant)}/usage/export?${q.toString()}`
  },

  // --- machine access: API tokens ---
  adminTokens: (params: { cursor?: string; limit?: number } = {}, signal?: AbortSignal) => {
    const q = new URLSearchParams()
    if (params.cursor) q.set('cursor', params.cursor)
    if (params.limit) q.set('limit', String(params.limit))
    const qs = q.toString()
    return request<AdminTokenList>(`/admin/tokens${qs ? `?${qs}` : ''}`, { signal })
  },
  adminRevokeToken: (id: string) => request<void>(`/admin/tokens/${enc(id)}`, { method: 'DELETE' }),
  adminGrants: (params: { cursor?: string; limit?: number } = {}, signal?: AbortSignal) => {
    const q = new URLSearchParams()
    if (params.cursor) q.set('cursor', params.cursor)
    if (params.limit) q.set('limit', String(params.limit))
    const qs = q.toString()
    return request<AdminGrantList>(`/admin/grants${qs ? `?${qs}` : ''}`, { signal })
  },
  adminRevokeGrant: (id: string) => request<void>(`/admin/grants/${enc(id)}`, { method: 'DELETE' }),

  // --- the daily text of the whole server ---
  daily: (signal?: AbortSignal) => request<AdminDailyBody>('/admin/daily', { signal }),
  // A header with a `value` sets it; one with only a `name` keeps what is saved; a header left out is removed.
  putDailyApi: (api: Omit<DailyApi, 'note'>) =>
    request<AdminDailyBody>(`/admin/daily/apis/${enc(api.id)}`, { method: 'PUT', body: api }),
  putDailyProvider: (
    id: string,
    input: { enabled: boolean; refresh?: DailyProvider['refresh']; minutes?: number; rps?: number; skipNew?: boolean },
  ) => request<AdminDailyBody>(`/admin/daily/providers/${enc(id)}`, { method: 'PUT', body: input }),
  deleteDailyApi: (id: string) => request<AdminDailyBody>(`/admin/daily/apis/${enc(id)}`, { method: 'DELETE' }),
  // A refused trial is a 400 that carries what the trial showed in `result`; it reads as a trial with errors.
  tryDailyApi: (api: Omit<DailyApi, 'note'>, lang: string, date: string) =>
    tryDaily('/admin/daily/try', api, lang, date),
  // --- an organization's own daily text interfaces (3.6) ---
  tenantDaily: (tenant: string, signal?: AbortSignal) =>
    request<TenantDaily>(`/admin/tenants/${enc(tenant)}/daily`, { signal }),
  putTenantDailyApi: (tenant: string, api: Omit<DailyApi, 'note'>) =>
    request<TenantDaily>(`/admin/tenants/${enc(tenant)}/daily/apis/${enc(api.id)}`, { method: 'PUT', body: api }),
  putTenantDailyProvider: (
    tenant: string,
    id: string,
    input: { enabled: boolean; refresh?: DailyProvider['refresh']; minutes?: number; rps?: number; skipNew?: boolean },
  ) => request<TenantDaily>(`/admin/tenants/${enc(tenant)}/daily/providers/${enc(id)}`, { method: 'PUT', body: input }),
  deleteTenantDailyApi: (tenant: string, id: string) =>
    request<TenantDaily>(`/admin/tenants/${enc(tenant)}/daily/apis/${enc(id)}`, { method: 'DELETE' }),
  tryTenantDailyApi: (tenant: string, api: Omit<DailyApi, 'note'>, lang: string, date: string) =>
    tryDaily(`/admin/tenants/${enc(tenant)}/daily/try`, api, lang, date),
  // --- the hosts of GitLab and Gitea an administrator sets up ---
  // The one list of providers, as its repository side: GitLab and Gitea hosts, and GitHub.
  adminConnectionProviders: (signal?: AbortSignal) =>
    request<{ providers: AdminProviderItem[]; linkCallback?: string }>('/admin/providers', { signal }).then(
      ({ providers, linkCallback }) => ({
        // Where a host's application sends people back to, from the server: {id} stands for the provider's id.
        linkCallback: linkCallback ?? '',
        providers: providers.flatMap((p): AdminProviderRow[] => {
          const r = p.repo ?? (p.type === undefined ? undefined : p)
          if (r === undefined) return []
          return [
            {
              id: p.id,
              type: p.type ?? p.kind,
              name: p.name,
              host: r.host ?? '',
              configured: r.configured ?? false,
              partialSync: r.partialSync ?? 'unknown',
              connections: r.connections ?? 0,
              spaces: r.spaces ?? 0,
            },
          ]
        }),
      }),
    ),
  createAdminForge: (input: CreateAdminForgeInput) =>
    request<AdminForge>('/admin/providers', { method: 'POST', body: input }),
  adminForge: (id: string, signal?: AbortSignal) => request<AdminForge>(`/admin/providers/${enc(id)}`, { signal }),
  patchAdminForge: (id: string, input: PatchAdminForgeInput) =>
    request<AdminForge>(`/admin/providers/${enc(id)}`, { method: 'PATCH', body: input }),
  checkAdminForge: (id: string) =>
    request<AdminForge>(`/admin/providers/${enc(id)}/check`, { method: 'POST', body: {} }),
  deleteAdminForge: (id: string) => request<void>(`/admin/providers/${enc(id)}`, { method: 'DELETE' }),
  // --- the GitHub App of the whole server ---
  // A GitHub provider's App: the site's, under /admin/providers/{id}, or an organization's own, under
  // /admin/github/providers/{id} (in the console's scope). The first provider is `github`.
  adminGitHub: (id: string, org: boolean, signal?: AbortSignal) => request<AdminGitHub>(ghPath(id, org), { signal }),
  putAdminGitHub: (id: string, org: boolean, input: PutAdminGitHubInput) =>
    request<AdminGitHub>(ghPath(id, org), { method: 'PUT', body: input }),
  deleteAdminGitHub: (id: string, org: boolean) => request<void>(ghPath(id, org), { method: 'DELETE' }),
  // Makes a provider (an address, and optionally its App).
  createGitHubProvider: (org: boolean, input: CreateGitHubProviderInput) =>
    request<AdminGitHub>(org ? '/admin/github/providers' : '/admin/providers', {
      method: 'POST',
      body: org ? input : { type: 'github', ...input },
    }),
  // The organization's list: the site's providers, read only, and its own.
  orgGitHubProviders: (signal?: AbortSignal) => request<OrgGitHubProviders>('/admin/github/providers', { signal }),
  // Reads the App and its installations from GitHub again.
  checkAdminGitHub: (id: string, org: boolean) =>
    request<AdminGitHub>(`${ghPath(id, org)}/check`, { method: 'POST', body: {} }),
  // The manifest and the address the browser posts it to, to make the App on GitHub in one click.
  startGitHubManifest: (id: string, org: boolean, input: { organization?: string; name?: string }) =>
    request<GitHubManifestStart>(`${ghPath(id, org)}/manifest`, { method: 'POST', body: input }),
  // Saves the App GitHub made when saving it failed at the time (the redirect said `pending=1`).
  retryGitHubManifest: (id: string, org: boolean) =>
    request<AdminGitHub>(`${ghPath(id, org)}/manifest/retry`, { method: 'POST', body: {} }),
  putDailyLines: (input: { lang: string } & ({ text: string; format: LinesFormat } | { lines: DailyLine[] })) =>
    request<AdminDailyBody>('/admin/daily/lines', { method: 'PUT', body: input }),
  // How a text would be split into lines, author and source; nothing is kept.
  previewDailyLines: (input: { text: string; format: LinesFormat }) =>
    request<{ lines: DailyLine[] }>('/admin/daily/lines/preview', { method: 'POST', body: input }),
  // The lines kept for a language.
  dailyLines: (lang: string) => request<{ lines: DailyLine[] }>(`/admin/daily/lines?lang=${enc(lang)}`),
  deleteDailyLines: (lang: string) =>
    request<AdminDailyBody>(`/admin/daily/lines?lang=${enc(lang)}`, { method: 'DELETE' }),
}

// --- users and invites ----------------------------------------------------------

// Every person, read by walking the pages of 200: for the one place that must know them all (the usernames pasted to
// add to a group). The lists people read are paged by the server (`useUsersPage`).
export function useUsers(enabled = true) {
  return useQuery({
    queryKey: keys.users,
    queryFn: async ({ signal }) => {
      const users: User[] = []
      let cursor = ''
      for (let page = 0; page < 100; page++) {
        const r = await adminApi.users({ limit: 200, cursor: cursor || undefined }, signal)
        users.push(...r.users)
        if (!r.next) break
        cursor = r.next
      }
      return { users }
    },
    staleTime: 30_000,
    enabled,
  })
}

// One page of the people list, as the server cuts it for this search, filter, sort and page size.
export function useUsersPage(params: UsersParams) {
  return useQuery({
    queryKey: [...keys.users, 'page', JSON.stringify(params)],
    queryFn: ({ signal }) => adminApi.users(params, signal),
    staleTime: 10_000,
    placeholderData: (prev) => prev,
  })
}

// One page of an organization's memberships, as the server cuts it for this search, filter, sort and page size.
export function useOrgMembersPage(tenant: string, params: OrgMembersParams, enabled = true) {
  return useQuery({
    queryKey: [...keys.users, 'members', tenant, JSON.stringify(params)],
    queryFn: ({ signal }) => adminApi.orgMembers(tenant, params, signal),
    enabled,
    staleTime: 10_000,
    placeholderData: (prev) => prev,
  })
}

export function useUserRow(id: string, enabled = true) {
  return useQuery({
    queryKey: [...keys.users, 'one', id],
    queryFn: ({ signal }) => adminApi.user(id, signal),
    staleTime: 10_000,
    enabled,
  })
}

// A few users by (part of) a username or name, for a picker: the server does the
// filtering and the limit (disabled accounts never count), so the whole list of
// accounts is never loaded for it.
export const USER_SEARCH_LIMIT = 20
// `tenant` looks among the people of one organization only.
export function useUserSearch(q: string, enabled = true, tenant = '') {
  return useQuery({
    queryKey: keys.userSearch(q, tenant),
    queryFn: ({ signal }) =>
      adminApi.users({ q, limit: USER_SEARCH_LIMIT, enabled: true, ...(tenant ? { tenant } : {}) }, signal),
    staleTime: 15_000,
    enabled,
  })
}

export function useInvites(enabled = true) {
  return useQuery({
    queryKey: keys.invites,
    queryFn: ({ signal }) => adminApi.invites(signal),
    staleTime: 30_000,
    enabled,
  })
}

// --- administration ----------------------------------------------------------------

export const ADMIN_PAGE_SIZE = 50

// Every space on the server, a cursor page at a time; `q` is the name filter.
export type AdminSpacesFilter = Omit<AdminSpacesParams, 'q' | 'cursor' | 'limit'>
export function useAdminSpaces(q: string, enabled = true, filter: AdminSpacesFilter = {}) {
  return useInfiniteQuery({
    queryKey: keys.adminSpaceList(q, JSON.stringify(filter)),
    initialPageParam: '',
    queryFn: ({ pageParam, signal }) =>
      adminApi.adminSpaces(
        { ...filter, q: q || undefined, cursor: pageParam || undefined, limit: ADMIN_PAGE_SIZE },
        signal,
      ),
    getNextPageParam: (last) => last.next || undefined,
    enabled,
    staleTime: 15_000,
  })
}

// One page of the spaces' list, as the server cuts it for this search, filter, sort and page size.
export function useAdminSpacesPage(params: AdminSpacesParams) {
  return useQuery({
    queryKey: [...keys.adminSpaceList(params.q ?? '', JSON.stringify({ ...params, q: undefined })), 'page'],
    queryFn: ({ signal }) => adminApi.adminSpaces(params, signal),
    staleTime: 15_000,
    placeholderData: (prev) => prev,
  })
}

// People by usage, the most bytes first, a cursor page at a time.
export function useAdminUsage(params: { tenant: string; over: boolean; near?: boolean }, enabled = true) {
  return useInfiniteQuery({
    queryKey: keys.adminUsage(params.tenant, params.over, params.near ?? false),
    initialPageParam: '',
    queryFn: ({ pageParam, signal }) =>
      adminApi.usage(
        {
          tenant: params.tenant || undefined,
          over: params.over,
          near: params.near,
          cursor: pageParam || undefined,
          limit: ADMIN_PAGE_SIZE,
        },
        signal,
      ),
    getNextPageParam: (last) => last.next || undefined,
    enabled,
    staleTime: 10_000,
  })
}

// --- mail (3.3) ---

export function useMail(enabled = true) {
  return useQuery({
    queryKey: keys.adminMail,
    queryFn: ({ signal }) => adminApi.mail(signal),
    enabled,
    staleTime: 5_000,
  })
}
export function usePutMail() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (input: MailPatch) => adminApi.putMail(input),
    // Mail on or off changes what the sign-in page links to.
    onSuccess: (data) => {
      qc.setQueryData(keys.adminMail, data)
      void qc.invalidateQueries({ queryKey: keys.providers })
      void qc.invalidateQueries({ queryKey: keys.tenants })
    },
  })
}

// A tenant's own sender (3.6). The answers of a change are kept in the cache: what the organization's messages go by
// shows in the settings and the people's invitations too, so those are read again.
export function useTenantMail(tenant: string, enabled = true) {
  return useQuery({
    queryKey: keys.tenantMail(tenant),
    queryFn: ({ signal }) => adminApi.tenantMail(tenant, signal),
    enabled: enabled && tenant !== '',
    staleTime: 5_000,
  })
}
export function usePutTenantMail(tenant: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (input: TenantMailPatch) => adminApi.putTenantMail(tenant, input),
    onSuccess: (data) => {
      qc.setQueryData(keys.tenantMail(tenant), data)
      void qc.invalidateQueries({ queryKey: keys.secrets(tenant) })
    },
  })
}
export function useDeleteTenantMail(tenant: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: () => adminApi.deleteTenantMail(tenant),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: keys.tenantMail(tenant) })
      void qc.invalidateQueries({ queryKey: keys.secrets(tenant) })
    },
  })
}

// An organization's own captcha provider (3.6). A change is kept in the cache; the secrets list is read again.
export function useTenantCaptcha(tenant: string, enabled = true) {
  return useQuery({
    queryKey: keys.tenantCaptcha(tenant),
    queryFn: ({ signal }) => adminApi.tenantCaptcha(tenant, signal),
    enabled: enabled && tenant !== '',
    staleTime: 5_000,
  })
}
export function usePutTenantCaptcha(tenant: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (input: TenantCaptchaPatch) => adminApi.putTenantCaptcha(tenant, input),
    onSuccess: (data) => {
      qc.setQueryData(keys.tenantCaptcha(tenant), data)
      void qc.invalidateQueries({ queryKey: keys.secrets(tenant) })
    },
  })
}
export function useDeleteTenantCaptcha(tenant: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: () => adminApi.deleteTenantCaptcha(tenant),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: keys.tenantCaptcha(tenant) })
      void qc.invalidateQueries({ queryKey: keys.secrets(tenant) })
    },
  })
}

// --- tenants and layered settings (3.3) ---

// Whether tenants besides the default one may exist (features.tenancy), and how many there are (`count` of the list).
export function useTenancy(enabled = true): UseQueryResult<Tenancy> {
  const on = useQuery({
    queryKey: keys.siteSettings,
    queryFn: ({ signal }) => adminApi.siteSettings(signal),
    enabled,
    staleTime: 10_000,
    select: (d) => d.settings.find((x) => x.key === K.tenancy)?.site.value === true,
  })
  const count = useQuery({
    queryKey: keys.tenantCount,
    queryFn: ({ signal }) => adminApi.tenants({ limit: 1 }, signal).then((l) => l.count),
    enabled,
    staleTime: 15_000,
  })
  return useJoined(on, count, (enabledNow, tenants) => ({ enabled: enabledNow, tenants }))
}
export function useSetTenancy() {
  const write = useWriteSettings()
  return {
    ...write,
    mutate: (on: boolean, o?: Parameters<typeof write.mutate>[1]) => write.mutate([{ key: K.tenancy, value: on }], o),
  }
}
// Every tenant, the default one first; there are at most 1,000, so the pages are followed to the end.
// `fresh` asks again on mounting even when the list is cached: a dialog that offers tenants to pick must not miss a new one.
// `origin` asks the server for one kind only (?origin=), so the pages are the server's, not a filter of what was loaded.
export function useTenants(enabled = true, fresh = false, origin?: TenantOrigin) {
  return useQuery({
    queryKey: origin ? [...keys.tenants, origin] : keys.tenants,
    enabled,
    staleTime: 15_000,
    refetchOnMount: fresh ? 'always' : true,
    queryFn: async ({ signal }) => {
      const out: Tenant[] = []
      let cursor = ''
      do {
        const page = await adminApi.tenants({ cursor, limit: 200, origin }, signal)
        out.push(...page.items)
        cursor = page.next
      } while (cursor)
      return out
    },
  })
}
// A search among the tenants, the server's: the first `limit` whose name or slug holds `q` (the default one first, then by
// name). It is for a picker that must not hold every tenant; `next` says there are more than were asked for. The answer
// before stays on show while the next one comes.
export const TENANT_SEARCH_LIMIT = 20
// `client` is the site's own, for a search made inside a tenant's scope (the scope's client carries its header).
export function useTenantSearch(q: string, enabled: boolean, client?: QueryClient) {
  return useQuery(
    {
      queryKey: [...keys.tenants, 'search', q],
      enabled,
      staleTime: 15_000,
      placeholderData: keepPreviousData,
      queryFn: ({ signal }) => adminApi.tenants({ q, limit: TENANT_SEARCH_LIMIT }, signal),
    },
    client,
  )
}
// How many organizations the console's switcher offers before anything is typed.
export const SWITCHER_FILL_LIMIT = 8
// The first organizations by name (the default one first, as the server lists them), for the console's switcher of a
// site administrator: one request, with no text.
export function useFirstTenants(enabled: boolean, client?: QueryClient) {
  return useQuery(
    {
      queryKey: [...keys.tenants, 'first', SWITCHER_FILL_LIMIT],
      enabled,
      staleTime: 60_000,
      queryFn: ({ signal }) => adminApi.tenants({ limit: SWITCHER_FILL_LIMIT }, signal),
    },
    client,
  )
}
// Several tenants by id (the switcher's remembered ones), each the same read as useTenant.
export function useTenantsById(ids: readonly string[], client?: QueryClient) {
  return useQueries(
    {
      queries: ids.map((id) => ({
        queryKey: [...keys.tenants, 'one', id],
        queryFn: ({ signal }: { signal: AbortSignal }) => adminApi.tenant(id, signal),
        staleTime: 15_000,
      })),
    },
    client,
  )
}
// One tenant (its name, for a banner or a heading); under keys.tenants, so a rename reads it again.
export function useTenant(id: string | null) {
  return useQuery({
    queryKey: [...keys.tenants, 'one', id],
    queryFn: ({ signal }) => adminApi.tenant(id!, signal),
    enabled: id !== null,
    staleTime: 15_000,
  })
}

// A tenant's page: the tenant and its numbers in one call. Anything that changes the tenant reads it again (it sits
// under keys.tenants).
export function useTenantOverview(id: string, enabled = true) {
  return useQuery({
    enabled,
    queryKey: [...keys.tenants, 'overview', id],
    queryFn: ({ signal }) => adminApi.tenantOverview(id, signal),
    staleTime: 10_000,
  })
}
export function useCreateTenant() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (input: Parameters<typeof adminApi.createTenant>[0]) => adminApi.createTenant(input),
    onSuccess: () =>
      Promise.all([
        qc.invalidateQueries({ queryKey: keys.tenants }),
        qc.invalidateQueries({ queryKey: keys.tenantCount }),
      ]),
  })
}
export function useUpdateTenant() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ id, ...input }: { id: string } & Parameters<typeof adminApi.updateTenant>[1]) =>
      adminApi.updateTenant(id, input),
    onSuccess: () => qc.invalidateQueries({ queryKey: keys.tenants }),
  })
}
export function useDeleteTenant() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (id: string) => adminApi.deleteTenant(id),
    onSuccess: () =>
      Promise.all([
        qc.invalidateQueries({ queryKey: keys.tenants }),
        qc.invalidateQueries({ queryKey: keys.tenantCount }),
      ]),
  })
}
// --- plans ---

export function usePlans(enabled = true) {
  return useQuery({
    queryKey: keys.plans,
    queryFn: ({ signal }) => adminApi.plans(signal).then((r) => r.plans),
    enabled,
    staleTime: 10_000,
  })
}
// A plan's rules are the lowest source of every tenant that has it: the tenants' rules and the plan list are read again.
function plansChanged(qc: QueryClient) {
  return Promise.all([
    qc.invalidateQueries({ queryKey: keys.plans }),
    qc.invalidateQueries({ queryKey: ['admin', 'settings'] }),
    qc.invalidateQueries({ queryKey: keys.tenants }),
  ])
}
export function useCreatePlan() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (input: Parameters<typeof adminApi.createPlan>[0]) => adminApi.createPlan(input),
    onSuccess: () => plansChanged(qc),
  })
}
export function useUpdatePlan() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ slug, ...input }: { slug: string; confirm?: string } & PlanWrite) =>
      adminApi.updatePlan(slug, input),
    onSuccess: () => plansChanged(qc),
  })
}
export function useDeletePlan() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (slug: string) => adminApi.deletePlan(slug),
    onSuccess: () => plansChanged(qc),
  })
}
export function usePutTenantPlan() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ tenant, plan, confirm }: { tenant: string; plan: string | null; confirm?: string }) =>
      adminApi.putTenantPlan(tenant, plan, confirm),
    onSuccess: () => plansChanged(qc),
  })
}
export function useSiteSettings(enabled = true) {
  return useQuery({
    queryKey: keys.siteSettings,
    queryFn: ({ signal }) => adminApi.siteSettings(signal),
    enabled,
    staleTime: 10_000,
  })
}
export function useTenantSettings(tenant: string, enabled = true) {
  return useQuery({
    queryKey: keys.tenantSettings(tenant),
    queryFn: ({ signal }) => adminApi.tenantSettings(tenant, signal),
    enabled: enabled && tenant !== '',
    staleTime: 10_000,
  })
}
// A change at one layer can change what every other layer shows (a lock, a restriction), so all of them are read again.
// A value that was typed and is no value of its kind (a size that is no number): it is not sent, and the row says so.
export class UnsendableValueError extends Error {
  constructor() {
    super('the value is not one of its kind')
  }
}

// A limit or a lock on sharing changes which spaces are open, and what people may do in them: the lists, the list of
// the open ones, a space opened by its address and the Share data are read again, in the client of the organization the
// setting is for too (a site setting: in every one).
function sharingChanged(qc: QueryClient, tenant: string | undefined): Promise<void>[] {
  const org = tenant ? clientOfTenant(tenant) : undefined
  const clients = new Set([qc, mainClientOf(qc), ...(tenant ? (org ? [org] : []) : appClients())])
  return [...clients].flatMap((c) => [
    c.invalidateQueries({ queryKey: keys.spaces }),
    c.invalidateQueries({ queryKey: keys.openSpaces }),
    c.invalidateQueries({ queryKey: ['openedSpace'] }),
    c.invalidateQueries({
      predicate: (q) =>
        q.queryKey[0] === 'space' && ['sharing', 'members', 'pageSharing'].includes(String(q.queryKey[2])),
    }),
  ])
}

export function usePutSetting() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({
      tenant,
      key,
      ...input
    }: {
      tenant?: string
      key: string
      value?: unknown
      lower?: SettingLower | null
      siteLock?: boolean
      siteRule?: RuleWrite | null
      confirm?: string
      notify?: boolean
    }): Promise<{ affected?: number; warning?: { code: string; keys: string[]; message: string } }> => {
      // `undefined` is what a field says of a text that is no value (a key that is there with nothing in it).
      if (
        ('value' in input && input.value === undefined) ||
        (input.lower && 'max' in input.lower && input.lower.max === undefined)
      )
        return Promise.reject(new UnsendableValueError())
      return tenant ? adminApi.putTenantSetting(tenant, key, input) : adminApi.putSiteSetting(key, input)
    },
    onSuccess: (_answer, { tenant, key }) =>
      Promise.all([
        ...(key.startsWith('sharing.') ? sharingChanged(qc, tenant) : []),
        qc.invalidateQueries({ queryKey: ['admin', 'settings'] }),
        // A quota rule moves the totals the tenant shows, and what it is over.
        qc.invalidateQueries({ queryKey: keys.tenants }),
        qc.invalidateQueries({ queryKey: ['settings'] }),
        qc.invalidateQueries({ queryKey: keys.adminDaily }),
        qc.invalidateQueries({ queryKey: keys.tenantCount }),
        qc.invalidateQueries({ queryKey: keys.adminSecurity }),
        qc.invalidateQueries({ queryKey: keys.adminStorage }),
        // A new version of the terms starts the count of who agreed again.
        qc.invalidateQueries({ queryKey: ['admin', 'terms'] }),
      ]),
  })
}

// Who has agreed to the layer's current terms version. `site`: the site's own layer, asked as the personal home (the
// site console acts there whichever organization the tab is in). A tenant's: in the console's scope for a site
// administrator looking at one organization from across the site (`tenant`), else the one the request acts in (a
// tenant's scope, or the organization of its own administrator).
export type TermsLayerAsk = { site: true } | { site?: false; tenant?: string }
export function useTermsCounts(ask: TermsLayerAsk, enabled = true) {
  const tenant = ask.site ? '' : (ask.tenant ?? '')
  return useQuery({
    queryKey: ['admin', 'terms', ask.site ? 'site' : tenant],
    queryFn: ({ signal }) => {
      const read = () => adminApi.termsCounts(signal)
      if (ask.site) return runInTenant(HOME_TENANT, read, signal)
      return tenant ? runInScope(tenant, read, signal) : read()
    },
    enabled,
    staleTime: 10_000,
  })
}

// --- email domains --------------------------------------------------------------------------------

// A tenant's claimed email domains, by domain. The answers that make a code carry it: they are kept in the list until
// it is read again, so the records stay on the page that asked for them.
export function useTenantDomains(tenant: string) {
  return useQuery({
    queryKey: keys.tenantDomains(tenant),
    queryFn: ({ signal }) => adminApi.tenantDomains(tenant, signal),
    enabled: tenant !== '',
    staleTime: 10_000,
  })
}
// Puts one domain as the server answered it into the list (a new one in its place by key), keeping a code the list
// already showed unless the answer has one.
function putDomain(qc: QueryClient, tenant: string, d: TenantDomain) {
  qc.setQueryData<TenantDomainList>(keys.tenantDomains(tenant), (old) => {
    if (!old) return old
    const prev = old.domains.find((x) => x.domain === d.domain)
    const next =
      d.code === null && prev?.code && d.state === 'unverified' ? { ...d, code: prev.code, records: prev.records } : d
    const rest = old.domains.filter((x) => x.domain !== d.domain)
    return { ...old, domains: [...rest, next].sort((a, b) => (a.domain < b.domain ? -1 : a.domain > b.domain ? 1 : 0)) }
  })
}
export function useDomainChange(tenant: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (
      a:
        | { op: 'claim'; domain: string }
        | { op: 'verify' | 'code'; domain: string }
        | { op: 'delete'; domain: string; confirm?: string }
        | { op: 'restrict'; domain: string; restrictOrgs: boolean }
        | { op: 'route'; domain: string; provider: string | null }
        | { op: 'join'; domain: string; join: DomainJoinMode; confirm?: string },
    ): Promise<TenantDomain | null> => {
      switch (a.op) {
        case 'claim':
          return adminApi.claimDomain(tenant, a.domain)
        case 'verify':
          return adminApi.verifyDomain(tenant, a.domain)
        case 'code':
          return adminApi.newDomainCode(tenant, a.domain)
        case 'restrict':
          return adminApi.patchDomain(tenant, a.domain, { restrictOrgs: a.restrictOrgs })
        case 'route':
          return adminApi.patchDomain(tenant, a.domain, { provider: a.provider })
        case 'join':
          return adminApi.patchDomain(tenant, a.domain, { join: a.join, ...(a.confirm ? { confirm: a.confirm } : {}) })
        case 'delete':
          return adminApi.deleteDomain(tenant, a.domain, a.confirm).then(() => null)
      }
    },
    onSuccess: (d, a) => {
      // A route shows on the provider too (its domains).
      if (a.op === 'route') void qc.invalidateQueries({ queryKey: keys.tenantProviders(tenant) })
      // Turning join off, or removing the domain, cancels the requests that waited by it.
      if (a.op === 'join' || a.op === 'delete') void qc.invalidateQueries({ queryKey: keys.joinRequests(tenant) })
      if (d) putDomain(qc, tenant, d)
      else
        qc.setQueryData<TenantDomainList>(keys.tenantDomains(tenant), (old) =>
          old ? { ...old, domains: old.domains.filter((x) => x.domain !== a.domain) } : old,
        )
    },
    // A refused check may still have been recorded (another tenant holds the domain): the list is read again.
    onError: () => void qc.invalidateQueries({ queryKey: keys.tenantDomains(tenant) }),
  })
}

// The organization's own addresses (docs/api.md, "An organization's own address"), for the organization the console acts
// in: its own host names, and what the site gives it.
export function useTenantHosts(tenant: string) {
  return useQuery({
    queryKey: keys.tenantHosts(tenant),
    queryFn: ({ signal }) => adminApi.tenantHosts(signal),
    enabled: tenant !== '',
    staleTime: 10_000,
  })
}
// Puts one host as the server answered it into the list (a new one in its place, by name). The code that only the
// answer to an add has is not kept here: the page that asked keeps it for as long as it shows it.
function putHost(qc: QueryClient, tenant: string, h: TenantHost) {
  qc.setQueryData<TenantHostList>(keys.tenantHosts(tenant), (old) => {
    if (!old) return old
    const next: TenantHost = { ...h, code: null, records: null }
    const rest = old.hosts.filter((x) => x.host !== h.host)
    return { ...old, hosts: [...rest, next].sort((a, b) => (a.host < b.host ? -1 : a.host > b.host ? 1 : 0)) }
  })
}
export function useHostChange(tenant: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (a: { op: 'add' | 'check' | 'delete'; host: string }): Promise<TenantHost | null> => {
      switch (a.op) {
        case 'add':
          return adminApi.addHost(a.host)
        case 'check':
          return adminApi.checkHost(a.host)
        case 'delete':
          return adminApi.deleteHost(a.host).then(() => null)
      }
    },
    onSuccess: (h, a) => {
      if (h) putHost(qc, tenant, h)
      else
        qc.setQueryData<TenantHostList>(keys.tenantHosts(tenant), (old) =>
          old ? { ...old, hosts: old.hosts.filter((x) => x.host !== a.host) } : old,
        )
    },
    // A refused check may still have changed the host (another organization took it, the code ran out): read again.
    onError: () => void qc.invalidateQueries({ queryKey: keys.tenantHosts(tenant) }),
  })
}

// The organization's SCIM provisioning (docs/api.md, "SCIM 2.0"), for the organization the console acts in: whether it
// is on, the address to give the identity provider and its tokens. The secret of a token is only in the answer that
// makes it, which the page that asked keeps for as long as it shows it.
export function useScim(tenant: string) {
  return useQuery({
    queryKey: keys.scim(tenant),
    queryFn: ({ signal }) => adminApi.scim(signal),
    enabled: tenant !== '',
    staleTime: 10_000,
  })
}
export function useScimChange(tenant: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (a: { op: 'make'; name: string } | { op: 'revoke'; id: string }): Promise<CreatedScimToken | null> =>
      a.op === 'make' ? adminApi.makeScimToken(a.name) : adminApi.revokeScimToken(a.id).then(() => null),
    // Whatever happened, the list may have moved on (a token revoked elsewhere, the sixth refused).
    onSettled: () => qc.invalidateQueries({ queryKey: keys.scim(tenant) }),
  })
}

// The feedback list of the console's target, one state at a time, page after page. What a scope's console reads is
// kept by its own client, so the key needs no tenant.
export function useFeedbackList(to: FeedbackTo, state: FeedbackState) {
  return useInfiniteQuery({
    queryKey: [...keys.feedback, to, state],
    initialPageParam: '',
    queryFn: ({ pageParam, signal }) => adminApi.feedbackList({ to, state, cursor: pageParam || undefined }, signal),
    getNextPageParam: (last) => last.next ?? undefined,
    staleTime: 10_000,
  })
}
// The welcome template of the site (no tenant) or of one organization. It is under the settings' keys: a change of
// the setting reads it again.
export function useBuiltinWelcome() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: () => adminApi.useBuiltinWelcome(),
    // The template is a setting; the new space is the caller's and the site's.
    onSuccess: () =>
      Promise.all([
        qc.invalidateQueries({ queryKey: ['admin'] }),
        qc.invalidateQueries({ queryKey: keys.spaces }),
        qc.invalidateQueries({ queryKey: ['settings'] }),
      ]),
  })
}

export function useWelcome(tenant: string | undefined, enabled = true) {
  return useQuery({
    queryKey: ['admin', 'settings', 'welcome', tenant ?? ''],
    queryFn: ({ signal }) => adminApi.welcome(tenant, signal),
    enabled,
    staleTime: 10_000,
  })
}

export function useFeedbackItem(id: string) {
  return useQuery({
    queryKey: [...keys.feedback, 'item', id],
    queryFn: ({ signal }) => adminApi.feedback(id, signal),
    staleTime: 10_000,
  })
}
export function useCloseFeedback() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ id, reply }: { id: string; reply: string }) => adminApi.closeFeedback(id, reply),
    // Closing moves the item from one list to the other, and a 409 says someone else did: read both again either way.
    onSettled: () => qc.invalidateQueries({ queryKey: keys.feedback }),
  })
}
// The reports of the console's scope in one state, page after page.
export function useReports(state: ReportState, filter: { space?: string; person?: string } = {}) {
  return useInfiniteQuery({
    queryKey: [...keys.reports, 'list', state, filter.space ?? '', filter.person ?? ''],
    initialPageParam: '',
    queryFn: ({ pageParam, signal }) => adminApi.reports({ state, ...filter, cursor: pageParam || undefined }, signal),
    getNextPageParam: (last) => last.next ?? undefined,
    staleTime: 10_000,
  })
}
// How many open reports are overdue (100 stands for "100 or more").
export function useReportsOverdue(enabled: boolean) {
  return useQuery({
    queryKey: [...keys.reports, 'overdue'],
    queryFn: ({ signal }) => adminApi.reports({ limit: 1 }, signal).then((r) => r.overdue),
    enabled,
    staleTime: 60_000,
  })
}
export function useReport(id: string) {
  return useQuery({
    queryKey: [...keys.reports, 'item', id],
    queryFn: ({ signal }) => adminApi.report(id, signal),
    staleTime: 10_000,
  })
}
export function useReportChange() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ id, change }: { id: string; change: ReportChange }) => adminApi.changeReport(id, change),
    onSettled: () => qc.invalidateQueries({ queryKey: keys.reports }),
  })
}
export function useReportsClose() {
  const qc = useQueryClient()
  return useMutation({
    // `madeFor` (keepMadeFor): the dialog may look a name up between the press and this request.
    mutationFn: ({ madeFor, ...input }: ReportsClose & { madeFor: ReturnType<typeof keepMadeFor> }) =>
      madeFor(() => adminApi.closeReports(input)),
    // An action changes a space or a person too, which the console's other lists show.
    onSettled: () => qc.invalidateQueries({ queryKey: ['admin'] }),
  })
}
// The account with this username, letter case aside: of an organization's active members, or of the whole site. The
// server's search finds parts of names, so its pages are read until the whole one is there; null when there is none.
export async function findByUsername(username: string, organization: string | null): Promise<{ id: string } | null> {
  const want = username.trim().toLowerCase()
  // Every page is asked for the organization and the scope the search began in.
  const madeFor = keepMadeFor()
  let cursor: string | undefined
  for (let page = 0; page < 20; page++) {
    let next: string | null
    if (organization === null) {
      const r = await madeFor(() => adminApi.users({ q: want, limit: 200, cursor }))
      const u = r.users.find((x) => x.username.toLowerCase() === want)
      if (u) return { id: u.id }
      next = r.next
    } else {
      const r = await madeFor(() => adminApi.orgMembers(organization, { q: want, state: 'active', limit: 200, cursor }))
      const m = r.members.find((x) => x.username.toLowerCase() === want)
      if (m) return { id: m.userId }
      next = r.next
    }
    if (!next) return null
    cursor = next
  }
  return null
}
// The addresses of a copy of a public page (for a sandboxed frame) and of an image kept with a copy.
export const reportCopyUrl = (id: string, n: number, scope: string | null): string =>
  scopedUrl(`${API_BASE}/admin/reports/${enc(id)}/copies/${n}`, scope)
export const reportFileUrl = (id: string, n: number, m: number, scope: string | null): string =>
  scopedUrl(`${API_BASE}/admin/reports/${enc(id)}/copies/${n}/files/${m}`, scope)

// The address of a screenshot for an <img>: a request made by an address cannot carry the console's scope header, so in
// a tenant's scope the address names it (?scope=, which the server reads as the header).
export function feedbackScreenshotUrl(address: string, scope: string | null): string {
  return scopedUrl(address, scope)
}
function scopedUrl(address: string, scope: string | null): string {
  if (!scope) return address
  return `${address}${address.includes('?') ? '&' : '?'}${SCOPE_PARAM}=${encodeURIComponent(`tenant:${scope}`)}`
}

// A tenant's requests to join by domain (3.6 d5), newest first: the waiting ones, or every one, page after page.
export function useJoinRequests(tenant: string, all: boolean) {
  return useInfiniteQuery({
    queryKey: [...keys.joinRequests(tenant), all ? 'all' : 'pending'],
    initialPageParam: '',
    queryFn: ({ pageParam, signal }) =>
      adminApi.joinRequests(tenant, { state: all ? 'all' : 'pending', cursor: pageParam || undefined }, signal),
    getNextPageParam: (last) => last.next ?? undefined,
    enabled: tenant !== '',
    staleTime: 10_000,
  })
}
export function useJoinDecision(tenant: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ id, approve }: { id: string; approve: boolean }) =>
      approve ? adminApi.approveJoin(tenant, id) : adminApi.denyJoin(tenant, id),
    // An approval makes an account: the people's lists and counts move too.
    onSettled: () =>
      Promise.all([
        qc.invalidateQueries({ queryKey: keys.joinRequests(tenant) }),
        qc.invalidateQueries({ queryKey: ['users'] }),
        qc.invalidateQueries({ queryKey: keys.tenants }),
      ]),
  })
}

// The site's list of every tenant's claims, page after page, and the transfer of a verified domain.
export function useSiteDomains() {
  return useInfiniteQuery({
    queryKey: keys.siteDomains,
    initialPageParam: '',
    queryFn: ({ pageParam, signal }) => adminApi.siteDomains({ cursor: pageParam || undefined, limit: 100 }, signal),
    getNextPageParam: (last) => last.next ?? undefined,
    staleTime: 10_000,
  })
}
export function useAssignDomain() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ domain, tenant }: { domain: string; tenant: string }) => adminApi.assignDomain(domain, tenant),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['admin', 'domains'] }),
  })
}

// --- secrets ----------------------------------------------------------------------------------

// The secrets the scope may hold, each as set or not and when it changed; never a value. The site's, or one tenant's.
export function useSecrets(tenant?: string, enabled = true) {
  return useQuery({
    queryKey: keys.secrets(tenant ?? ''),
    queryFn: ({ signal }) => adminApi.secrets(tenant, signal).then((r) => r.secrets),
    enabled,
    staleTime: 10_000,
  })
}
// Replaces a secret, or clears it (no value). The answer is the list.
export function useChangeSecret(tenant?: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ name, value }: { name: string; value: string | null }) =>
      value === null ? adminApi.deleteSecret(tenant, name) : adminApi.putSecret(tenant, name, value),
    onSuccess: (r) => {
      qc.setQueryData(keys.secrets(tenant ?? ''), r.secrets)
      // The mail password and the captcha's secret also show on their own pages.
      void qc.invalidateQueries({ queryKey: keys.adminMail })
      void qc.invalidateQueries({ queryKey: keys.adminSecurity })
    },
  })
}

// What a change of a setting can change on the pages: the settings themselves, what is derived from them, the tenants'
// totals, and what the spaces show.
function settingsChanged(qc: QueryClient) {
  return Promise.all([
    qc.invalidateQueries({ queryKey: ['admin', 'settings'] }),
    qc.invalidateQueries({ queryKey: keys.adminSecurity }),
    qc.invalidateQueries({ queryKey: keys.adminStorage }),
    qc.invalidateQueries({ queryKey: keys.adminDaily }),
    qc.invalidateQueries({ queryKey: keys.tenants }),
    qc.invalidateQueries({ queryKey: keys.tenantCount }),
    qc.invalidateQueries({ queryKey: keys.adminSpaces }),
    qc.invalidateQueries({ queryKey: keys.spaces }),
    qc.invalidateQueries({ queryKey: keys.adminStatus }),
    qc.invalidateQueries({ queryKey: ['settings'] }),
    qc.invalidateQueries({ queryKey: ['admin', 'audit'] }),
    qc.invalidateQueries({
      predicate: (q) => q.queryKey[0] === 'space' && String(q.queryKey[2]).startsWith('daily'),
    }),
  ])
}

// Which key a refusal was about, so a page can show it where the person is looking.
const failedAt = new WeakMap<object, string>()
export const CREDENTIALS = 'captcha.credentials'
export const failedKey = (e: unknown): string | undefined =>
  typeof e === 'object' && e !== null ? failedAt.get(e) : undefined

// One step of a write: a setting, the storage rules, or (on the security page) the captcha's credentials.
export type SecurityStep = StorageStep | { credentials: CaptchaCredentials }
const isCredentials = (s: SecurityStep): s is { credentials: CaptchaCredentials } => 'credentials' in s

// The key a refusal of the storage rules names.
const refusedKey = (e: unknown): string | undefined => {
  const key = e instanceof ApiError ? (e.body as { key?: unknown } | undefined)?.key : undefined
  return typeof key === 'string' ? key : undefined
}

// The steps, one after the other: the first one the server refuses stops the rest, and its error is the answer. What
// was written before it stays written. Whatever happens, the pages read again.
// Every step is made for the organization (and the console's scope) the write was made for (keepMadeFor).
export async function writeSettingSteps(steps: SecurityStep[]): Promise<void> {
  const madeFor = keepMadeFor()
  for (const step of steps) {
    try {
      if (isCredentials(step)) await madeFor(() => adminApi.putSecurity(step.credentials))
      else if ('rules' in step) await madeFor(() => adminApi.putStorageRules(step.rules))
      else await madeFor(() => adminApi.putSiteSetting(step.key, { value: step.value }))
    } catch (e) {
      const key = isCredentials(step) ? CREDENTIALS : 'rules' in step ? refusedKey(e) : step.key
      if (typeof e === 'object' && e !== null && key) failedAt.set(e, key)
      throw e
    }
  }
}

export function useWriteSettings() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: writeSettingSteps,
    onSettled: () => settingsChanged(qc),
  })
}

// Two queries as one: ready when both are, failing when either fails.
function useJoined<A, B, R>(a: UseQueryResult<A>, b: UseQueryResult<B>, make: (a: A, b: B) => R): UseQueryResult<R> {
  const data = useMemo(
    () => (a.data !== undefined && b.data !== undefined ? make(a.data, b.data) : undefined),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `make` is a function of the two answers only
    [a.data, b.data],
  )
  const lead = a.isError ? a : b.isError ? b : a.isPending ? a : b.isPending ? b : a
  return {
    ...lead,
    data,
    refetch: () => Promise.all([a.refetch(), b.refetch()]).then(() => lead),
  } as unknown as UseQueryResult<R>
}

// The administration's home: one call, shaped by the scope and the keys. Fresh for 30 seconds and read again every minute
// while the page is visible (the server keeps the site's sums for a minute).
export function useAdminDashboard() {
  return useQuery({
    queryKey: keys.adminDashboard,
    queryFn: ({ signal }) => adminApi.dashboard(signal),
    staleTime: 30_000,
    refetchInterval: 60_000,
    refetchIntervalInBackground: false,
  })
}

export function useAdminStatus(enabled = true, staleTime = 5_000) {
  return useQuery({
    queryKey: keys.adminStatus,
    queryFn: ({ signal }) => adminApi.adminStatus(signal),
    enabled,
    staleTime,
  })
}

// The queues and the work of the server, read again every ten seconds while the page is visible. A server from before it
// answers 404: that is no error, there is nothing to show.
export function useServerWork() {
  return useQuery({
    queryKey: keys.serverWork,
    queryFn: ({ signal }) =>
      adminApi.serverWork(signal).catch((e: unknown) => {
        if (e instanceof ApiError && e.status === 404) return null
        throw e
      }),
    staleTime: 5_000,
    // Nor is it asked again of a server that says this person may not see it.
    refetchInterval: (q) =>
      q.state.data === null || (q.state.error instanceof ApiError && [401, 403].includes(q.state.error.status))
        ? false
        : 10_000,
    refetchIntervalInBackground: false,
  })
}

// What an administrator does to a space changes the administration's list, and
// what the members see of it (the space list: a marker, a new owner, gone).
function useAdminSpaceChanged() {
  const qc = useQueryClient()
  return (space: string) =>
    Promise.all([
      qc.invalidateQueries({ queryKey: keys.adminSpaces }),
      qc.invalidateQueries({ queryKey: keys.spaces }),
      qc.invalidateQueries({ queryKey: keys.members(space) }),
      qc.invalidateQueries({ queryKey: keys.adminStatus }),
    ])
}

// Measuring answers with the one space's numbers: they are put into the cached
// pages, so the table does not reload to show them.
export function useResizeSpace() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (id: string) => adminApi.adminResizeSpace(id),
    onSuccess: (size, id) => {
      const patch = (list: AdminSpaceList) => ({
        ...list,
        items: list.items.map((s) => (s.id === id ? { ...s, ...size } : s)),
      })
      // The lists are read as infinite queries (the daily text's picker) or as one page (the table).
      qc.setQueriesData<{ pages: AdminSpaceList[]; pageParams: unknown[] } | AdminSpaceList>(
        { queryKey: keys.adminSpaces },
        (prev) => {
          if (!prev || typeof prev !== 'object') return prev
          if ('pages' in prev) return { ...prev, pages: prev.pages.map(patch) }
          return 'items' in prev && Array.isArray(prev.items) ? patch(prev) : prev
        },
      )
    },
  })
}
export function useTransferSpace() {
  const changed = useAdminSpaceChanged()
  return useMutation({
    mutationFn: ({ id, userId }: { id: string; userId: string }) => adminApi.adminTransferSpace(id, userId),
    onSuccess: (_r, { id }) => changed(id),
  })
}
export function useTakeOverSpace() {
  const changed = useAdminSpaceChanged()
  return useMutation({
    mutationFn: ({ id, reason }: { id: string; reason: string }) => adminApi.adminTakeOverSpace(id, reason),
    onSuccess: (_r, { id }) => changed(id),
  })
}
export function useSetSpaceDisabled() {
  const changed = useAdminSpaceChanged()
  return useMutation({
    mutationFn: ({ id, disabled }: { id: string; disabled: boolean }) =>
      disabled ? adminApi.adminDisableSpace(id) : adminApi.adminEnableSpace(id),
    onSuccess: (_r, { id }) => changed(id),
  })
}
// What public sites sent. The keys are under the spaces' lists, so a takedown, which reads them again, reads these too.
// Who uses the site, in numbers (docs/api.md, "Usage overview").
export function useUsageClients(period: UsagePeriod) {
  return useQuery({
    queryKey: ['admin', 'usage', period],
    queryFn: ({ signal }) => adminApi.usageClients(period, signal),
    staleTime: 30_000,
    placeholderData: keepPreviousData,
  })
}
export interface UsageVersionsParams {
  // Left out: the platform with the most people now.
  client?: string
  // Both or neither: left out, the last 30 days.
  from?: string
  to?: string
}
export function useUsageVersions(params: UsageVersionsParams) {
  return useQuery({
    queryKey: ['admin', 'usage', 'versions', params],
    queryFn: ({ signal }) => adminApi.usageVersions(params, signal),
    staleTime: 30_000,
    placeholderData: keepPreviousData,
  })
}
export const trafficKey = (params: TrafficParams) => [...keys.adminSpaces, 'traffic', params] as const
export function usePublishingTraffic(params: TrafficParams) {
  return useQuery({
    queryKey: trafficKey(params),
    queryFn: ({ signal }) => adminApi.publishingTraffic(params, signal),
    staleTime: 30_000,
    placeholderData: keepPreviousData,
  })
}
export function usePublishingSiteTraffic(space: string) {
  return useQuery({
    queryKey: [...keys.adminSpaces, 'traffic', 'site', space],
    queryFn: ({ signal }) => adminApi.publishingSiteTraffic(space, signal),
    staleTime: 30_000,
    enabled: space !== '',
    // The drawer offers to try again; a site that is not there is not asked for twice.
    retry: false,
  })
}
// Takes a space's publishing down (with the reason its owners read), or lifts that.
export function useSetPublishingTakedown() {
  const changed = useAdminSpaceChanged()
  return useMutation({
    mutationFn: ({ id, reason }: { id: string; reason: string | null }) =>
      reason === null ? adminApi.adminLiftTakedown(id) : adminApi.adminTakedown(id, reason),
    onSuccess: (_r, { id }) => changed(id),
  })
}
export function useDeleteSpace() {
  const changed = useAdminSpaceChanged()
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ id, reason }: { id: string; reason?: string }) => adminApi.adminDeleteSpace(id, reason),
    onSuccess: (_r, { id }) => {
      qc.removeQueries({ queryKey: keys.space(id) })
      // The space is in the recycle bin now, and the storage numbers moved with it.
      void qc.invalidateQueries({ queryKey: ['admin', 'recycle'] })
      void qc.invalidateQueries({ queryKey: keys.adminStorage })
      return changed(id)
    },
  })
}

// --- groups --------------------------------------------------------------------------

// Every group, a cursor page at a time; `q` is the name filter, `source` local or synced.
export function useAdminGroups(q: string, source: GroupSource | '', enabled = true) {
  return useInfiniteQuery({
    queryKey: keys.adminGroupList(q, source),
    initialPageParam: '',
    queryFn: ({ pageParam, signal }) =>
      adminApi.adminGroups(
        { q: q || undefined, source, cursor: pageParam || undefined, limit: ADMIN_PAGE_SIZE },
        signal,
      ),
    getNextPageParam: (last) => last.next || undefined,
    enabled,
    staleTime: 15_000,
  })
}

// The synced groups whose names contain `q`, for the mapping of a sign-in provider: the first 200 by name (the
// tenant has at most 10,000 groups, so the picker searches rather than loading them all).
export function useSyncedGroups(q = '', enabled = true) {
  return useQuery({
    queryKey: keys.adminGroupList(q, 'synced-all'),
    queryFn: ({ signal }) => adminApi.adminGroups({ q: q || undefined, source: 'synced', limit: 200 }, signal),
    enabled,
    staleTime: 15_000,
    placeholderData: (prev) => prev,
  })
}

export function useGroupPeople(id: string, q: string, enabled = true) {
  return useInfiniteQuery({
    queryKey: keys.adminGroupPeople(id, q),
    initialPageParam: '',
    queryFn: ({ pageParam, signal }) =>
      adminApi.groupPeople(id, { q: q || undefined, cursor: pageParam || undefined, limit: ADMIN_PAGE_SIZE }, signal),
    getNextPageParam: (last) => last.next || undefined,
    enabled,
    staleTime: 10_000,
  })
}

export function useGroupSpaces(id: string, enabled = true) {
  return useInfiniteQuery({
    queryKey: keys.adminGroupSpaces(id),
    initialPageParam: '',
    queryFn: ({ pageParam, signal }) =>
      adminApi.groupSpaces(id, { cursor: pageParam || undefined, limit: ADMIN_PAGE_SIZE }, signal),
    getNextPageParam: (last) => last.next || undefined,
    enabled,
    staleTime: 10_000,
  })
}

// What changes a group changes the lists of groups, and what the members of
// spaces see of them, and a person's own groups.
function useGroupsChanged() {
  const qc = useQueryClient()
  return () =>
    Promise.all([
      qc.invalidateQueries({ queryKey: keys.adminGroups }),
      // A role may be held through a group: the places the console may act in follow its people.
      qc.invalidateQueries({ queryKey: keys.consoleScopes }),
      qc.invalidateQueries({ queryKey: keys.account }),
      qc.invalidateQueries({ queryKey: keys.spaces }),
      qc.invalidateQueries({ predicate: (q) => q.queryKey[0] === 'space' && q.queryKey[2] === 'members' }),
    ])
}
export function useCreateGroup() {
  const changed = useGroupsChanged()
  return useMutation({
    mutationFn: (input: { name: string; description?: string; source: GroupSource }) => adminApi.createGroup(input),
    onSuccess: changed,
  })
}
export function useUpdateGroup() {
  const changed = useGroupsChanged()
  return useMutation({
    mutationFn: ({ id, ...input }: { id: string; name?: string; description?: string }) =>
      adminApi.updateGroup(id, input),
    onSuccess: changed,
  })
}
export function useDeleteGroup() {
  const changed = useGroupsChanged()
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ id, force }: { id: string; force: boolean }) => adminApi.deleteGroup(id, force),
    // The providers' mappings lose their entries with the group.
    onSuccess: () => Promise.all([changed(), qc.invalidateQueries({ queryKey: keys.adminProviders })]),
  })
}
export function useAddGroupPeople() {
  const changed = useGroupsChanged()
  return useMutation({
    mutationFn: ({ id, userIds }: { id: string; userIds: string[] }) => adminApi.addGroupPeople(id, userIds),
    onSuccess: changed,
  })
}
export function useRemoveGroupPerson() {
  const changed = useGroupsChanged()
  return useMutation({
    mutationFn: ({ id, userId }: { id: string; userId: string }) => adminApi.removeGroupPerson(id, userId),
    onSuccess: changed,
  })
}
export function useSetGroupAdmin() {
  const changed = useGroupsChanged()
  return useMutation({
    mutationFn: ({ id, userId, admin }: { id: string; userId: string; admin: boolean }) =>
      adminApi.setGroupAdmin(id, userId, admin),
    onSuccess: changed,
  })
}

// --- the daily text of the whole server ----------------------------------------------

// The interfaces, providers and lines with the default, the languages and what spaces may do (daily.*).
export function useAdminDaily(enabled = true): UseQueryResult<AdminDaily> {
  const body = useQuery({
    queryKey: keys.adminDaily,
    queryFn: ({ signal }) => adminApi.daily(signal),
    enabled,
    staleTime: 15_000,
  })
  const settings = useSiteSettings(enabled)
  return useJoined(body, settings, (b, s) => dailyOf(s.settings, b))
}

// Every write answers with the settings as they are now, which replace the cached ones.
function useDailyWrite<V>(write: (v: V) => Promise<AdminDailyBody | TenantDaily>, tenant?: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: write,
    onSuccess: (data) => {
      qc.setQueryData(tenant ? keys.tenantDaily(tenant) : keys.adminDaily, data)
      // What spaces may choose from, and what they show, comes from these.
      void qc.invalidateQueries({
        predicate: (q) => q.queryKey[0] === 'space' && String(q.queryKey[2]).startsWith('daily'),
      })
    },
  })
}
// The interface hooks work on the site's, or on one organization's own when given its id (3.6).
export const useSaveDailyApi = (tenant?: string) =>
  useDailyWrite(
    (api: Omit<DailyApi, 'note'>) => (tenant ? adminApi.putTenantDailyApi(tenant, api) : adminApi.putDailyApi(api)),
    tenant,
  )
export const useSaveDailyProvider = (tenant?: string) =>
  useDailyWrite(
    ({
      id,
      ...input
    }: {
      id: string
      enabled: boolean
      refresh?: DailyProvider['refresh']
      minutes?: number
      rps?: number
      skipNew?: boolean
    }) => (tenant ? adminApi.putTenantDailyProvider(tenant, id, input) : adminApi.putDailyProvider(id, input)),
    tenant,
  )
export const useDeleteDailyApi = (tenant?: string) =>
  useDailyWrite(
    (id: string) => (tenant ? adminApi.deleteTenantDailyApi(tenant, id) : adminApi.deleteDailyApi(id)),
    tenant,
  )
export const useSaveDailyLines = () =>
  useDailyWrite((input: Parameters<typeof adminApi.putDailyLines>[0]) => adminApi.putDailyLines(input))
export const useDeleteDailyLines = () => useDailyWrite((lang: string) => adminApi.deleteDailyLines(lang))
export function useTryDailyApi(tenant?: string) {
  return useMutation({
    mutationFn: ({ api, lang, date }: { api: Omit<DailyApi, 'note'>; lang: string; date: string }) =>
      tenant ? adminApi.tryTenantDailyApi(tenant, api, lang, date) : adminApi.tryDailyApi(api, lang, date),
  })
}

// An organization's own interfaces, and whose its people get (3.6).
export function useTenantDaily(tenant: string, enabled = true): UseQueryResult<TenantDaily> {
  return useQuery({
    queryKey: keys.tenantDaily(tenant),
    queryFn: ({ signal }) => adminApi.tenantDaily(tenant, signal),
    enabled,
    staleTime: 15_000,
  })
}

// --- security ----------------------------------------------------------------------------

// The sign-in policy (its settings) with what the server derives from it.
export function useSecuritySettings(enabled = true): UseQueryResult<SecuritySettings> {
  const body = useQuery({
    queryKey: keys.adminSecurity,
    queryFn: ({ signal }) => adminApi.security(signal),
    enabled,
    staleTime: 15_000,
  })
  const settings = useSiteSettings(enabled)
  return useJoined(body, settings, (b, s) => securityOf(s.settings, b))
}

// The templates do not change while the server runs.
export function useProviderTemplates(enabled = true) {
  return useQuery({
    queryKey: keys.providerTemplates,
    queryFn: ({ signal }) => adminApi.providerTemplates(signal),
    staleTime: Infinity,
    enabled,
  })
}

export function useAuthProviders() {
  return useQuery({
    queryKey: keys.adminProviders,
    queryFn: ({ signal }) => adminApi.authProviders(signal),
    staleTime: 15_000,
  })
}

// A tenant's own sign-in providers (3.6 d3); off (no request) while `enabled` is false: the feature is off.
export function useTenantProviders(tenant: string, enabled = true) {
  return useQuery({
    queryKey: keys.tenantProviders(tenant),
    queryFn: ({ signal }) => adminApi.tenantProviders(tenant, signal),
    staleTime: 15_000,
    enabled: enabled && tenant !== '',
  })
}

export const AUDIT_PAGE_SIZE = 50
// The audit log, newest first, a cursor page at a time, narrowed by the filters.
export function useAuditLog(filters: AuditFilters) {
  return useInfiniteQuery({
    queryKey: keys.adminAudit(auditQuery(filters).toString()),
    initialPageParam: '',
    queryFn: ({ pageParam, signal }) =>
      adminApi.audit({ ...filters, cursor: pageParam || undefined, limit: AUDIT_PAGE_SIZE }, signal),
    getNextPageParam: (last) => last.next || undefined,
    staleTime: 5_000,
  })
}

// The registry of the audit log's kinds and categories: what the filters offer.
export function useAuditKinds() {
  return useQuery({
    queryKey: keys.adminAuditKinds,
    queryFn: ({ signal }) => adminApi.auditKinds(signal),
    staleTime: 30_000,
  })
}

export const ipPlacesKey = ['admin', 'ipPlaces'] as const

// The state is read again while the server fetches, and not otherwise.
export function useIpPlaces() {
  return useQuery({
    queryKey: ipPlacesKey,
    queryFn: ({ signal }) => adminApi.ipPlaces(signal),
    refetchInterval: (q) => (q.state.data?.running ? 2000 : false),
    staleTime: 5_000,
  })
}

export function useUpdateIpPlaces() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: () => adminApi.updateIpPlaces(),
    onSuccess: (state) => qc.setQueryData(ipPlacesKey, state),
    // Somebody else's fetch (409 busy): the state says so.
    onError: () => void qc.invalidateQueries({ queryKey: ipPlacesKey }),
  })
}

export function useSaveIpPlaces() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (input: IpPlacesInput) => adminApi.saveIpPlaces(input),
    onSuccess: (state) => {
      qc.setQueryData(ipPlacesKey, state)
      // The secrets are also listed with the site's others.
      void qc.invalidateQueries({ queryKey: keys.secrets('') })
    },
    // What was typed holds a secret: it is not kept once the page goes.
    gcTime: 0,
  })
}

// Asks the online source once with what is on the page; nothing is stored.
export function useTestIpPlaces() {
  return useMutation({
    mutationFn: (input: IpPlacesInput) => adminApi.testIpPlaces(input),
    retry: false,
    gcTime: 0,
  })
}

// A mutation, never a query: nothing asks the provider by itself (no retry, no reading again on focus).
export function useIpDetails() {
  return useMutation({ mutationFn: (id: string) => adminApi.ipDetails(id), retry: false })
}

// How many rows a purge of this category and date would delete: asked again when either changes, never cached.
export function useAuditPurgeCount(input: AuditPurgeInput, enabled: boolean) {
  return useQuery({
    queryKey: ['admin', 'audit-purge-count', input.category ?? 'all', input.before ?? ''],
    queryFn: ({ signal }) => adminApi.countAuditPurge(input, signal),
    enabled,
    gcTime: 0,
    staleTime: 0,
  })
}

// Starts the purge, which runs as a job: the caller follows `job.id` with useJob and calls useAuditPurged when it ends.
export function usePurgeAudit() {
  return useMutation({ mutationFn: (input: AuditPurgeInput) => adminApi.purgeAudit(input) })
}

// Reads the log and its registry again once a purge has ended.
export function useAuditPurged() {
  const qc = useQueryClient()
  return () => qc.invalidateQueries({ queryKey: ['admin', 'audit'] })
}

// The query of a set of filters, in a fixed order, without what is empty: the same string for the same view.
export function auditQuery(f: Partial<AuditFilters>): URLSearchParams {
  const q = new URLSearchParams()
  if (f.category?.length) q.set('category', f.category.join(','))
  for (const k of ['kind', 'user', 'actor', 'capacity', 'from', 'to', 'tenant'] as const) if (f[k]) q.set(k, f[k])
  if (f.sensitive) q.set('sensitive', '1')
  return q
}

// --- machine access ------------------------------------------------------------------

// Whether API tokens and MCP are on for the site (features.tokens, features.mcp); a tenant may switch them off for itself.
export function useMachineAccess(enabled = true) {
  return useQuery({
    queryKey: keys.siteSettings,
    queryFn: ({ signal }) => adminApi.siteSettings(signal),
    enabled,
    staleTime: 10_000,
    select: (d) => machineOf(d.settings),
  })
}

export const ADMIN_TOKENS_PAGE = 50

// Every person's tokens, a cursor page at a time.
export function useAdminTokens(enabled = true) {
  return useInfiniteQuery({
    queryKey: keys.adminTokens,
    initialPageParam: '',
    queryFn: ({ pageParam, signal }) =>
      adminApi.adminTokens({ cursor: pageParam || undefined, limit: ADMIN_TOKENS_PAGE }, signal),
    getNextPageParam: (last) => last.next || undefined,
    enabled,
    staleTime: 15_000,
  })
}

// Every person's OAuth grants, a cursor page at a time.
export function useAdminGrants(enabled = true) {
  return useInfiniteQuery({
    queryKey: keys.adminGrants,
    initialPageParam: '',
    queryFn: ({ pageParam, signal }) =>
      adminApi.adminGrants({ cursor: pageParam || undefined, limit: ADMIN_TOKENS_PAGE }, signal),
    getNextPageParam: (last) => last.next || undefined,
    enabled,
    staleTime: 15_000,
  })
}

// --- the hosts of GitLab and Gitea ---------------------------------------------------

// Every provider the server has, with its counts; the cards of the hosts are made from it.
export function useAdminConnectionProviders(enabled = true) {
  return useQuery({
    queryKey: keys.adminConnectionList,
    queryFn: ({ signal }) => adminApi.adminConnectionProviders(signal),
    enabled,
    staleTime: 15_000,
  })
}

export function useAdminForge(id: string, enabled = true) {
  return useQuery({
    queryKey: keys.adminForge(id),
    queryFn: ({ signal }) => adminApi.adminForge(id, signal),
    enabled,
    staleTime: 15_000,
  })
}

// What an administrator changes about a host changes what everyone is offered.
function useForgeChanged() {
  const qc = useQueryClient()
  return () =>
    Promise.all([
      qc.invalidateQueries({ queryKey: keys.adminConnectionList }),
      qc.invalidateQueries({ queryKey: ['admin', 'connections'] }),
      qc.invalidateQueries({ queryKey: keys.connections }),
    ])
}

export function useCreateAdminForge() {
  const changed = useForgeChanged()
  return useMutation({
    mutationFn: (input: CreateAdminForgeInput) => adminApi.createAdminForge(input),
    onSuccess: () => changed(),
  })
}

export function usePatchAdminForge(id: string) {
  const changed = useForgeChanged()
  return useMutation({
    mutationFn: (input: PatchAdminForgeInput) => adminApi.patchAdminForge(id, input),
    onSuccess: () => changed(),
  })
}

export function useCheckAdminForge(id: string) {
  const changed = useForgeChanged()
  return useMutation({ mutationFn: () => adminApi.checkAdminForge(id), onSuccess: () => changed() })
}

export function useDeleteAdminForge(id: string) {
  const changed = useForgeChanged()
  return useMutation({ mutationFn: () => adminApi.deleteAdminForge(id), onSuccess: () => changed() })
}

// --- the GitHub App ----------------------------------------------------------------

export function useAdminGitHub(of: GitHubOf = {}, enabled = true) {
  const id = of.id ?? 'github'
  return useQuery({
    queryKey: [...keys.adminGitHub, of.org ? 'org' : 'site', id],
    queryFn: ({ signal }) => adminApi.adminGitHub(id, !!of.org, signal),
    enabled,
    staleTime: 15_000,
  })
}

// What an administrator changes about the App changes what everyone is offered.
function useGitHubChanged() {
  const qc = useQueryClient()
  return () =>
    Promise.all([
      qc.invalidateQueries({ queryKey: keys.adminGitHub }),
      qc.invalidateQueries({ queryKey: keys.adminConnectionList }),
      qc.invalidateQueries({ queryKey: keys.orgGitHubProviders }),
      qc.invalidateQueries({ queryKey: keys.connections }),
    ])
}

// Which GitHub provider a hook is for: its id (`github`, the first, unless it says) and whether it is the
// organization's own (the console's scope) rather than the site's.
export interface GitHubOf {
  id?: string
  org?: boolean
}

export function useSaveAdminGitHub(of: GitHubOf = {}) {
  const changed = useGitHubChanged()
  return useMutation({
    mutationFn: (input: PutAdminGitHubInput) => adminApi.putAdminGitHub(of.id ?? 'github', !!of.org, input),
    onSuccess: () => changed(),
  })
}

export function useCheckAdminGitHub(of: GitHubOf = {}) {
  const changed = useGitHubChanged()
  return useMutation({
    mutationFn: () => adminApi.checkAdminGitHub(of.id ?? 'github', !!of.org),
    onSuccess: () => changed(),
  })
}

export function useStartGitHubManifest(of: GitHubOf = {}) {
  return useMutation({
    mutationFn: (input: { organization?: string; name?: string }) =>
      adminApi.startGitHubManifest(of.id ?? 'github', !!of.org, input),
  })
}

export function useRetryGitHubManifest(of: GitHubOf = {}) {
  const changed = useGitHubChanged()
  return useMutation({
    mutationFn: () => adminApi.retryGitHubManifest(of.id ?? 'github', !!of.org),
    onSuccess: () => changed(),
  })
}

export function useDeleteAdminGitHub(of: GitHubOf = {}) {
  const changed = useGitHubChanged()
  return useMutation({
    mutationFn: () => adminApi.deleteAdminGitHub(of.id ?? 'github', !!of.org),
    onSuccess: () => changed(),
  })
}

export function useCreateGitHubProvider(org = false) {
  const changed = useGitHubChanged()
  return useMutation({
    mutationFn: (input: CreateGitHubProviderInput) => adminApi.createGitHubProvider(org, input),
    onSuccess: () => changed(),
  })
}

// An organization's GitHub providers: the site's (read only) and its own.
export function useOrgGitHubProviders(enabled = true) {
  return useQuery({
    queryKey: keys.orgGitHubProviders,
    queryFn: ({ signal }) => adminApi.orgGitHubProviders(signal),
    enabled,
    staleTime: 15_000,
  })
}

// --- server storage (docs/api.md, "Server storage") ---

// Asked only while there is something to show (`params`), and afresh each time: what a change does is only true now.
export function useStoragePreview(params: StoragePreviewParams | null) {
  return useQuery({
    queryKey: [...keys.adminStorage, 'preview', JSON.stringify(params)],
    queryFn: async ({ signal }) => (await adminApi.storagePreview(params!, signal)).preview,
    enabled: params !== null,
    staleTime: 0,
    gcTime: 0,
  })
}

// What is measured and derived (the summary, what the requirement asks of spaces); a tenant administrator reads it too.
export function useAdminStorage(enabled = true) {
  return useQuery({
    queryKey: keys.adminStorage,
    queryFn: ({ signal }) => adminApi.adminStorage(signal),
    enabled,
    staleTime: 10_000,
  })
}
// The policy of the site (storage.*, cache.*) with what is derived: site administrators only.
export function useStoragePolicy(enabled = true): UseQueryResult<AdminStorage> {
  const body = useAdminStorage(enabled)
  const settings = useSiteSettings(enabled)
  return useJoined(body, settings, (b, s) => storageOf(s.settings, b))
}
// A change of the policy changes what the spaces show (notices, read only) and the counts of the status.
export function useSaveAdminStorage() {
  const write = useWriteSettings()
  return {
    ...write,
    mutate: (input: PutAdminStorage, o?: Parameters<typeof write.mutate>[1]) => write.mutate(storageWrites(input), o),
    mutateAsync: (input: PutAdminStorage) => write.mutateAsync(storageWrites(input)),
  }
}
// The pressure controller's state, read again every minute while the page is visible (the server computes it once a
// minute). A change of the settings invalidates it (it is under keys.adminStorage).
export function useStoragePressure(enabled = true) {
  return useQuery({
    queryKey: [...keys.adminStorage, 'pressure'],
    queryFn: ({ signal }) => adminApi.storagePressure(signal),
    enabled,
    staleTime: 30_000,
    refetchInterval: 60_000,
    refetchIntervalInBackground: false,
  })
}
// A tenant's usage and waits, read again every minute while the page is visible.
export function useTenantStorageUsage(tenant: string | null) {
  return useQuery({
    queryKey: [...keys.adminStorage, 'usage', tenant],
    queryFn: ({ signal }) => adminApi.tenantStorageUsage(tenant!, signal),
    enabled: tenant !== null,
    staleTime: 30_000,
    refetchInterval: 60_000,
    refetchIntervalInBackground: false,
  })
}
// What moving a space to `req.tenant` (with `req.owner`) would do, asked again whenever either changes; null asks nothing.
export function useSpaceMovePlan(space: string, req: SpaceMoveRequest | null) {
  return useQuery({
    queryKey: ['admin', 'move-plan', space, req?.tenant ?? '', req?.owner ?? ''],
    enabled: req !== null,
    queryFn: ({ signal }) => adminApi.moveSpacePlan(space, req!, signal),
    staleTime: 0,
    gcTime: 0,
    retry: false,
    refetchOnWindowFocus: false,
  })
}
export function useStartSpaceMove(space: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (req: SpaceMoveRequest) => adminApi.moveSpace(space, req),
    onSuccess: () => qc.invalidateQueries({ queryKey: keys.adminSpaces }),
  })
}
// What merging `source` into `target` would do; null asks nothing.
export function useTenantMergePlan(source: string, target: string | null) {
  return useQuery({
    queryKey: ['admin', 'merge-plan', source, target ?? ''],
    enabled: target !== null,
    queryFn: ({ signal }) => adminApi.mergePlan(source, target!, signal),
    staleTime: 0,
    gcTime: 0,
    retry: false,
    refetchOnWindowFocus: false,
  })
}
export function useStartTenantMerge(source: string) {
  return useMutation({ mutationFn: (target: string) => adminApi.merge(source, target) })
}
// The spaces to move, page after page.
export function useTenantStorageMoves(tenant: string | null) {
  return useInfiniteQuery({
    queryKey: [...keys.adminStorage, 'moves', tenant],
    initialPageParam: '',
    queryFn: ({ pageParam, signal }) =>
      adminApi.tenantStorageMoves(tenant!, { cursor: pageParam || undefined, limit: 50 }, signal),
    getNextPageParam: (last) => last.next || undefined,
    enabled: tenant !== null,
    staleTime: 10_000,
  })
}
// The site budget and the advanced document, as the settings hold them.
export function usePressureSettings(enabled = true) {
  return useQuery({
    queryKey: keys.siteSettings,
    queryFn: ({ signal }) => adminApi.siteSettings(signal),
    enabled,
    staleTime: 10_000,
    select: (d) => pressureSettingsOf(d.settings),
  })
}
// Writes the budget and/or the advanced document, one setting each (PUT /api/admin/settings/{key}). `advanced` is a
// partial document: the server keeps the fields left out and a null puts a field back to its preset.
export function useSavePressureSettings() {
  const write = useWriteSettings()
  return {
    ...write,
    mutateAsync: (input: { siteBudget?: number | null; advanced?: StorageAdvancedDoc }) =>
      write.mutateAsync(pressureWrites(input)),
  }
}
export function usePutSpaceStorage() {
  const changed = useAdminSpaceChanged()
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ id, ...input }: { id: string; pin?: boolean; exempt?: boolean; keep?: boolean }) =>
      adminApi.putSpaceStorage(id, input),
    onSuccess: (_r, { id }) => Promise.all([changed(id), qc.invalidateQueries({ queryKey: keys.adminStorage })]),
  })
}
// Why the list of those places could not be read last. A query that is asked for again with nothing to show forgets its
// error, while the screen that says so stays and still has to tell what was thrown (lib/appReady).
let scopesError: unknown
export const lastScopesError = () => scopesError

// The places the console may act in (GET /api/admin/scopes), as the list; none for a person who administers nothing (the
// server refuses them, and the console is not theirs). A request of the site's own client, never sent in a scope.
export const consoleScopesQuery = {
  queryKey: keys.consoleScopes,
  queryFn: async ({ signal }: { signal: AbortSignal }): Promise<ConsoleScope[]> => {
    try {
      return (await adminApi.scopes(signal)).scopes
    } catch (e) {
      if (e instanceof ApiError && e.status === 403) return []
      if (!signal.aborted) scopesError = e
      throw e
    }
  },
  staleTime: 60_000,
}

// Whether the person is in a tenant besides the one that their keys in the session are of.
const isElsewhere = (user: SessionUser | null | undefined): boolean =>
  user?.tenants?.some((x) => x.id !== user.current && x.state === 'active') ?? true

// In a session of an app nothing leads to the administration (docs/design/apps.md §6.5), and none is known of while
// there is no session yet. The session alone says it.
export const noConsoleIn = (session: SessionInfo | undefined): boolean => !session || session.client === 'app'
export const useNoConsole = (): boolean => noConsoleIn(useSession().data)

// Whether the person has a console: never where there is none (noConsoleIn). Else they administer something in their
// own tenant (known from the session), or the server lists a place they administer, which it is asked only of who is in
// another tenant as well (a member of one may administer another through a role; it refuses who administers nothing, and
// nobody holds a role where they are no member). `pending` while that is asked; `retry` and `error` where it could not be
// read (asked for again, the failure stays until there is an answer).
export function useConsoleAccess(): { open: boolean; pending: boolean; retry?: () => void; error?: unknown } {
  const session = useSession().data
  const none = noConsoleIn(session)
  const own = administers(session?.user)
  const elsewhere = isElsewhere(session?.user)
  const q = useQuery({
    ...consoleScopesQuery,
    enabled: !none && session?.mode === 'accounts' && !!session.user && !own && elsewhere,
  })
  const failed = !own && q.data === undefined && q.errorUpdateCount > 0
  if (none) return { open: false, pending: false }
  return {
    open: own || (q.data?.length ?? 0) > 0,
    pending: !own && !failed && q.isPending && q.fetchStatus !== 'idle',
    retry: failed ? () => void q.refetch() : undefined,
    error: failed ? lastScopesError() : undefined,
  }
}

export function useArchiveSpace() {
  const changed = useAdminSpaceChanged()
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (id: string) => adminApi.archiveSpace(id),
    onSuccess: (_r, id) => Promise.all([changed(id), qc.invalidateQueries({ queryKey: keys.adminStorage })]),
  })
}
export function useRestoreSpace() {
  const changed = useAdminSpaceChanged()
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (id: string) => adminApi.restoreSpace(id),
    onSuccess: (_r, id) => Promise.all([changed(id), qc.invalidateQueries({ queryKey: keys.adminStorage })]),
  })
}
export function useEvictSpace() {
  const changed = useAdminSpaceChanged()
  return useMutation({ mutationFn: (id: string) => adminApi.evictSpace(id), onSuccess: (_r, id) => changed(id) })
}
