// Where shared content goes (docs/design/apps.md §7.11): the first choice, the last one, and what fits where.

import type { SpaceInfo } from '@/api/types'
import { allows, extOf } from './fileTypes'
import { lastingStorage } from './lastingStorage'
import { canWrite } from './permissions'
import { DROP_TEXT_MAX, isPicture, kindOf, lengthOf } from './sharedIn'
import type { SharedFile, SharedItem, ShareTargets, ShareTo } from './shell'

/** What is known of the places of this moment. */
export interface Places {
  // Null: there is no drop area here.
  drop: { maxFile: number; room?: number; days?: 0 | 1 | 7 | 30 } | null
  // Every space the person has here, as the list has them.
  spaces: SpaceInfo[]
  // The largest file of a page, where the server has said it.
  maxFile?: number
}

/** The spaces something shared can go to: with an inbox, and where the person may write. */
export const open = (spaces: SpaceInfo[]) => spaces.filter((s) => !!s.inbox && canWrite(s))

export const sameTo = (a: ShareTo | undefined, b: ShareTo | undefined): boolean =>
  a?.kind === 'drop' ? b?.kind === 'drop' : !!a && b?.kind === 'space' && a.space === b.space && a.folder === b.folder

/** Whether the destination is to be had, as far as the list of spaces says. A folder is looked at when it is saved. */
export const available = (to: ShareTo, places: Places): boolean =>
  to.kind === 'drop' ? places.drop !== null : open(places.spaces).some((s) => s.id === to.space)

/** Files and pictures start at the drop area; text and links at the inbox of the person's own space. */
export function firstChoice(kind: 'files' | 'text', places: Places): ShareTo | undefined {
  if (kind === 'files' && places.drop) return { kind: 'drop' }
  const spaces = open(places.spaces)
  const own = spaces.find((s) => s.personal) ?? spaces[0]
  return own ? { kind: 'space', space: own.id } : places.drop ? { kind: 'drop' } : undefined
}

export interface Remembered {
  files?: ShareTo
  text?: ShareTo
  // Chosen lately, newest first.
  folders?: { space: string; folder: string }[]
}
export const rememberKey = (person: string | null) => `pb.share-to.${person ?? 'local'}`

export function remembered(person: string | null): Remembered {
  try {
    const found = JSON.parse(localStorage.getItem(rememberKey(person)) ?? '{}') as Remembered | null
    return typeof found === 'object' && found !== null ? found : {}
  } catch {
    return {}
  }
}
export function remember(person: string | null, kind: 'files' | 'text', to: ShareTo): void {
  const before = remembered(person)
  let folders = Array.isArray(before.folders) ? before.folders : []
  if (to.kind === 'space' && to.folder !== undefined) {
    const { space, folder } = to
    folders = [{ space, folder }, ...folders.filter((f) => f.space !== space || f.folder !== folder)].slice(0, 5)
  }
  try {
    lastingStorage()?.setItem(rememberKey(person), JSON.stringify({ ...before, [kind]: to, folders }))
  } catch {
    // No room: the next one starts with the first choice.
  }
}

/** What the box starts with for an item. A choice that is not there any more falls back to the first one. */
export function startsWith(item: SharedItem, person: string | null, places: Places): ShareTo | undefined {
  const kind = kindOf(item)
  for (const to of [item.to, remembered(person)[kind]]) if (to && available(to, places)) return to
  return firstChoice(kind, places)
}

export type Misfit = 'too_large' | 'text_long' | 'empty' | 'type'

/** Why the text does not fit there; null when it does. */
export const textMisfit = (text: string, to: ShareTo): Misfit | null =>
  to.kind === 'drop' && lengthOf(text) > DROP_TEXT_MAX ? 'text_long' : null

/**
 * The same of a file. A picture of a page is not judged by its size or type before it was made smaller, or most photos
 * would fail for no reason.
 */
export function fileMisfit(file: SharedFile, to: ShareTo, places: Places): Misfit | null {
  if (to.kind === 'drop') {
    if (file.size === 0) return 'empty'
    return places.drop && file.size > places.drop.maxFile ? 'too_large' : null
  }
  if (isPicture(file)) return null
  const rule = places.spaces.find((s) => s.id === to.space)?.attachmentTypes
  if (!allows(rule, extOf(file.name))) return 'type'
  return places.maxFile !== undefined && file.size > places.maxFile ? 'too_large' : null
}

/** What a shell's own sheet is told (`share.targets`). */
export function targetsFor(person: string | null, places: Places): ShareTargets {
  const spaces = open(places.spaces)
  // The person's own first: a sheet starts with the first.
  const ordered = [...spaces.filter((s) => s.personal), ...spaces.filter((s) => !s.personal)].slice(0, 50)
  const { files, text, folders = [] } = remembered(person)
  const chosen = {
    ...(files && available(files, places) && { files }),
    ...(text && available(text, places) && { text }),
  }
  return {
    ...(places.drop && { drop: places.drop }),
    spaces: ordered.map(({ id, name }) => ({ id, name })),
    folders: folders.filter((f) => ordered.some((s) => s.id === f.space)),
    chosen,
    ...(places.maxFile !== undefined && { maxFile: places.maxFile }),
  }
}
