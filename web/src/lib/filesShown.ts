// The files a page of the server's shows that only the device has (docs/api.md, "A picture or a file").
//
// A page that was read from the server stays with it while it is open, also when the connection goes and its space is with
// the device (lib/deviceSides). A file that is added to it then goes to the device, which sends it on its own. So
//
//   - what names such a file goes to the server only once the server has the file (`filesFirst`);
//   - the device is told which files these texts show, or it would let one go that the server refused (`settleCopy`).

import { toDevice } from '@/api/engine'
import { storedDraftsOf } from '@/editor/draftStore'
import { currentPersonId } from './currentPerson'
import { isHere, isOpen } from './deviceSides'

// Added in this window to a page of the server's: the text that shows it is stored a moment later.
const added = new Map<string, { space: string; page: string }>()

export const noteFileOfPage = (space: string, page: string, path: string): void =>
  void added.set(path.replace(/^\//, ''), { space, page })

const NAMED = /assets\/[^\s"'()<>\\]+/g
const namedIn = (text: string) => new Set([...text.matchAll(NAMED)].map(([path]) => plain(path)))
const plain = (path: string) => {
  try {
    return decodeURIComponent(path)
  } catch {
    return path
  }
}

function shownIn(space: string): string[] {
  const person = currentPersonId()
  const paths = new Set<string>()
  for (const [path, of] of added) {
    if (!isOpen(of.space, of.page)) added.delete(path)
    else if (of.space === space) paths.add(path)
  }
  if (person !== null)
    for (const d of storedDraftsOf(person))
      if (!d.device && d.confirmed === undefined && d.id.split('/')[1] === encodeURIComponent(space))
        namedIn(JSON.stringify(d)).forEach((path) => paths.add(path))
  return [...paths]
}

const HEADERS = { Accept: 'application/json', 'Content-Type': 'application/json' }
const at = (space: string, what: string) => `/copies/${encodeURIComponent(space)}/${what}`

export interface Settled {
  settled?: boolean
  reason?: string
}
/** Has the engine send all it has of a space, and say whether the server has everything. `signal` ends the wait. */
export async function settleCopy(space: string, signal?: AbortSignal): Promise<Settled> {
  const { status, text } = await toDevice({
    method: 'POST',
    path: at(space, 'settle'),
    headers: HEADERS,
    body: JSON.stringify({ shown: shownIn(space) }),
    patient: true,
    signal,
  })
  if (status !== 200) throw new Error(`the engine answered ${status}`)
  return JSON.parse(text) as Settled
}

interface Item {
  page?: string
  path?: string
  held?: string
}
// Those of the files `text` names that only the device has.
async function onlyHere(space: string, text: string): Promise<Item[]> {
  const { status, text: said } = await toDevice({ method: 'GET', path: at(space, 'unsent'), headers: HEADERS })
  if (status === 404) return []
  if (status !== 200) throw new Error(`the engine answered ${status}`)
  const named = namedIn(text)
  return ((JSON.parse(said) as { items?: Item[] }).items ?? []).filter((i) => !i.page && i.path && named.has(i.path))
}

/**
 * Before `text`, of a page of the server's, goes there: has the files it names go first. null: it may go. Else it stays,
 * as a file could not be sent now (`later`), or is not taken (`held`).
 */
export async function filesFirst(space: string, text: string, away: boolean): Promise<'later' | 'held' | null> {
  if (!isHere(space) || text.search(NAMED) < 0) return null
  try {
    if ((await onlyHere(space, text)).length === 0) return null
    if (away) return 'later'
    await settleCopy(space)
    const left = await onlyHere(space, text)
    return left.length === 0 ? null : left.some((i) => i.held) ? 'held' : 'later'
  } catch {
    return 'later'
  }
}

/** `text` is what the page is now: a file that is not in it is not shown there any more. */
export function filesGone(space: string, page: string, text: string): void {
  const named = namedIn(text)
  for (const [path, of] of added) if (of.space === space && of.page === page && !named.has(path)) added.delete(path)
}
