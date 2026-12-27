// The local engine of a phone as the account place reaches it (docs/api.md, "A phone without an account"): it reads the
// pages and to-dos of the device, and keeps the record of what was copied. The copy itself is lib/copyToAccount.

import { ApiError } from './client'
import { DEVICE_LOCAL_BASE, toLocalPlace } from './engine'
import { Lost, type Answer } from './exchange'
import type { DeviceStorage, ErrorCode, ExportPlan, Handover, Page, SpaceInfo, TodoList, TreeResponse } from './types'

const enc = encodeURIComponent

function refusal(status: number, text: string): ApiError {
  let said: { error?: unknown; message?: unknown } | null
  try {
    said = JSON.parse(text) as typeof said
  } catch {
    said = null
  }
  const code = typeof said?.error === 'string' ? said.error : 'internal'
  return new ApiError(status, code as ErrorCode, typeof said?.message === 'string' ? said.message : '')
}

async function ask<T>(method: 'GET' | 'PUT', path: string, signal?: AbortSignal, body?: unknown): Promise<T> {
  const headers: Record<string, string> = { Accept: 'application/json' }
  if (body !== undefined) headers['Content-Type'] = 'application/json'
  const a: Answer = await toLocalPlace({
    method,
    path,
    headers,
    signal,
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  if (a.status < 200 || a.status > 299) throw refusal(a.status, a.text)
  return JSON.parse(a.text) as T
}

const exported = (space: string, path: string) => `/spaces/${enc(space)}/export${path}`

export const deviceLocal = {
  spaces: (signal?: AbortSignal) => ask<{ spaces: SpaceInfo[] }>('GET', '/spaces', signal),
  tree: (space: string, signal?: AbortSignal) => ask<TreeResponse>('GET', `/spaces/${enc(space)}/tree`, signal),
  page: (space: string, page: string, signal?: AbortSignal) =>
    ask<Page>('GET', `/spaces/${enc(space)}/pages/${enc(page)}`, signal),
  todos: (cursor?: string, signal?: AbortSignal) =>
    ask<TodoList>('GET', `/todos?state=open&limit=100${cursor ? `&cursor=${enc(cursor)}` : ''}`, signal),
  storage: (signal?: AbortSignal) => ask<DeviceStorage>('GET', '/storage', signal),
  record: (account: string, signal?: AbortSignal) => ask<Handover>('GET', `/handover/${enc(account)}`, signal),
  note: (account: string, record: Handover) => ask<Handover>('PUT', `/handover/${enc(account)}`, undefined, record),
  exportPlan: (space: string, signal?: AbortSignal) =>
    ask<ExportPlan>('GET', exported(space, '/plan?folder=&format=md'), signal),
  /** The space as a zip. It takes as long as it takes: the whole of it is made as it is read. */
  async export(space: string, signal?: AbortSignal): Promise<Blob> {
    const res = await fetch(DEVICE_LOCAL_BASE + exported(space, '?folder=&format=md&top=0'), { signal })
    if (res.headers.get('PetalBook-API') !== '1') throw new Lost('foreign', res.status)
    if (!res.ok) throw refusal(res.status, await res.text())
    return res.blob()
  },
}
