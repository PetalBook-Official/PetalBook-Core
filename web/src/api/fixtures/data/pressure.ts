// The storage pressure the mock plays (docs/api.md, "GET /api/admin/storage/pressure"): one band at a time, chosen by
// MOCK_PRESSURE=normal|elevated|high|critical when the mock starts (elevated by default) or at any time by
// `PUT /api/_mock/pressure {"band": "critical"}`. In `critical` an upload and a new space answer 503
// temporarily_unavailable as the server does. The numbers follow the band; the budget is the site setting.

import type { PressureBand, StoragePressure } from '../../types.ts'

export const GIB = 1024 ** 3
export const TIB = 1024 ** 4
// The disk of the data directory; the budget is 80% of it unless the setting says otherwise.
const DISK = 3 * TIB

const SHARE: Record<PressureBand, number> = { normal: 0.42, elevated: 0.78, high: 0.9, critical: 0.97 }

export const isBand = (v: unknown): v is PressureBand => typeof v === 'string' && v in SHARE

export function pressureOf(band: PressureBand, siteBudget: number | null, at: number): StoragePressure {
  const fromDisk = siteBudget === null
  const budget = fromDisk ? Math.round(DISK * 0.8) : siteBudget
  // What is used is what the band says of the default budget, so changing the budget moves the bar and not the band.
  const usedBytes = Math.round(Math.round(DISK * 0.8) * SHARE[band])
  const part = (share: number) => Math.round(usedBytes * share)
  const used = {
    clones: part(0.6),
    indexes: part(0.15),
    attachments: part(0.05),
    attachmentCache: part(0.07),
    recycle: part(0.08),
    exports: part(0.04),
    temp: usedBytes - part(0.6) - part(0.15) - part(0.05) - part(0.07) - part(0.08) - part(0.04),
  }
  const diskFreeBytes = DISK - usedBytes
  const share = usedBytes / Math.min(budget, diskFreeBytes + usedBytes)
  const ago = (minutes: number) => new Date(at - minutes * 60_000).toISOString()
  const allocatedBytes = Math.round(DISK * 0.95)
  return {
    band,
    pressure: Math.round(share * 1000) / 1000,
    since: ago(band === 'normal' ? 60 * 30 : 95),
    budget: { bytes: budget, fromDisk },
    allocatedBytes,
    overcommitted: allocatedBytes > budget,
    usedBytes,
    used,
    diskFreeBytes,
    reserveBytes: Math.max(Math.round(budget * 0.05), 2 * GIB),
    attachmentCacheCapBytes: Math.round(budget * 0.1),
    mode: 'auto',
    slowed: band === 'high',
    recent: [
      { at: ago(8), step: 'evict', space: { id: 'S1', name: 'Old notes' }, bytes: 52_428_800 },
      { at: ago(31), step: 'cache', bytes: 410_000_000 },
      {
        at: ago(95),
        step: 'archive',
        space: { id: 'S2', name: '2023 研究资料（很长的名字，用来看窄屏上换行是否正常）' },
        bytes: 2_147_483_648,
      },
    ],
    next: [
      { step: 'evict', space: { id: 'S3', name: '2024 trip' }, bytes: 31_457_280, score: 4.2 },
      { step: 'archive', space: { id: 'S4', name: '读书笔记' }, bytes: 880_000_000, score: 2.7 },
    ],
    waits: {
      restoreShare: band === 'high' ? 0.064 : 0.021,
      restoreP95Seconds: band === 'high' ? 41 : 12.5,
      opens: 18230,
    },
    partialSync: [
      { host: 'github.com', partial: 'yes', checked: ago(60 * 24 * 3) },
      { host: 'git.example.org', partial: 'no', checked: ago(60 * 24 * 1) },
    ],
    ...(band === 'critical'
      ? {
          top: {
            tenants: [
              { name: 'Acme', bytes: 640 * GIB },
              { name: 'Northwind', bytes: 410 * GIB },
            ],
            spaces: [
              { name: 'Media archive', bytes: 220 * GIB },
              { name: 'Design assets', bytes: 140 * GIB },
            ],
          },
        }
      : {}),
  }
}
