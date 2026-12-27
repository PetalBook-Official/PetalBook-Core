// What this person deleted or moved from this device, in its order, for each space (docs/design/apps.md §9.5,
// docs/design/milestones/server-spaces-offline.md §4.3). An answer from before such a change does not know of it. It is
// noted once, when the server or the device has taken it, and applied whenever an older answer is read; no answer is
// written anew for it:
//   - what the engine says of a kept space, until it was with the server long enough after the change (`sinceOf`);
//   - the answers kept for a start without a connection, each by the time it came (`changesAfter`, lib/lastAnswers).

import type { Page } from '@/api/types'
import { draftRef } from '@/editor/draftStore'
import { lastingStorage } from './lastingStorage'

/** The server commits some seconds after a write, so what the device fetched in this time after it may be without it. */
export const COMMITTED = 30_000

export type Change =
  { gone: string[] } | { goneUnder: string } | { moved: string[]; to: string } | { from: string; to: string }
// `here`: the device took it, and what it says since has it. `cut`: no change, but that those up to then are forgotten.
export type Since = Change & { at: number; here?: true; cut?: true }

// More is not remembered, in changes and in pages they name. An answer from before what was forgotten stays as it came.
const MOST = 500
const MOST_NAMED = 5000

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

let lastTaken = 0
/**
 * A change as it is taken now. An answer that came in this same millisecond is from before it, and so is a change that
 * was taken in it: each has a time of its own.
 */
export function takenNow(change: Change, here: boolean): Since {
  const now = Date.now() + 1
  lastTaken = lastTaken >= now && lastTaken < now + 1000 ? lastTaken + 1 : now
  return { ...change, at: lastTaken, ...(here ? { here } : {}) }
}
const named = (c: Change) => ('gone' in c ? c.gone : 'moved' in c ? c.moved : [])
export function noteSince(who: string, space: string, change: Since): void {
  const list = [...read(who, space), change]
  let count = list.reduce((n, c) => n + named(c).length, 0)
  let from = 0
  while (from < list.length - 1 && (list.length - from > MOST || count > MOST_NAMED))
    count -= named(list[from++]).length
  write(who, space, from ? [{ gone: [], at: list[from - 1].at, cut: true }, ...list.slice(from)] : list)
}
/** The person may not read the space any more. */
export const forgetChanges = (who: string, space: string): void => write(who, space, [])

/**
 * What the device does not have for sure, in its order. `synced`: when it was last with the server, or 0. Those it took
 * itself are among them: they say which earlier ones are over.
 */
export function sinceOf(who: string, space: string, synced: number): Since[] {
  const list = read(who, space).filter((c) => !c.cut && c.at + COMMITTED >= synced)
  return list.some((c) => !c.here) ? list : []
}
// One of a time that is still to come was noted while the clock was wrong. Which answers are from before it cannot be
// told, so they are shown as they came: a page that was restored since would stay away until then.
const isToCome = (c: Since) => c.at > Date.now() + 2000
/** Every change, whoever took it. */
export const allChanges = (who: string, space: string): Since[] =>
  read(who, space)
    .filter((c) => !c.cut && !isToCome(c))
    .map((c) => ({ ...c, here: undefined }))
/** What an answer of the time `at` does not know of. */
export function changesAfter(who: string, space: string, at: number): Since[] {
  const isForgotten = read(who, space).some((c) => c.cut && c.at > at && !isToCome(c))
  return isForgotten ? [] : allChanges(who, space).filter((c) => c.at > at)
}

/** Whether a folder is `of` or in it. */
export const isUnder = (folder: string, of: string): boolean =>
  of === '' || folder === of || folder.startsWith(`${of}/`)
export const into = (folder: string, from: string, to: string): string => to + folder.slice(from.length)

/**
 * The folder of a page now that was in `folder`; null when it was deleted. `made`: when it was made, if on this device.
 * The last change that names the page says where it was then, whatever came before: it may have been restored.
 */
export function placeOf(since: Since[], id: string, folder: string, made = 0): string | null {
  const last = since.findLastIndex((c) => named(c).includes(id))
  const by = last < 0 || since[last].here ? null : since[last]
  if (by && 'gone' in by) return null
  let at = by && 'moved' in by ? by.to : folder
  for (const c of since.slice(last + 1)) {
    if (c.here || made >= c.at) continue
    if ('goneUnder' in c) {
      if (isUnder(at, c.goneUnder)) return null
    } else if ('from' in c && isUnder(at, c.from)) at = into(at, c.from, c.to)
  }
  return at
}
export const inFolder = <T extends Pick<Page, 'folder' | 'path'>>(page: T, folder: string): T =>
  page.folder === folder
    ? page
    : { ...page, folder, path: (folder ? `${folder}/` : '') + page.path.slice(page.path.lastIndexOf('/') + 1) }
