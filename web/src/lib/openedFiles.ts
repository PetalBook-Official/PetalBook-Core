// The files an app showed or opened in a space that is not kept on the device (docs/design/apps.md §9.5), so that a page
// opened before has its pictures and its attachments without a connection too. They are kept beside the pages, on the same
// conditions, and go with them (lib/lastAnswers). A space on the device has its files from the engine, not from here.
//
//   - Kept is what was opened or shown, never a film or a sound, up to 25 MB a file and 200 MB together, what was opened
//     last first; less where the maximum for the downloaded attachments leaves less beside those the engine has.
//   - It is shown only while the server cannot be reached.
//   - A picture is not downloaded a second time where the web view still has the answer it showed. What it has not (an app
//     whose shell caches nothing), and every file opened by a link, of which the web view may have an older version than
//     the one that was opened, is asked for once more, by its version where it is here already. On a metered connection
//     nothing is downloaded for this.
//   - One that is here counts as seen again only when the server says that it is still the same.
//   - Whatever fails here only means that there is less to show without a connection.

import { API_BASE } from '@/api/client'
import { connection } from '@/api/exchange'
import { nameOf, pathOfFile } from './fileAddress'
import { Late, theFiles } from './fileShelf'
import { asksHere, storageHere } from './engineStorage'
import { filesOfPerson, mostOfFiles, placeOfFiles, roomForFiles, setFileRule, type FileRule } from './lastAnswers'
import { changesAfter, into, isUnder, placeOf, type Since } from './sinceDevice'

const MB = 1024 * 1024
export const MOST_FILE = 25 * MB
const PLAYED = /\.(mp3|m4a|aac|flac|ogg|oga|opus|wav|mp4|m4v|webm|mov|mkv|avi|ogv)$/i

// In ms. `network`: how long the server is left with the download itself before a file is asked for again. `engine`: how
// long what the engine said of its attachments is good for; it measures no more often itself. `file`: how long a file may
// take to come.
export const pacing = { network: 3000, engine: 10 * 60_000, file: 5 * 60_000 }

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
/**
 * The file at `url`, an address of the server's, was opened by a link; or it is a picture that was shown (`picture`), with
 * the time since when the server had been asked for it.
 */
export function noteOpened(url: string, picture?: { since: number }): void {
  const of = pathOfFile(url, API_BASE)
  if (!of || PLAYED.test(of.path)) return
  const at = url.split(/[?#]/, 1)[0]!
  const what = `${picture ? 'picture' : 'link'}:${at}`
  if (coming.has(what)) return
  coming.add(what)
  void keep(at, of.space, of.path, picture?.since)
    .catch(() => undefined)
    .finally(() => coming.delete(what))
}

/** The server says that it has no such file for this person. */
export function noteGone(url: string): void {
  const of = pathOfFile(url, API_BASE)
  if (!of) return
  for (const prefix of filesOfPerson()?.prefixes(of.space) ?? [])
    void theFiles()
      ?.remove(prefix + of.path)
      .catch(() => undefined)
}

// A page may have dozens of pictures, and each file is held in memory: two at a time are fetched and written, and two read.
function turns(most: number) {
  let busy = 0
  const waiting: (() => void)[] = []
  return async <T>(work: () => Promise<T>): Promise<T> => {
    if (busy < most) busy++
    else await new Promise<void>((go) => waiting.push(go))
    try {
      return await work()
    } finally {
      // The place goes to the next one, if any.
      const next = waiting.shift()
      if (next) next()
      else busy--
    }
  }
}
const inTurn = turns(2)
const toRead = turns(2)

const ask = (url: string, more: RequestInit) =>
  fetch(url, { credentials: 'same-origin', signal: AbortSignal.timeout(pacing.file), ...more })
const letGo = (res: Response) => void res.body?.cancel().catch(() => undefined)

async function keep(url: string, space: string, path: string, since?: number): Promise<void> {
  const place = await placeOfFiles(space)
  const table = theFiles()
  if (!place || !table) return
  await askEngine()
  if (mostOfFiles() === 0) return roomForFiles()
  const key = place.prefix + path
  // `at`: when the server was asked, so that what is deleted or moved here while the file comes is later than it.
  const store = async (res: Response, at: number) => {
    const row = await rowOf(res, url)
    // (What is here is of another version.)
    if (!row) return table.remove(key)
    try {
      await table.put({ ...row, key, at, used: Date.now() }, row.data, place.still)
    } catch (e) {
      if (e instanceof Late) throw e
      // The device is full: half of it is let go, which others may need more.
      return roomForFiles(0.5)
    }
    await roomForFiles()
  }

  const fromCache = () => ask(url, { cache: 'only-if-cached', mode: 'same-origin' }).catch(() => null)
  // The version the web view has the answer of, where that is not the one here.
  let shown: string | null = null
  if (since !== undefined) {
    const isDone = await inTurn(async () => {
      const had = await table.row(key)
      const res = await fromCache()
      if (!res?.ok) return false
      if (!had) return store(res, since).then(() => true)
      letGo(res)
      // The web view may have shown it from its memory, without asking the server.
      const who = filesOfPerson()?.who
      shown = res.headers.get('ETag')
      const isSame = had.etag !== null && shown === had.etag
      if (!isSame || who === undefined || changesAfter(who, space, had.at).length > 0) return false
      return table.touch(key, { used: Date.now() }).then(() => true)
    })
    if (isDone) return
  }

  if (isMetered() && !(await table.row(key))) return
  await new Promise((r) => setTimeout(r, pacing.network))
  await inTurn(async () => {
    if (!place.still() || cannotReach()) return
    const had = await table.row(key)
    const at = Date.now()
    const res = await ask(url, had?.etag ? { cache: 'no-store', headers: { 'If-None-Match': had.etag } } : {})
    const isSame = res.status === 304 || (res.ok && !!had?.etag && res.headers.get('ETag') === had.etag)
    if (had && isSame) {
      letGo(res)
      return table.touch(key, { at, used: Date.now() })
    }
    // The server says that the one that was shown is its own: it is not downloaded again.
    if (res.ok && shown !== null && res.headers.get('ETag') === shown) {
      const again = await fromCache()
      if (again?.ok && again.headers.get('ETag') === shown) {
        letGo(res)
        return store(again, at)
      }
    }
    if ([403, 404, 410].includes(res.status) || (res.ok && isMetered())) {
      letGo(res)
      return table.remove(key)
    }
    if (res.status === 200 && res.headers.has('Content-Disposition')) return store(res, at)
    letGo(res)
  })
}

// What is kept of an answer; null where such a file is not kept.
async function rowOf(res: Response, url: string) {
  const type = res.headers.get('Content-Type') ?? ''
  const length = Number(res.headers.get('Content-Length') ?? 0)
  const most = Math.min(MOST_FILE, mostOfFiles())
  const disposition = res.headers.get('Content-Disposition')
  const isKept = disposition !== null && length <= most && !/^(audio|video)\//.test(type)
  const data = isKept ? await bytesOf(res, length, most) : null
  if (data === null) {
    letGo(res)
    return null
  }
  return { etag: res.headers.get('ETag'), type, name: nameOf(url, disposition!), bytes: data.byteLength, data }
}

// The whole body, written where it stays as it comes: `length` is what the server said it is, or 0. Null once it is larger
// than a file may be.
async function bytesOf(res: Response, length: number, most: number): Promise<ArrayBuffer | null> {
  const reader = res.body?.getReader()
  if (!reader) {
    const data = await res.arrayBuffer()
    return data.byteLength > most ? null : data
  }
  let all = new Uint8Array(length || 64 * 1024)
  let size = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) return size === all.length ? all.buffer : all.buffer.slice(0, size)
    const end = size + value.byteLength
    if (end > most) {
      void reader.cancel().catch(() => undefined)
      return null
    }
    if (end > all.length) {
      const more = new Uint8Array(Math.min(most, Math.max(end, all.length * 2)))
      more.set(all.subarray(0, size))
      all = more
    }
    all.set(value, size)
    size = end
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
        // (The time limit is of the read itself, so it begins with its turn.)
        const kept = await toRead(() => table.get(prefix + path))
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
export const sizeOfFiles = (): Promise<number> => measured().catch(() => 0)
async function measured(): Promise<number> {
  const mine = filesOfPerson()
  return (mine && (await theFiles()?.size(`${mine.who}|`))) || 0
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
  const had = await measured()
  await roomForFiles()
  return Math.max(0, had - (await measured()))
}
