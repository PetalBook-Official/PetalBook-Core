// What the engine of this place is asked of the room the app takes (docs/api.md, "The room a device gives").

import { ApiError, request } from '@/api/client'
import { toDevice } from '@/api/engine'
import type { DeviceStorage, DeviceStorageFreed, DeviceStorageKeeping, DeviceStorageKept, ErrorCode } from '@/api/types'
import { inLocalPlace, keepsSpaces } from './shell'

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

/** Whether there is an engine to ask here. (On a phone the local place's is another: lib/deviceStorage, `asksLocal`.) */
export const asksHere = () => inLocalPlace() || keepsSpaces()

export const storageHere = (signal?: AbortSignal): Promise<DeviceStorage> =>
  inLocalPlace() ? request<DeviceStorage>('/storage', { signal }) : toEngine<DeviceStorage>('GET', '/storage', signal)

/** The downloaded attachments that the engine has: removes them, or says how they are kept. */
export const deleteAttachments = () => toEngine<DeviceStorageFreed>('DELETE', '/storage/attachments')
export const putAttachments = (how: DeviceStorageKeeping) =>
  toEngine<DeviceStorageKept>('PUT', '/storage/attachments', undefined, how)
/** Another account's folder, with the changes it has not sent. Without the parameter the engine refuses. */
export const deleteOther = (id: string) =>
  toEngine<{ freed: number }>('DELETE', `/storage/others/${encodeURIComponent(id)}?unsent=delete`)
