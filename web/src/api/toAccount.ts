// The server as a copy from the device asks it (lib/copyToAccount): always the server itself, for one person, and in
// their personal space.

import { enc, listParamsToQuery, request } from './client'
import { connection } from './exchange'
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
import { writeIds, type WriteId } from './writeIds'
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
  const importAt = (folder: string, name: string) => `${base}/import?folder=${enc(folder)}&name=${enc(name)}`
  return {
    tree: () => ask<TreeResponse>(`${base}/tree`),
    /**
     * One import, sent as often as it is called: it has one id, so the server makes it once and answers the same. A server
     * that was started again since, or was asked too long ago, does not know the id: then nothing is sent.
     */
    importer: () => {
      const write: WriteId = writeIds.given(null, null)
      let first: { instance: string | null } | undefined
      const send = (file: Blob, folder: string, name: string) => {
        const knows = first?.instance != null && first.instance === connection.instance() && writeIds.remembered(write)
        const id = first ? writeIds.given(write, knows ? 'here' : 'elsewhere') : write
        first ??= { instance: connection.instance() }
        return ask<ImportReport>(importAt(folder, name), { method: 'POST', blob: file, id })
      }
      return { request: write.id, send }
    },
    /**
     * Whether the import with this id has ended (docs/api.md, "Copying to the account"): the same address and id, with a
     * body that is nothing to import. The server answers once an import with the id is over, and refuses it.
     */
    probe: (folder: string, name: string, request: string) =>
      ask<ImportReport>(importAt(folder, name), {
        method: 'POST',
        blob: new Blob(['?']),
        id: { ...writeIds.given(null, null), id: request },
      }),
    pages: (folder: string, cursor?: string) =>
      ask<PageList>(`${base}/pages${listParamsToQuery({ folder, limit: 200, cursor })}`),
    todos: (state: TodoState, cursor?: string) =>
      ask<TodoList>(`/todos?state=${state}&limit=100${cursor ? `&cursor=${enc(cursor)}` : ''}`),
    pageTodo: (page: string, input: TodoPut) =>
      ask<Todo>(`${base}/pages/${enc(page)}/todo`, { method: 'PUT', body: input }),
    todo: (input: TodoCreate) => ask<Todo>('/todos', { method: 'POST', body: input }),
  }
}
