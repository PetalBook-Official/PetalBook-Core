// The files an app showed or opened in a space that is not kept on the device (docs/design/apps.md §9.5), so that a page
// opened before has its pictures and its attachments without a connection too. They are kept beside the pages, on the same
// conditions, and go with them (lib/lastAnswers). A space on the device has its files from the engine, not from here.
//
//   - Kept is what was opened or shown, never a film or a sound, up to 25 MB a file and 200 MB together, what was opened
//     last first; less where the maximum for the downloaded attachments leaves less beside those the engine has.
//   - It is shown only while the server cannot be reached.
//   - A file is not downloaded a second time where the web view still has the answer it showed. What it has not (a file
//     that was saved by a link; an app whose shell caches nothing) is asked for once more, by its version where it is here
//     already, and on a metered connection not at all.
//   - Whatever fails here only means that there is less to show without a connection.

import { API_BASE } from '@/api/client'
import { connection } from '@/api/exchange'
import { nameOf, pathOfFile } from './fileAddress'
import { theFiles } from './fileShelf'
import { asksHere, storageHere } from './engineStorage'
import { filesOfPerson, mostOfFiles, placeOfFiles, roomForFiles, setFileRule, type FileRule } from './lastAnswers'
import { changesAfter, into, isUnder, placeOf, type Since } from './sinceDevice'

const MB = 1024 * 1024
export const MOST_FILE = 25 * MB
const PLAYED = /\.(mp3|m4a|aac|flac|ogg|oga|opus|wav|mp4|m4v|webm|mov|mkv|avi|ogv)$/i

// In ms. `network`: how long the server is left with the download itself before a file is asked for again. `engine`: how
// long what the engine said of its attachments is good for; it measures no more often itself.
export const pacing = { network: 3000, engine: 10 * 60_000 }

/** (The system may say so of a server on this computer too, which answers all the same.) */
export const cannotReach = (): boolean =>
  connection.state() === 'away' || (navigator.onLine === false && connection.state() !== 'good')

// What the web view says of the connection. WebKit says nothing.
function isMetered(): boolean {
  const c = (navigator as { connection?: { type?: string; saveData?: boolean } }).connection
  return c?.saveData === true || c?.type === 'cellular'
}

// --- keeping -------------------------------------------------------------------------------

const coming = new Set<string>()
/** The file at `url`, an address of the server's, was shown or opened. */
export function noteOpened(url: string): void {
  const of = pathOfFile(url, API_BASE)
  if (!of || PLAYED.test(of.path)) return
  const at = url.split(/[?#]/, 1)[0]!
  if (coming.has(at)) return
  coming.add(at)
  void keep(at, of.space, of.path)
    .catch(() => undefined)
    .finally(() => coming.delete(at))
}

/** The server says that it has no such file for this person. */
export function noteGone(url: string): void {
  const of = pathOfFile(url, API_BASE)
  if (of) for (const prefix of filesOfPerson()?.prefixes(of.space) ?? []) void drop(prefix + of.path)
}
const drop = (key: string) =>
  theFiles()
    ?.drop(key)
    .catch(() => undefined)

const ask = (url: string, more: RequestInit) => fetch(url, { credentials: 'same-origin', ...more })
const letGo = (res: Response) => void res.body?.cancel().catch(() => undefined)

async function keep(url: string, space: string, path: string): Promise<void> {
  const place = await placeOfFiles(space)
  const table = theFiles()
  if (!place || !table) return
  await askEngine()
  if (mostOfFiles() === 0) return roomForFiles()
  const key = place.prefix + path
  const had = await table.row(key)
  let res = await ask(url, { cache: 'only-if-cached', mode: 'same-origin' }).catch(() => null)
  if (!res?.ok) {
    if (!had && isMetered()) return
    await new Promise((r) => setTimeout(r, pacing.network))
    if (!place.still() || cannotReach()) return
    res = await ask(url, had?.etag ? { cache: 'no-store', headers: { 'If-None-Match': had.etag } } : {})
  }
  const now = Date.now()
  const etag = res.headers.get('ETag')
  if (had && (res.status === 304 || (res.ok && etag !== null && etag === had.etag))) {
    letGo(res)
    return table.touch(key, { at: now, used: now })
  }
  if ([403, 404, 410].includes(res.status)) return table.drop(key)
  const disposition = res.headers.get('Content-Disposition')
  if (res.status !== 200 || disposition === null) return letGo(res)
  const type = res.headers.get('Content-Type') ?? ''
  const isLarge = Number(res.headers.get('Content-Length') ?? 0) > MOST_FILE
  const data = isLarge || /^(audio|video)\//.test(type) ? null : await bytesOf(res)
  if (data === null || data.byteLength > mostOfFiles()) {
    letGo(res)
    // (What is here is of another version.)
    return had ? table.drop(key) : undefined
  }
  const row = { key, etag, type, name: nameOf(url, disposition), at: now, used: now, bytes: data.byteLength }
  try {
    await table.put(row, data, place.still)
  } catch {
    // The device is full: half of it is let go, which others may need more.
    return roomForFiles(0.5)
  }
  await roomForFiles()
}

// The whole body; null once it is larger than a file may be.
async function bytesOf(res: Response): Promise<ArrayBuffer | null> {
  const reader = res.body?.getReader()
  if (!reader) return res.arrayBuffer()
  const parts: Uint8Array<ArrayBuffer>[] = []
  let size = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) return new Blob(parts).arrayBuffer()
    size += value.byteLength
    if (size > MOST_FILE) {
      void reader.cancel().catch(() => undefined)
      return null
    }
    parts.push(value)
  }
}

// --- showing -------------------------------------------------------------------------------

const folderOf = (path: string) => path.slice(1, Math.max(1, path.lastIndexOf('/')))
// Where a file at `path` may have been kept, before folders were renamed here.
function earlier(path: string, changes: Since[]): string[] {
  const paths = [path]
  let folder = folderOf(path)
  const name = path.slice(path.lastIndexOf('/') + 1)
  for (const c of [...changes].reverse()) {
    if (!('from' in c) || !isUnder(folder, c.to)) continue
    folder = into(folder, c.to, c.from)
    paths.push(`/${folder ? `${folder}/` : ''}${name}`)
  }
  return paths
}

/** Whether there may be a file for this address here, without looking. */
export const mayBeHere = (url: string): boolean =>
  theFiles() !== null && pathOfFile(url, API_BASE) !== null && filesOfPerson() !== null

/** The file that was opened at `url`, an address of the server's; null: it is not here, or was deleted here since. */
export async function fileHere(url: string): Promise<File | null> {
  const of = pathOfFile(url, API_BASE)
  const mine = filesOfPerson()
  const table = theFiles()
  if (!of || !mine || !table) return null
  const { who } = mine
  try {
    for (const prefix of mine.prefixes(of.space))
      for (const path of earlier(of.path, changesAfter(who, of.space, 0))) {
        const row = await table.row(prefix + path)
        if (!row) continue
        const since = changesAfter(who, of.space, row.at)
        if (placeOf(since, '', folderOf(path)) !== folderOf(of.path) || mine.isDeleted(of.space, path, since)) continue
        const kept = await table.get(prefix + path)
        if (!kept || filesOfPerson()?.who !== who) return null
        void table.touch(row.key, { used: Date.now() }).catch(() => undefined)
        return new File([kept.data], kept.name, { type: kept.type })
      }
  } catch {
    // The device's database does not answer.
  }
  return null
}

// --- the room they take --------------------------------------------------------------------

// When the engine was asked last, and for whom.
let askedEngine: { who: string; at: number } | null = null
/** For tests. */
export const forgetEngine = (): void => void (askedEngine = null)
/** What the engine says of its attachments: what they take, and how they are kept. */
export function noteEngine(said: Partial<FileRule>): void {
  const who = filesOfPerson()?.who
  if (who === undefined) return
  setFileRule(said)
  askedEngine = { who, at: Date.now() }
}
// Before a file is kept. While the engine does not answer, what it said last holds.
async function askEngine(): Promise<void> {
  const who = filesOfPerson()?.who
  if (who === undefined || !asksHere()) return
  if (askedEngine?.who === who && Math.abs(Date.now() - askedEngine.at) < pacing.engine) return
  askedEngine = { who, at: Date.now() }
  const said = (await storageHere().catch(() => null))?.attachments
  if (said && filesOfPerson()?.who === who)
    noteEngine({ limit: said.limit, keepDays: said.keepDays ?? 0, bytes: said.bytes })
}

/** What they take here. All of it can be fetched again. */
export async function sizeOfFiles(): Promise<number> {
  const mine = filesOfPerson()
  return (
    (mine &&
      (await theFiles()
        ?.size(`${mine.who}|`)
        .catch(() => 0))) ||
    0
  )
}
/** Removes them all. Resolves to what is free by it. */
export async function clearFiles(): Promise<number> {
  const mine = filesOfPerson()
  const table = theFiles()
  if (!mine || !table) return 0
  const had = await sizeOfFiles()
  await table.drop(`${mine.who}|`)
  return had
}
/** Follows how the engine keeps its attachments (`bytes`: what they take). Resolves to what is free by it. */
export async function keepFilesBy(how: { limit: number; keepDays?: number; bytes: number }): Promise<number> {
  noteEngine({ limit: how.limit, keepDays: how.keepDays ?? 0, bytes: how.bytes })
  const had = await sizeOfFiles()
  await roomForFiles()
  return Math.max(0, had - (await sizeOfFiles()))
}
