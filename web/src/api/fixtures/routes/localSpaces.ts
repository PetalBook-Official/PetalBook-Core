// The engine of several local spaces (`serve --data`; docs/api.md, "Several spaces (--data)"): the person makes a
// space in the engine's own folder, makes a folder of theirs one, renames it, and removes it. Nothing touches a disk:
// a space is a record with the folder it would be kept in. The refusals are the engine's, in the cases a page can
// reach: `invalid` for a path that cannot be a space, `exists` for a folder that is one already, `external_path` for
// deleting the files of a folder the person chose. A test that needs `in_use` says so with `fx.fail`.

import type { SpaceInfo } from '../../types.ts'
import { emptySpace, LOCAL_DATA_DIR } from '../data/model.ts'
import { find, newId, reply, Refusal, remove, type Ctx, type Route } from '../kit.ts'

const HOME = '/home/demo'

// A folder as the engine compares it: without a closing slash.
const folderOf = (path: string) => (path.length > 1 ? path.replace(/[\\/]+$/, '') : path)

// Whether the engine made the folder: in its own data folder.
export const managedPath = (path: string | undefined) =>
  !!path && folderOf(path).startsWith(`${LOCAL_DATA_DIR}/spaces/`)

function checkName(name: unknown, required: boolean): string {
  if (name === undefined && !required) return ''
  if (typeof name !== 'string' || (required && name.trim() === '') || Array.from(name.trim()).length > 80)
    throw new Refusal(400, 'invalid', 'The name needs 1 to 80 characters.')
  return name.trim()
}

// POST /api/spaces on the engine of several spaces.
export function createLocalSpace(c: Ctx): SpaceInfo {
  const body = c.body as { name?: unknown; inbox?: unknown; path?: unknown }
  const spaces = c.data.spaces
  let name: string
  let path: string
  if (body.path === undefined || body.path === '') {
    name = checkName(body.name, true)
    const id = newId(c.data, '01FS')
    path = `${LOCAL_DATA_DIR}/spaces/${id}`
    return add(c, id, name, path, body.inbox)
  }
  if (typeof body.path !== 'string' || !/^([/\\]|[A-Za-z]:[/\\])/.test(body.path))
    throw new Refusal(400, 'invalid', 'The path must be absolute.')
  path = folderOf(body.path)
  if (path === '/' || /^[A-Za-z]:$/.test(path)) throw new Refusal(400, 'invalid', 'That is a file system root.')
  if (path === HOME || HOME.startsWith(`${path}/`)) throw new Refusal(400, 'invalid', 'That is your home folder.')
  if (path === LOCAL_DATA_DIR || path.startsWith(`${LOCAL_DATA_DIR}/`) || LOCAL_DATA_DIR.startsWith(`${path}/`))
    throw new Refusal(400, 'invalid', 'That folder is part of the data folder of PetalBook.')
  if (/(^|\/)(missing|nonexistent)(\/|$)/.test(path)) throw new Refusal(400, 'invalid', 'That folder does not exist.')
  if (spaces.some((s) => s.info.path && folderOf(s.info.path) === path))
    throw new Refusal(409, 'exists', 'Another space is kept in that folder.')
  name = checkName(body.name, false) || path.split(/[\\/]/).filter(Boolean).pop() || path
  return add(c, newId(c.data, '01FS'), name, path, body.inbox)
}

function add(c: Ctx, id: string, name: string, path: string, inbox: unknown): SpaceInfo {
  const s = emptySpace({
    id,
    name,
    path,
    ...(managedPath(path) ? { managed: true } : {}),
    personal: c.data.spaces.length === 0,
    ...(typeof inbox === 'string' && inbox.trim() ? { inbox: inbox.trim() } : {}),
  })
  c.data.spaces.push(s)
  return s.info
}

// PATCH /api/spaces/{space}: a name, an inbox, or both.
export function patchLocalSpace(c: Ctx): SpaceInfo {
  const body = c.body as { name?: unknown; inbox?: unknown }
  if (body.name === undefined && body.inbox === undefined)
    throw new Refusal(400, 'invalid', 'Give a name, an inbox, or both.')
  const s = find(c.data.spaces, (x) => x.info.id === c.params.space, 'the space')
  if (body.name !== undefined) s.info.name = checkName(body.name, true)
  if (typeof body.inbox === 'string') s.info.inbox = body.inbox
  return s.info
}

export const localSpaceRoutes: Route[] = [
  [
    'DELETE',
    '/api/spaces/:space',
    (c) => {
      // Only the engine of several spaces takes a space away; a server's spaces are left or deleted elsewhere.
      if (!c.data.auth.local) throw new Refusal(404, 'api_not_found', 'No such route.')
      const s = find(c.data.spaces, (x) => x.info.id === c.params.space, 'the space')
      if (c.query.get('files') === 'delete' && !managedPath(s.info.path))
        throw new Refusal(
          409,
          'external_path',
          'The space is kept in a folder of yours, not one the engine made; its files are left for you to delete.',
        )
      remove(c.data.spaces, s)
      // The oldest one left holds the preferences now.
      if (s.info.personal && c.data.spaces[0]) c.data.spaces[0].info.personal = true
      return reply(204, undefined)
    },
  ],
]
