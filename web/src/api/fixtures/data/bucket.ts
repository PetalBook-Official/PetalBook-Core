// The site's bucket for attachments, as the mock plays it (docs/api.md, "Attachments in an S3-compatible bucket"): a
// bucket or none. The keys are only remembered as set, as the server never answers them. A check fails while `fails`
// names a reason, and the spaces and bytes are what the spaces keep there (a scene sets them).

import type { SiteBucket } from '../../types.ts'

export interface SiteBucketState {
  bucket: SiteBucket | null
  // The reason a check (and so a PUT) fails with; empty: it passes.
  fails: string
}

export function newSiteBucket(): SiteBucketState {
  return { bucket: null, fails: '' }
}

// A bucket the mock shows: working, with keys.
export function siteBucket(extra: Partial<SiteBucket> = {}): SiteBucket {
  return {
    endpoint: 'https://s3.example.com',
    region: 'eu-1',
    bucket: 'petalbook',
    prefix: 'pb/',
    pathStyle: true,
    keySet: true,
    state: 'ok',
    reason: '',
    checkedAt: '2026-12-07T09:00:00Z',
    spaces: 0,
    bytes: 0,
    ...extra,
  }
}
