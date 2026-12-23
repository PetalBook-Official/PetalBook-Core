// The site's storage organization, as the mock plays it (docs/api.md, "The site's storage organization"): a target or
// none, the installations a site administrator may claim, and the rebuild from its repositories, a job of kind
// `storage.rebuild` that has REBUILD_STEPS repositories to go through and lasts REBUILD_SECONDS on the mock's clock.

import type { SiteRebuildResult, SiteStorageTarget, SiteStorageTargets } from '../../types.ts'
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
  failed: { id: string; error: string }[]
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
    ...extra,
  }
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
