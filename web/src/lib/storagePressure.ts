// The numbers of the storage pressure controller that the page needs to know: the presets and defaults of
// `storage.advanced`, the ranges a value may have, and how what is typed becomes the partial document the server takes
// (docs/api.md, "Settings: storage.siteBudget, storage.advanced"). Nothing here talks to the server.

import type { AttachmentCacheMode, PressureBand, PresetName, StorageAdvancedDoc, StoragePressure } from '@/api/types'

export const MIB = 1024 ** 2
export const GIB = 1024 ** 3
export const TIB = 1024 ** 4
export const MIN_BUDGET = GIB

// The presets set the bands and the evict and archive days; everything else has one default.
export const PRESETS: Record<
  PresetName,
  {
    bands: { elevated: number; high: number; critical: number }
    evictDays: number
    evictDaysElevated: number
    archiveDays: number
    archiveDaysHigh: number
  }
> = {
  conservative: {
    bands: { elevated: 75, high: 90, critical: 97 },
    evictDays: 60,
    evictDaysElevated: 30,
    archiveDays: 365,
    archiveDaysHigh: 180,
  },
  balanced: {
    bands: { elevated: 70, high: 85, critical: 95 },
    evictDays: 30,
    evictDaysElevated: 14,
    archiveDays: 180,
    archiveDaysHigh: 90,
  },
  aggressive: {
    bands: { elevated: 60, high: 80, critical: 92 },
    evictDays: 14,
    evictDaysElevated: 7,
    archiveDays: 90,
    archiveDaysHigh: 45,
  },
}
export const PRESET_NAMES = Object.keys(PRESETS) as PresetName[]

// One field of the advanced section: what it is called in the document, its unit in bytes (1 for a count), the range, and
// whether null is a value of its own (not "the preset's"): reserve and active days are `null` by default.
export type FieldKey =
  | 'bandElevated'
  | 'bandHigh'
  | 'bandCritical'
  | 'hysteresis'
  | 'reserve'
  | 'evictDays'
  | 'evictDaysElevated'
  | 'archiveDays'
  | 'archiveDaysHigh'
  | 'protectHours'
  | 'minArchive'
  | 'activeDays'
  | 'concurrency'

export interface FieldSpec {
  key: FieldKey
  unit: number
  min: number
  max?: number
  // An empty field means null: the default (a computed value) rather than the preset's number.
  emptyIsNull?: boolean
}
export const FIELDS: readonly FieldSpec[] = [
  { key: 'bandElevated', unit: 1, min: 50, max: 99 },
  { key: 'bandHigh', unit: 1, min: 50, max: 99 },
  { key: 'bandCritical', unit: 1, min: 50, max: 99 },
  { key: 'hysteresis', unit: 1, min: 1, max: 30 },
  { key: 'reserve', unit: GIB, min: 0, emptyIsNull: true },
  { key: 'evictDays', unit: 1, min: 1, max: 365 },
  { key: 'evictDaysElevated', unit: 1, min: 1, max: 365 },
  // 0 means never by time.
  { key: 'archiveDays', unit: 1, min: 0, max: 3650 },
  { key: 'archiveDaysHigh', unit: 1, min: 0, max: 3650 },
  { key: 'protectHours', unit: 1, min: 1, max: 720 },
  { key: 'minArchive', unit: MIB, min: 0 },
  { key: 'activeDays', unit: 1, min: 1, max: 365, emptyIsNull: true },
  { key: 'concurrency', unit: 1, min: 0, max: 16 },
]
const SPEC = Object.fromEntries(FIELDS.map((f) => [f.key, f])) as Record<FieldKey, FieldSpec>

// A field's value in the document's own terms (bytes, days, points); null where the field is null.
type Values = Record<FieldKey, number | null>

// The value a field has when nothing is set by hand under this preset.
export function presetValues(preset: PresetName): Values {
  const p = PRESETS[preset]
  return {
    bandElevated: p.bands.elevated,
    bandHigh: p.bands.high,
    bandCritical: p.bands.critical,
    hysteresis: 10,
    reserve: null,
    evictDays: p.evictDays,
    evictDaysElevated: p.evictDaysElevated,
    archiveDays: p.archiveDays,
    archiveDaysHigh: p.archiveDaysHigh,
    protectHours: 24,
    minArchive: MIB,
    activeDays: null,
    concurrency: 2,
  }
}

// What the document stores for each field, null where it has nothing (the preset's value then holds).
export function storedValues(doc: StorageAdvancedDoc): Values {
  const n = (v: unknown): number | null => (typeof v === 'number' ? v : null)
  return {
    bandElevated: n(doc.bands?.elevated),
    bandHigh: n(doc.bands?.high),
    bandCritical: n(doc.bands?.critical),
    hysteresis: n(doc.hysteresis),
    reserve: n(doc.reserveBytes),
    evictDays: n(doc.evictDays),
    evictDaysElevated: n(doc.evictDaysElevated),
    archiveDays: n(doc.archiveDays),
    archiveDaysHigh: n(doc.archiveDaysHigh),
    protectHours: n(doc.protectHours),
    minArchive: n(doc.minArchiveBytes),
    activeDays: n(doc.prefetch?.activeDays),
    concurrency: n(doc.prefetch?.concurrency),
  }
}

export const presetOf = (doc: StorageAdvancedDoc): PresetName =>
  doc.preset && doc.preset in PRESETS ? doc.preset : 'balanced'

// A field set by hand: it has a value and the value is not the preset's own. (The server may answer with the effective
// document or with the stored one; both read the same.)
export function byHand(doc: StorageAdvancedDoc, key: FieldKey): boolean {
  const stored = storedValues(doc)[key]
  return stored !== null && stored !== presetValues(presetOf(doc))[key]
}

// The text of a number in a field of this unit; empty for null.
export const fieldText = (v: number | null, unit: number): string => (v === null ? '' : String(v / unit))

// What the form holds: the preset, the mode and the text of each field; `edited` lists the fields the person changed
// (or reset) and so are written. A field left alone is never written.
export interface AdvancedDraft {
  preset: PresetName
  mode: 'auto' | 'manual'
  prefetchEnabled: boolean
  // Text typed by the person, by field.
  typed: Partial<Record<FieldKey, string>>
  // Fields to put back to the preset's value.
  reset: ReadonlySet<FieldKey>
}

export function draftOf(doc: StorageAdvancedDoc): AdvancedDraft {
  return {
    preset: presetOf(doc),
    mode: doc.mode === 'manual' ? 'manual' : 'auto',
    prefetchEnabled: doc.prefetch?.enabled !== false,
    typed: {},
    reset: new Set(),
  }
}

// What a field shows: what was typed; the preset's value for a field put back or not set by hand; else its stored value.
export function shownValue(doc: StorageAdvancedDoc, d: AdvancedDraft, key: FieldKey): string {
  const typed = d.typed[key]
  if (typed !== undefined) return typed
  const unit = SPEC[key].unit
  if (d.reset.has(key) || !byHand(doc, key)) return fieldText(presetValues(d.preset)[key], unit)
  return fieldText(storedValues(doc)[key], unit)
}
// Whether the form shows a field as set by hand (with its "reset" button).
export const shownByHand = (doc: StorageAdvancedDoc, d: AdvancedDraft, key: FieldKey): boolean =>
  d.typed[key] !== undefined ? true : !d.reset.has(key) && byHand(doc, key)

export type Invalid = { field: FieldKey } | { field: 'bands' }

// The range of a field as text, for the message and the hint.
export function parseField(text: string, spec: FieldSpec): number | null | undefined {
  const s = text.trim()
  if (s === '') return spec.emptyIsNull ? null : undefined
  if (!/^\d+(\.\d+)?$/.test(s)) return undefined
  const n = Math.round(Number(s) * spec.unit)
  if (!Number.isFinite(n) || n < spec.min * spec.unit) return undefined
  if (spec.max !== undefined && n > spec.max * spec.unit) return undefined
  // Counts and days are whole.
  if (spec.unit === 1 && !Number.isInteger(Number(s))) return undefined
  return n
}

// The partial document a change makes, or the field that is wrong. The preset is written when it changed; a field typed
// is written with its value (so it stays by hand), a field put back with null.
export function patchOf(
  doc: StorageAdvancedDoc,
  d: AdvancedDraft,
): { ok: true; patch: StorageAdvancedDoc } | { ok: false; invalid: Invalid } {
  const out: StorageAdvancedDoc = {}
  if (d.preset !== presetOf(doc)) out.preset = d.preset
  if (d.mode !== (doc.mode === 'manual' ? 'manual' : 'auto')) out.mode = d.mode
  const set: Partial<Values> = {}
  for (const f of FIELDS) {
    if (d.typed[f.key] !== undefined) {
      const v = parseField(d.typed[f.key]!, f)
      if (v === undefined) return { ok: false, invalid: { field: f.key } }
      set[f.key] = v
    } else if (d.reset.has(f.key)) set[f.key] = null
  }
  // The bands are one field of the document: increasing, so they are checked as they will be (the shown ones, with
  // what was changed).
  const bandKeys = ['bandElevated', 'bandHigh', 'bandCritical'] as const
  if (bandKeys.some((k) => k in set)) {
    const at = presetValues(d.preset)
    const now = bandKeys.map((k) => {
      if (k in set) return set[k] === null ? at[k] : (set[k] as number)
      return byHand(doc, k) && !d.reset.has(k) ? storedValues(doc)[k]! : at[k]!
    })
    if (!(now[0]! < now[1]! && now[1]! < now[2]!)) return { ok: false, invalid: { field: 'bands' } }
    if (bandKeys.every((k) => set[k] === null)) out.bands = null
    else out.bands = { elevated: now[0]!, high: now[1]!, critical: now[2]! }
  }
  const put = <K extends keyof StorageAdvancedDoc>(k: K, f: FieldKey) => {
    if (f in set) out[k] = set[f] as never
  }
  put('hysteresis', 'hysteresis')
  put('reserveBytes', 'reserve')
  put('evictDays', 'evictDays')
  put('evictDaysElevated', 'evictDaysElevated')
  put('archiveDays', 'archiveDays')
  put('archiveDaysHigh', 'archiveDaysHigh')
  put('protectHours', 'protectHours')
  put('minArchiveBytes', 'minArchive')
  const prefetch: NonNullable<StorageAdvancedDoc['prefetch']> = {}
  if (d.prefetchEnabled !== (doc.prefetch?.enabled !== false)) prefetch.enabled = d.prefetchEnabled
  if ('activeDays' in set) prefetch.activeDays = set.activeDays
  if ('concurrency' in set) prefetch.concurrency = set.concurrency
  if (Object.keys(prefetch).length > 0) out.prefetch = prefetch
  return { ok: true, patch: out }
}

// --- the attachment cache ---

// What the site's administrator says of the cache of attachments (docs/api.md, "The attachment cache"); a value the
// document does not have is its default. It has a section of its own, not a field of the advanced form.
export interface CacheRule {
  mode: AttachmentCacheMode
  maxFile: number
  days: number
  // null: automatic, a tenth of the budget.
  cap: number | null
}
export const CACHE_MODES: readonly AttachmentCacheMode[] = ['small', 'all', 'none']
export const MIN_CACHE = 16 * MIB
export const CACHE_SIZES: readonly number[] = [GIB, 256 * MIB, 64 * MIB, MIN_CACHE]
export const CACHE_DAYS = { min: 1, max: 365 }

export const cacheRuleOf = (doc: StorageAdvancedDoc): CacheRule => ({
  mode: doc.attachmentCacheMode ?? 'small',
  maxFile: doc.attachmentCacheMaxFileBytes ?? 5 * MIB,
  days: doc.attachmentCacheDays ?? 7,
  cap: doc.attachmentCacheBytes ?? null,
})
const CACHE_FIELDS = {
  mode: 'attachmentCacheMode',
  maxFile: 'attachmentCacheMaxFileBytes',
  days: 'attachmentCacheDays',
  cap: 'attachmentCacheBytes',
} as const satisfies Record<keyof CacheRule, keyof StorageAdvancedDoc>

// The partial document that makes `now` of `was`.
export function cachePatch(was: CacheRule, now: CacheRule): StorageAdvancedDoc {
  const keys = (Object.keys(CACHE_FIELDS) as (keyof CacheRule)[]).filter((k) => was[k] !== now[k])
  return Object.fromEntries(keys.map((k) => [CACHE_FIELDS[k], now[k]]))
}
// The document without the cache's fields: what the advanced form is about.
export function withoutCache(doc: StorageAdvancedDoc): StorageAdvancedDoc {
  const out = { ...doc }
  for (const k of Object.values(CACHE_FIELDS)) delete out[k]
  return out
}
// The largest file that is kept under "small files only", for a cache of `cap` bytes.
export const keptUpTo = (maxFile: number, cap: number): number => Math.min(maxFile, Math.floor(cap / 8))

// --- the budget ---

export type BudgetUnit = 'GiB' | 'TiB'
export const UNIT_BYTES: Record<BudgetUnit, number> = { GiB: GIB, TiB: TIB }

// A budget as a number and the unit it reads best in: whole TiB from 1 TiB when it is a round number.
export function budgetParts(bytes: number | null): { value: string; unit: BudgetUnit } {
  if (bytes === null) return { value: '', unit: 'GiB' }
  const tib = bytes / TIB
  if (tib >= 1 && Number.isInteger(tib * 10)) return { value: String(tib), unit: 'TiB' }
  const gib = bytes / GIB
  return { value: String(Number.isInteger(gib) ? gib : Math.round(gib * 100) / 100), unit: 'GiB' }
}

// The bytes a typed budget means, or undefined when it is not a number or is under 1 GiB.
export function parseBudget(value: string, unit: BudgetUnit): number | undefined {
  const s = value.trim()
  if (!/^\d+(\.\d+)?$/.test(s)) return undefined
  const n = Math.round(Number(s) * UNIT_BYTES[unit])
  return Number.isFinite(n) && n >= MIN_BUDGET ? n : undefined
}

// --- what the answer says ---

// The budget the pressure is measured against: the disk wins when it has less room than what is left of the budget.
export const effectiveBudget = (p: Pick<StoragePressure, 'budget' | 'diskFreeBytes' | 'usedBytes'>): number =>
  Math.min(p.budget.bytes, p.diskFreeBytes + p.usedBytes)

export const BANDS: readonly PressureBand[] = ['normal', 'elevated', 'high', 'critical']
