// The site's storage organization, as the mock plays it (docs/api.md, "The site's storage organization"): a target or
// none, the installations a site administrator may claim, and the rebuild from its repositories, a job of kind
// `storage.rebuild` that has REBUILD_STEPS repositories to go through and lasts REBUILD_SECONDS on the mock's clock.

import type { SiteRebuildResult, SiteStorageTarget, SiteStorageTargets, SiteStorageToDelete } from '../../types.ts'
import type { FixtureData } from './model.ts'

export const REBUILD_STEPS = 4
export const REBUILD_SECONDS = 4
// An installation that a tenant holds, one on a person's account; any other positive id is one nobody holds, which
// setting the target claims for the site. Ids the mock makes are named after the id: "org-<id>".
export const HELD_INSTALLATION = 7001
export const PERSONAL_INSTALLATION = 7002

export interface SiteStorageState extends SiteStorageTargets {
  // The rebuilds that run, by job id: when they started.
  rebuilds: Record<string, { since: number }>
  // What the next rebuild makes; a scene may change it.
  result: SiteRebuildResult
  // The repositories the next rebuild could not make.
  failed: { id: string; error: string; code?: string }[]
}

export function newSiteStorage(): SiteStorageState {
  return {
    target: null,
    old: [],
    toDelete: [],
    rebuilds: {},
    failed: [],
    result: {
      made: [
        {
          space: '01JSITE0001',
          name: 'Field notes',
          tenant: '01JTENANT01',
          repository: 'petalbook-store/acme-field-notes',
          assetsRepository: 'petalbook-store/acme-field-notes-assets',
        },
        {
          space: '01JSITE0002',
          name: 'Archive',
          tenant: '01JDEFAULT0',
          wanted: '01JGONE0001',
          repository: 'petalbook-store/gone-archive',
        },
      ],
      known: 3,
    },
  }
}

// A site target the mock shows: working, with its organization.
export function siteTarget(
  owner: string,
  installation: number,
  extra: Partial<SiteStorageTarget> = {},
): SiteStorageTarget {
  return {
    id: `site-${installation}`,
    kind: 'github',
    app: 'site',
    installation,
    owner,
    accountId: String(installation * 10),
    state: 'ok',
    reason: '',
    checkedAt: '2026-12-06T09:00:00Z',
    spaces: 0,
    inUse: true,
    updatedBy: '',
    updated: '2026-12-06T09:00:00Z',
    leftovers: [],
    ...extra,
  }
}

// Why a repository that waits was not emptied (docs/api.md, "Deleting"), as the server names it.
export const WAIT_REASONS = [
  '',
  'unavailable',
  'not_installed',
  'protected',
  'no_permission',
  'unreachable',
  'moved',
  'not_ours',
  'other_space',
  'in_use',
  'changed',
] as const

// Repositories that wait to be deleted by hand, the longest waiting first as the server lists them: every third emptied,
// the others with each reason in turn, and some with names as long as GitHub takes them.
export function reposToDelete(n: number, now: number): SiteStorageToDelete[] {
  const iso = (at: number) => new Date(at).toISOString().replace(/\.\d{3}Z$/, 'Z')
  const hour = 3_600_000
  return Array.from({ length: n }, (_, i) => {
    const since = now - (n - i) * 7 * hour
    const emptied = i % 3 === 1
    const role = i % 5 === 4 ? 'assets' : 'content'
    const long = 'research-and-development-of-the-northern-region-meeting-notes-archive'
    const name = `acme-${i % 7 === 2 ? long : ['field-notes', 'handbook', 'roadmap', 'minutes'][i % 4]}-${String(i + 1).padStart(3, '0')}${role === 'assets' ? '-assets' : ''}`
    const reason = emptied ? '' : WAIT_REASONS[(i - Math.floor((i + 1) / 3)) % WAIT_REASONS.length]
    return {
      target: 'site-5001',
      repository: `petalbook-store/${name}`,
      repositoryId: 881234567 + i * 1013,
      url: `https://github.com/petalbook-store/${name}`,
      role,
      space: `01JGONE${String(i).padStart(4, '0')}`,
      why: i % 4 === 3 ? 'moved_out' : 'purged',
      since: iso(since),
      emptiedAt: emptied ? iso(since + hour) : null,
      reason,
      nextLook: iso(now + (reason === '' && !emptied ? -hour : ((i % 23) + 1) * hour)),
    }
  })
}

// `site` can be used while a target exists and is not broken.
export function siteUsable(d: FixtureData): boolean {
  const t = d.admin.siteStorage.target
  return t !== null && t.state !== 'broken'
}

// A rebuild that has run its time is over: its job is done with what it made.
export function settleRebuilds(d: FixtureData, at: number): void {
  const s = d.admin.siteStorage
  for (const [id, run] of Object.entries(s.rebuilds)) {
    const job = d.admin.jobs.find((j) => j.id === id)
    if (!job) continue
    const share = Math.min(1, (at - run.since) / (REBUILD_SECONDS * 1000))
    const done = share >= 1 ? REBUILD_STEPS : Math.floor(share * REBUILD_STEPS)
    job.state = done >= REBUILD_STEPS ? 'done' : 'running'
    job.done = done
    job.updated = new Date(at).toISOString().replace(/\.\d{3}Z$/, 'Z')
    if (done < REBUILD_STEPS) continue
    job.result = s.result
    job.failed = s.failed.map((f) => ({ ...f }))
    delete s.rebuilds[id]
  }
}
