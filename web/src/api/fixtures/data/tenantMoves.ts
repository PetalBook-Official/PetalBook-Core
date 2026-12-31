// Moving a space to another organization and merging an organization into another, as the mock plays them (docs/api.md,
// "Moving spaces and organizations"). A dry run is worked out from the fixture data; a real request is a job that lasts
// TENANT_JOB_SECONDS on the mock's clock and has TENANT_JOB_STEPS steps, and what it does is done when it ends.

import type { RoleRef, SpaceMovePlan, Tenant, TenantMergePlan } from '../../types.ts'
import type { FixtureData, SpaceData } from './model.ts'
import { generalOf } from './sharing.ts'
import { DEFAULT_TENANT } from './admin.ts'
import { modeOfSpace } from './moves.ts'

export const TENANT_JOB_STEPS = 4
export const TENANT_JOB_SECONDS = 2
// The size the mock says a space moving its storage holds.
const MOVED_BYTES = 2 * 1024 * 1024

export interface TenantRun {
  job: string
  kind: 'move' | 'merge'
  // The space (a move) or the organization (a merge) that goes.
  subject: string
  // The organization it goes to, or `personal`.
  target: string
  owner: string
  since: number
}

const ROLE_RANK: Record<string, number> = { viewer: 0, member: 1, admin: 2 }
const home = (id: string) => id === DEFAULT_TENANT || id === 'personal'

export const tenantOf = (s: SpaceData): string => s.tenant ?? DEFAULT_TENANT

// The people of an organization (the personal home's are those with no organization of their own).
export function peopleOf(d: FixtureData, tenant: string): Set<string> {
  const ids = new Set<string>()
  if (home(tenant)) {
    for (const u of d.auth.users) if (!u.tenant || u.tenant.id === DEFAULT_TENANT) ids.add(u.id)
    return ids
  }
  for (const m of d.admin.members[tenant] ?? []) if (m.state === 'active') ids.add(m.userId)
  for (const u of d.auth.users) if (u.tenant?.id === tenant) ids.add(u.id)
  return ids
}

const sideOf = (t: Tenant) => (t.default ? { id: t.id, name: t.name, personal: true } : { id: t.id, name: t.name })

export function tenantNamed(d: FixtureData, id: string): Tenant | undefined {
  return d.admin.tenants.find((t) => t.id === (id === 'personal' ? DEFAULT_TENANT : id))
}

// The members a space has of its own, as {userId, role}: when none is kept, the signed-in person alone, as the members
// routes do.
export function directMembers(d: FixtureData, s: SpaceData): { userId: string; role: RoleRef }[] {
  return (d.area.members[s.info.id] ??= [{ userId: d.auth.signedIn ?? '', role: s.info.directRole || 'owner' }])
}

// How many spaces an organization has, for its quota.
const spacesIn = (d: FixtureData, tenant: string) =>
  [...d.spaces, ...d.admin.otherSpaces].filter((s) => tenantOf(s) === tenant).length

function quotaOf(d: FixtureData, target: Tenant, adding: number): SpaceMovePlan['quota'] {
  const limit = target.quota.spaces
  const used = spacesIn(d, target.id)
  return limit !== null && used + adding > limit
    ? { ok: false, quota: 'spaces', scope: 'tenant', limit, used }
    : { ok: true }
}

const attachmentsAt = (s: SpaceData) => ({
  place: s.info.storage?.assets ?? ('space' as const),
  files: s.apart?.files ?? 0,
  bytes: s.apart?.bytes ?? 0,
})

export function spaceMovePlan(d: FixtureData, s: SpaceData, targetId: string, owner: string): SpaceMovePlan {
  const target = tenantNamed(d, targetId)!
  const source = tenantNamed(d, tenantOf(s))!
  const people = peopleOf(d, targetId)
  const members = directMembers(d, s)
  const removed = members.filter((m) => !people.has(m.userId))
  const kept = members.filter((m) => people.has(m.userId))
  const name = (id: string) => d.auth.users.find((u) => u.id === id)
  const groups = (d.area.spaceGroups[s.info.id] ?? []).map((g) => ({
    id: g.groupId,
    name: d.admin.groups.find((x) => x.id === g.groupId)?.name ?? g.groupId,
    role: g.role,
  }))
  const at = modeOfSpace(d, s.info.id)
  // A space stored at its organization's own target is moved to the server when it goes: the target's rules apply.
  const storageMoves = at.mode === 'tenant'
  return {
    dryRun: true,
    space: { id: s.info.id, name: s.info.name },
    from: sideOf(source),
    to: sideOf(target),
    removed: removed.slice(0, 200).map((m) => ({
      id: m.userId,
      username: name(m.userId)?.username ?? m.userId,
      name: name(m.userId)?.name ?? m.userId,
      role: m.role,
    })),
    removedCount: removed.length,
    keptCount: kept.length,
    groups,
    groupCount: groups.length,
    ownerRequired: !owner && !kept.some((m) => m.role === 'owner'),
    storage: storageMoves
      ? { move: true, from: 'tenant', to: 'server', blocked: false, bytes: MOVED_BYTES }
      : { move: false, from: at.mode, to: at.mode, blocked: false, bytes: 0 },
    attachments: { ...attachmentsAt(s), blocked: s.apart?.blocked !== undefined },
    quota: quotaOf(d, target, 1),
    publishing: {
      off: true,
      site: s.publishing.section.site,
      githubPages: s.publishing.section.githubPages !== null,
    },
    general: generalOf(s.access ?? 'none'),
  }
}

export function mergePlan(d: FixtureData, source: Tenant, target: Tenant): TenantMergePlan {
  const mine = (d.admin.members[source.id] ?? []).filter((m) => m.state === 'active')
  const there = new Map((d.admin.members[target.id] ?? []).map((m) => [m.userId, m]))
  const both = mine.filter((m) => there.has(m.userId))
  const raised = both.filter((m) => (ROLE_RANK[m.role] ?? 0) > (ROLE_RANK[there.get(m.userId)!.role] ?? 0))
  const spaces = [...d.spaces, ...d.admin.otherSpaces].filter((s) => tenantOf(s) === source.id)
  const rules = Object.entries(d.admin.tenantRules[source.id] ?? {}).filter(
    ([, r]) => r.value !== null && r.value !== undefined,
  )
  const stuck = spaces.filter((s) => s.apart?.blocked !== undefined)
  const quota: TenantMergePlan['quota'] =
    target.quota.spaces !== null && spacesIn(d, target.id) + spaces.length > target.quota.spaces
      ? { ok: false, quota: 'spaces', scope: 'tenant', limit: target.quota.spaces, used: spacesIn(d, target.id) }
      : { ok: true }
  return {
    dryRun: true,
    source: { id: source.id, name: source.name },
    target: { id: target.id, name: target.name },
    members: { total: mine.length, alsoInTarget: both.length, raised: raised.length },
    groups: { total: 0, renamed: 0 },
    spaces: {
      total: spaces.length,
      bytes: 0,
      pages: spaces.reduce((n, s) => n + s.pages.length, 0),
      open: spaces.filter((s) => (s.access ?? 'none') !== 'none').length,
    },
    invitations: d.admin.invites.filter((i) => i.tenant === source.id).length,
    requests: (d.admin.joinRequests[source.id] ?? []).filter((r) => r.state === 'pending').length,
    quota,
    blockers: stuck.map((s) => ({
      space: s.info.id,
      name: s.info.name,
      reason: s.apart!.blocked!,
      message: 'the attachments cannot come along',
      ...attachmentsAt(s),
    })),
    blockerCount: stuck.length,
    notCarried: {
      settings: rules.map(([k]) => k),
      providers: [],
      domains: (d.admin.domains[source.id] ?? []).map((x) => x.domain),
      hosts: (d.admin.hosts[source.id] ?? []).map((x) => x.host),
      roles: (d.admin.roles[source.id] ?? []).length,
      storageTargets: d.admin.storageTarget[source.id] ? 1 : 0,
    },
  }
}

// The job has run its time: it did what it was asked, and says it is done. Until then it climbs step by step.
export function settleTenantRuns(d: FixtureData, at: number): void {
  for (const run of [...d.admin.tenantRuns]) {
    const job = d.admin.jobs.find((j) => j.id === run.job)
    if (!job) continue
    const share = Math.min(1, (at - run.since) / (TENANT_JOB_SECONDS * 1000))
    const done = share >= 1 ? TENANT_JOB_STEPS : Math.floor(share * TENANT_JOB_STEPS)
    job.state = done >= TENANT_JOB_STEPS ? 'done' : done > 0 ? 'running' : 'queued'
    job.done = done
    job.updated = new Date(at).toISOString().replace(/\.\d{3}Z$/, 'Z')
    if (done < TENANT_JOB_STEPS) continue
    d.admin.tenantRuns = d.admin.tenantRuns.filter((r) => r !== run)
    if (run.kind === 'move') arriveSpace(d, run)
    else arriveMerge(d, run, at)
  }
}

function arriveSpace(d: FixtureData, run: TenantRun) {
  const s = [...d.spaces, ...d.admin.otherSpaces].find((x) => x.info.id === run.subject)
  if (!s) return
  const people = peopleOf(d, run.target)
  const kept = directMembers(d, s).filter((m) => people.has(m.userId))
  if (run.owner && !kept.some((m) => m.userId === run.owner)) kept.push({ userId: run.owner, role: 'owner' })
  else if (run.owner) kept.find((m) => m.userId === run.owner)!.role = 'owner'
  d.area.members[s.info.id] = kept
  d.area.spaceGroups[s.info.id] = []
  s.tenant = home(run.target) ? undefined : run.target
  // Publishing goes off with the move, and what it pushed is taken away.
  s.publishing.section.site = false
  s.publishing.section.githubPages = null
  const owner = d.auth.users.find((u) => u.id === run.owner)
  const extra = d.admin.spaceExtra[s.info.id]
  if (owner && extra) extra.owner = { id: owner.id, username: owner.username, name: owner.name }
  if (d.admin.spaceModes[s.info.id]?.mode === 'tenant') delete d.admin.spaceModes[s.info.id]
}

function arriveMerge(d: FixtureData, run: TenantRun, at: number) {
  const source = tenantNamed(d, run.subject)
  const target = tenantNamed(d, run.target)
  if (!source || !target) return
  // People: a person in both keeps the higher role.
  const there = (d.admin.members[target.id] ??= [])
  for (const m of d.admin.members[source.id] ?? []) {
    const have = there.find((x) => x.userId === m.userId)
    if (!have) there.push({ ...m })
    else if ((ROLE_RANK[m.role] ?? 0) > (ROLE_RANK[have.role] ?? 0)) have.role = m.role
  }
  d.admin.members[source.id] = []
  for (const s of [...d.spaces, ...d.admin.otherSpaces]) if (tenantOf(s) === source.id) s.tenant = target.id
  d.admin.invites = d.admin.invites.filter((i) => i.tenant !== source.id)
  d.admin.joinRequests[source.id] = []
  // What is not carried is released: the domains and the hosts can be claimed by the target.
  d.admin.domains[source.id] = []
  d.admin.hosts[source.id] = []
  source.disabled = true
  source.updated = new Date(at).toISOString().replace(/\.\d{3}Z$/, 'Z')
  const me = d.auth.users.find((u) => u.id === d.auth.signedIn) ?? d.auth.users[0]
  d.admin.recycle.push({
    id: `01RC${(d.admin.recycle.length + 1).toString().padStart(6, '0')}${at.toString(36)}`,
    kind: 'tenant',
    tenant: source.id,
    name: source.name,
    space: null,
    user: null,
    with: [],
    bytes: 0,
    deletedAt: new Date(at).toISOString().replace(/\.\d{3}Z$/, 'Z'),
    deletedBy: { id: me.id, username: me.username },
    purgeAt: new Date(at + 30 * 86_400_000).toISOString().replace(/\.\d{3}Z$/, 'Z'),
    reason: '',
    state: 'ready',
    job: null,
    restorable: false,
    problems: ['merged'],
  })
}
