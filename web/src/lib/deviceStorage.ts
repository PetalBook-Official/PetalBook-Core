// What the app takes on the device (docs/api.md, "The room a device gives"): the questions, and what the page says of the
// answers. The opened pages are the web's own (lib/lastAnswers).

import { ApiError, request } from '@/api/client'
import { deviceLocal } from '@/api/deviceLocal'
import { toDevice } from '@/api/engine'
import { Lost } from '@/api/exchange'
import type {
  DeviceStorage,
  DeviceStorageFreed,
  DeviceStorageKeeping,
  DeviceStorageKept,
  DeviceStorageSpace,
  ErrorCode,
} from '@/api/types'
import { clearFiles, keepFilesBy } from './openedFiles'
import { inLocalPlace, inPhoneApp, keepsSpaces } from './shell'

// A local place asks its own engine by the ordinary address; the account's engine is asked beside the server.
async function toEngine<T>(
  method: 'GET' | 'PUT' | 'DELETE',
  path: string,
  signal?: AbortSignal,
  body?: unknown,
): Promise<T> {
  const { status, text } = await toDevice({
    method,
    path,
    signal,
    headers: { Accept: 'application/json', ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
    body: body === undefined ? undefined : JSON.stringify(body),
    // Removing takes as long as the files take, as does a smaller limit.
    patient: method !== 'GET',
  })
  if (status !== 200) {
    let code = 'internal'
    try {
      code = (JSON.parse(text) as { error?: string }).error ?? code
    } catch {
      // Not an answer in the API's shape.
    }
    throw new ApiError(status, code as ErrorCode, '')
  }
  return JSON.parse(text) as T
}

/** Which engines there are to ask here: this place's own, and on a phone the local place's beside the account. */
export const asksHere = () => inLocalPlace() || keepsSpaces()
export const asksLocal = () => !inLocalPlace() && inPhoneApp()

export const storageHere = (signal?: AbortSignal): Promise<DeviceStorage> =>
  inLocalPlace() ? request<DeviceStorage>('/storage', { signal }) : toEngine<DeviceStorage>('GET', '/storage', signal)

/** The local place of a phone, from the account place; null where it was never opened. */
export async function storageLocal(signal?: AbortSignal): Promise<DeviceStorage | null> {
  try {
    return await deviceLocal.storage(signal)
  } catch (e) {
    if ((e instanceof ApiError || e instanceof Lost) && e.status === 404) return null
    throw e
  }
}

/** Removes the downloaded attachments: those the web keeps itself, and the engine's where there is one. */
export async function removeAttachments(): Promise<void> {
  await clearFiles()
  if (asksHere()) await toEngine<DeviceStorageFreed>('DELETE', '/storage/attachments')
}
/** How the downloaded attachments are kept; what is over it has been removed when it answers. */
export async function keepAttachments(how: DeviceStorageKeeping): Promise<DeviceStorageKept> {
  const kept = await toEngine<DeviceStorageKept>('PUT', '/storage/attachments', undefined, how)
  // (The engine has done it, whatever becomes of the rest.)
  const more = await keepFilesBy(kept).catch(() => 0)
  return { ...kept, freed: kept.freed + more }
}

// The kinds that can be fetched again, and so can be cleared.
export const CACHE_IDS = ['attachments', 'opened'] as const
export type CacheId = (typeof CACHE_IDS)[number]
export const isCache = (id: Kind['id']): id is CacheId => (CACHE_IDS as readonly string[]).includes(id)

const MB = 1024 * 1024
/** The stops of the maximum size of the cache; 0 is no limit. */
export const limitStops = (desktop: boolean): number[] =>
  [...(desktop ? [1024, 2048, 5120, 10240] : [500, 1024, 2048, 5120]), 0].map((n) => n * MB)
// The stop that is nearest to a limit; no limit is the last one.
export function stopOf(stops: readonly number[], limit: number): number {
  if (limit === 0) return stops.length - 1
  const far = (i: number) => Math.abs(Math.log(stops[i] / limit))
  return stops.slice(0, -1).reduce((best, _, i) => (far(i) < far(best) ? i : best), 0)
}

/** A size: a number, or why there is none yet. */
export type Size = number | 'waiting' | 'unavailable'
export interface Amount {
  size: Size
  // Something of it is not counted: it is at least this.
  partial: boolean
}
const known = (size: number): Amount => ({ size, partial: false })
export const UNAVAILABLE: Amount = { size: 'unavailable', partial: true }

// A space that has sizes to say: not one in a folder that is the person's.
export const counted = (s: DeviceStorage): DeviceStorageSpace[] => s.spaces.filter((x) => !x.folder)

/** What one space takes: its text and index, its attachments, and what is only here or older. */
export function spaceSize(x: DeviceStorageSpace | undefined, measuring: boolean): Size {
  if (x?.bytes === undefined) return measuring ? 'waiting' : 'unavailable'
  return x.bytes + (x.attachments ?? 0) + (x.onlyHere ?? 0) + (x.versions ?? 0)
}

/** A sum over the spaces of one field, with what belongs to no space (`base`). */
export function summed(s: DeviceStorage, field: 'bytes' | 'onlyHere' | 'attachments' | 'versions', base = 0): Amount {
  const spaces = counted(s)
  const unknown = spaces.some((x) => x.bytes === undefined)
  // Never measured: nothing is said, rather than a number that is far off.
  if (unknown && s.measuring && s.measured === 0) return { size: 'waiting', partial: false }
  return { size: spaces.reduce((n, x) => n + (x[field] ?? 0), base), partial: unknown && !s.measuring }
}

export interface Kind extends Amount {
  id: 'spaces' | 'attachments' | 'opened' | 'onlyHere' | 'local' | 'pages' | 'localAttachments' | 'versions'
}
// Those of nothing are left out.
const shown = (kinds: Kind[]) => kinds.filter((k) => k.size !== 0 || k.partial)

// The downloaded attachments: the engine's, and `files`, those the web keeps itself (lib/openedFiles).
function attachments(storage: DeviceStorage | null | undefined, files: number): Amount {
  if (storage === undefined) return files > 0 ? { size: files, partial: true } : UNAVAILABLE
  return known((storage?.attachments?.bytes ?? 0) + files)
}

/**
 * The kinds of the account place. `storage`: null where no engine is asked, undefined when it did not answer. `files`: what
 * the files take that were opened in spaces that are not kept.
 */
export function accountKinds(
  storage: DeviceStorage | null | undefined,
  opened: number,
  local: DeviceStorage | null | undefined,
  files = 0,
): Kind[] {
  const engine = (id: 'spaces' | 'onlyHere', of: (s: DeviceStorage) => Amount): Kind[] =>
    storage === null ? [] : [{ id, ...(storage ? of(storage) : UNAVAILABLE) }]
  return shown([
    ...engine('spaces', (s) => summed(s, 'bytes', s.base)),
    { id: 'attachments', ...attachments(storage, files) },
    { id: 'opened', ...known(opened) },
    ...engine('onlyHere', (s) => summed(s, 'onlyHere')),
    ...(local === null ? [] : [{ id: 'local' as const, ...(local ? localTotal(local) : UNAVAILABLE) }]),
  ])
}

// Everything of a local place, as one amount.
function localTotal(s: DeviceStorage): Amount {
  return total(localKinds(s))
}

export function localKinds(s: DeviceStorage | undefined): Kind[] {
  if (!s) return [{ id: 'pages', ...UNAVAILABLE }]
  return shown([
    { id: 'pages', ...summed(s, 'bytes', s.base) },
    { id: 'localAttachments', ...summed(s, 'attachments') },
    { id: 'versions', ...summed(s, 'versions') },
  ])
}

export function total(kinds: readonly Amount[]): Amount {
  if (kinds.some((k) => k.size === 'waiting')) return { size: 'waiting', partial: false }
  return {
    size: kinds.reduce((n, k) => n + (typeof k.size === 'number' ? k.size : 0), 0),
    partial: kinds.some((k) => k.partial),
  }
}

// In ms: how soon it is asked again while something is being measured.
export const measuringWaits = [1000, 2000, 4000, 5000]
