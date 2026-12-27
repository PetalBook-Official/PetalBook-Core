// The server as a copy from the device asks it (lib/copyToAccount): always the server itself, for one person, and in
// their personal space.

import { enc, listParamsToQuery, request } from './client'
import type {
  ImportReport,
  PageList,
  SpaceInfo,
  Todo,
  TodoCreate,
  TodoList,
  TodoPut,
  TodoState,
  TreeResponse,
} from './types'
import { HOME_TENANT, runInTenant } from '@/lib/currentTenant'

type Options = Omit<NonNullable<Parameters<typeof request>[1]>, 'who' | 'server' | 'tenant'>

const askerFor =
  (who: string) =>
  <T>(path: string, options: Options = {}): Promise<T> =>
    runInTenant(HOME_TENANT, () => request<T>(path, { ...options, who, server: true }))

/** The person's own space; undefined where they have none. */
export async function personalSpaceOf(who: string, signal?: AbortSignal): Promise<SpaceInfo | null> {
  const { spaces } = await askerFor(who)<{ spaces: SpaceInfo[] }>('/spaces', { signal })
  return spaces.find((s) => s.personal && !s.disabled) ?? null
}

export function serverOf(who: string, personal: string | null) {
  const ask = askerFor(who)
  // (Without a personal space only to-dos are copied, and none of these is asked.)
  const base = `/spaces/${enc(personal ?? '')}`
  return {
    tree: () => ask<TreeResponse>(`${base}/tree`),
    import: (file: Blob, folder: string, name: string) =>
      ask<ImportReport>(`${base}/import?folder=${enc(folder)}&name=${enc(name)}`, { method: 'POST', blob: file }),
    pages: (folder: string, cursor?: string) =>
      ask<PageList>(`${base}/pages${listParamsToQuery({ folder, limit: 200, cursor })}`),
    todos: (state: TodoState, cursor?: string) =>
      ask<TodoList>(`/todos?state=${state}&limit=100${cursor ? `&cursor=${enc(cursor)}` : ''}`),
    pageTodo: (page: string, input: TodoPut) =>
      ask<Todo>(`${base}/pages/${enc(page)}/todo`, { method: 'PUT', body: input }),
    todo: (input: TodoCreate) => ask<Todo>('/todos', { method: 'POST', body: input }),
  }
}
