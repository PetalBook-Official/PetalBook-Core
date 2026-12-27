// What was deleted or moved on the server from this device, which the engine has not fetched yet
// (docs/design/milestones/server-spaces-offline.md §4.3): without a connection the lists are the device's, and would have a
// deleted page still and a moved one in its old place. It is noted here with the server's answer, and applied to what the
// device says until it was with the server long enough after it.

import type { Page } from '@/api/types'
import { draftRef } from '@/editor/draftStore'
import { lastingStorage } from './lastingStorage'

/** The server commits some seconds after a write, so what the device fetched in this time after it may be without it. */
export const COMMITTED = 30_000

export type Change =
  { gone: string[] } | { goneUnder: string } | { moved: string[]; to: string } | { from: string; to: string }
export type Since = Change & { at: number }

const keyOf = (who: string, space: string) => `pb.since.${draftRef(who, space, '')}`

function read(who: string, space: string): Since[] {
  try {
    const list: unknown = JSON.parse(lastingStorage()?.getItem(keyOf(who, space)) ?? '[]')
    return Array.isArray(list) ? (list as Since[]) : []
  } catch {
    return []
  }
}
function write(who: string, space: string, list: Since[]) {
  try {
    if (list.length) lastingStorage()?.setItem(keyOf(who, space), JSON.stringify(list))
    else lastingStorage()?.removeItem(keyOf(who, space))
  } catch {
    // Without room for it the device's lists are as old as its copy.
  }
}

/** `synced`: when the device was last with the server, or 0. */
export function noteSince(who: string, space: string, change: Change, synced: number): void {
  write(who, space, [...sinceOf(who, space, synced), { ...change, at: Date.now() }])
}
/** What the device does not have for sure, in its order. */
export const sinceOf = (who: string, space: string, synced: number): Since[] =>
  read(who, space).filter((c) => c.at + COMMITTED >= synced)
/** The device has these pages by its own doing now, or the server has them again. */
export function forgetSince(who: string, space: string, ids: string[]): void {
  const was = read(who, space)
  const without = (list: string[]) => list.filter((id) => !ids.includes(id))
  const now = was
    .map((c) => ('gone' in c ? { ...c, gone: without(c.gone) } : 'moved' in c ? { ...c, moved: without(c.moved) } : c))
    .filter((c) => !('gone' in c && !c.gone.length) && !('moved' in c && !c.moved.length))
  if (JSON.stringify(now) !== JSON.stringify(was)) write(who, space, now)
}

/** Whether a folder is `of` or in it. */
export const isUnder = (folder: string, of: string): boolean =>
  of === '' || folder === of || folder.startsWith(`${of}/`)
export const into = (folder: string, from: string, to: string): string => to + folder.slice(from.length)

/** The folder of a page now that was in `folder`; null when it was deleted. `made`: when it was made, if on this device. */
export function placeOf(since: Since[], id: string, folder: string, made = 0): string | null {
  let at = folder
  for (const c of since) {
    if ('gone' in c) {
      if (c.gone.includes(id)) return null
    } else if ('moved' in c) {
      if (c.moved.includes(id)) at = c.to
    } else if (made > c.at) continue
    else if ('goneUnder' in c) {
      if (isUnder(at, c.goneUnder)) return null
    } else if (isUnder(at, c.from)) at = into(at, c.from, c.to)
  }
  return at
}
export const inFolder = <T extends Pick<Page, 'folder' | 'path'>>(page: T, folder: string): T =>
  page.folder === folder
    ? page
    : { ...page, folder, path: (folder ? `${folder}/` : '') + page.path.slice(page.path.lastIndexOf('/') + 1) }
