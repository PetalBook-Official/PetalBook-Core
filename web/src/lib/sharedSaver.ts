// Saving what another app shared (docs/design/apps.md §7.11): the journal of an item under `pb.shared.<id>`, and the
// steps that put it in the drop area or make a page of it. The app may be ended after any of them: what was begun is
// looked up before anything is sent again, and `share.done` comes last. Nothing is saved unasked but an item the person
// has seen and pressed Save for.

import { api, ApiError, spaceApi } from '@/api/client'
import { connection } from '@/api/exchange'
import type { CreatePageInput, DropInput, DropItem, Page, PageSummary, SpaceInfo } from '@/api/types'
import { writeIds, type WriteId } from '@/api/writeIds'
import { clock } from './clock'
import { whereAnswered } from './deviceCopies'
import { isHere } from './deviceSides'
import { allows, extOf } from './fileTypes'
import { failureText } from './failure'
import { browserCodec } from './imageCompress'
import { lastingStorage } from './lastingStorage'
import { preparePicture } from './preparePicture'
import { allowedByRefusal } from './refusedTypes'
import { available, fileMisfit, sameTo, textMisfit, type Places } from './shareTo'
import { dropPiece, fileLine, isPicture, pageText, type DropPiece } from './sharedIn'
import { doneShared, inDevicePlace, sharedFileAddress, type SharedFile, type SharedItem, type ShareTo } from './shell'
import { tzOffset } from './templates'
import { getUploadOriginal } from './uploadPrefs'

export type WhyKind =
  // Something was changed, or the sending was stopped: Save says when it goes on.
  | 'held'
  | 'choose'
  | 'no_drop'
  | 'gone_space'
  | 'folder_gone'
  | 'page_gone'
  | 'too_large'
  | 'text_long'
  | 'empty'
  | 'type'
  | 'unreadable'
  | 'drop_full'
  | 'nothing'
  // A page may be there already: only the person knows.
  | 'maybe'
  | 'refused'
  | 'storage'
export interface Why {
  is: WhyKind
  // Which part: 't' for the text, else the number of the file.
  el?: string
  // The server's words, or a folder.
  said?: string
  // Of `maybe`: where it may be.
  at?: ShareTo
}

interface PageSave {
  to: ShareTo & { kind: 'space' }
  // The page was asked for and no answer is noted.
  write?: { id: string; at: number; instance: string | null; device: boolean; input: CreatePageInput }
  page?: string
  // It was made on this device.
  device?: boolean
  // The text the page was made with.
  made?: string
  // Files that are uploaded and not yet in the page.
  lines: Record<string, string>
}

export interface Journal {
  // Whose it is: an item that came while nobody was signed in belongs to whoever saw it first.
  who?: string
  // It has opened by itself once.
  seen?: boolean
  // Save was pressed: it goes without being asked again.
  go?: boolean
  // Why it waits for the person.
  why?: Why
  // The text, where the person changed it.
  text?: string
  to?: ShareTo
  // Parts that go elsewhere than `to`.
  alt?: Record<string, ShareTo>
  gone?: Record<string, 'saved' | 'dropped'>
  // Parts of the drop area that were sent with no answer noted.
  sent?: Record<string, true>
  // Under which key the text goes to the drop area: the next one for each text that finds another under its key.
  nth?: number
  // Where the parts that arrived are.
  where?: Record<string, { to: ShareTo; page?: string }>
  pages?: Record<string, PageSave>
  // Saving began.
  started?: boolean
  done?: boolean
}

export const SHARED_KEY = 'pb.shared.'
export function readJournal(id: string): Journal {
  try {
    const found = JSON.parse(localStorage.getItem(SHARED_KEY + id) ?? '{}') as Journal | null
    return typeof found === 'object' && found !== null ? found : {}
  } catch {
    return {}
  }
}
/** Throws where it cannot be kept: nothing is sent that could not be told of afterwards. */
export function writeJournal(id: string, journal: Journal): void {
  const storage = lastingStorage()
  if (!storage) throw new Error('no storage')
  storage.setItem(SHARED_KEY + id, JSON.stringify(journal))
}
// The pages of the finished items, newest first: two items with the same text are two pages, so a page that is looked
// for is none of these, nor one that another item's journal names. (`#` is in no item's id.)
const MADE_KEY = `${SHARED_KEY}#made`
const finished = (): string[] => {
  try {
    const found = JSON.parse(localStorage.getItem(MADE_KEY) ?? '[]') as unknown
    return Array.isArray(found) ? found.map(String) : []
  } catch {
    return []
  }
}
/** The pages that are of other items than `item`. */
export function madePages(item = ''): string[] {
  const found = finished()
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i) ?? ''
      if (!key.startsWith(SHARED_KEY) || key === MADE_KEY || key === SHARED_KEY + item) continue
      for (const p of Object.values(readJournal(key.slice(SHARED_KEY.length)).pages ?? {}))
        if (p.page) found.push(p.page)
    }
  } catch {
    // What was read is what is known.
  }
  return found
}
export function noteMadePages(pages: string[]): void {
  const next = [...new Set([...pages, ...finished()])].slice(0, 100)
  lastingStorage()?.setItem(MADE_KEY, JSON.stringify(next))
}

export function removeJournal(id: string): void {
  try {
    lastingStorage()?.removeItem(SHARED_KEY + id)
  } catch {
    // It says `done`, or names an item that is gone.
  }
}

// --- what is in an item ------------------------------------------------------------------------

export const textOf = (item: SharedItem, j: Journal) => pageText(item, j.text)
/** Its parts: 't' for the text with its link, then the files by their numbers. */
export const partsOf = (item: SharedItem, j: Journal): string[] => [
  ...(textOf(item, j) === '' ? [] : ['t']),
  ...item.files.map((f) => String(f.n)),
]
export const pendingOf = (item: SharedItem, j: Journal): string[] => partsOf(item, j).filter((el) => !j.gone?.[el])
export const toOf = (item: SharedItem, j: Journal, el: string): ShareTo | undefined =>
  j.alt?.[el] ?? j.to ?? (item.checked ? item.to : undefined)
const fileOf = (item: SharedItem, el: string) => item.files.find((f) => String(f.n) === el)!
export const dropKey = (item: SharedItem, el: string, nth = 1) => `${item.id}-${el}${nth > 1 ? `-${nth}` : ''}`

/** Why a part cannot go where it is meant to; null when nothing speaks against it. */
export function misfitOf(item: SharedItem, j: Journal, el: string, places: Places): Why | null {
  const to = toOf(item, j, el)
  if (!to) return { is: 'choose', el }
  if (!available(to, places)) return { is: to.kind === 'drop' ? 'no_drop' : 'gone_space', el }
  const is = el === 't' ? textMisfit(dropPieceWords(item, j), to) : fileMisfit(fileOf(item, el), to, places)
  return is ? { is, el } : null
}
const dropPieceWords = (item: SharedItem, j: Journal) => {
  const piece = dropPiece(item, j.text)
  return piece?.kind === 'text' ? piece.text : ''
}

/** Save was pressed. After "this may already be saved" that is the word to make it again. */
export function pressSave(journal: Journal): Journal {
  const { why, pages, sent, ...rest } = journal
  const again = why?.is === 'maybe'
  const kept = Object.entries(pages ?? {}).filter(([, p]) => !again || !p.write || (why.at && !sameTo(why.at, p.to)))
  return {
    ...rest,
    go: true,
    ...(pages && { pages: Object.fromEntries(kept) }),
    ...(sent && !(again && why.at?.kind === 'drop') && { sent }),
  }
}

/** Whether it goes by itself: seen by the person, and nothing speaks against it since. */
export const goesByItself = (item: SharedItem, j: Journal): boolean => !!j.done || (!j.why && (!!j.go || item.checked))

export interface Saved {
  to: ShareTo
  page?: string
}

// --- the steps ---------------------------------------------------------------------------------

export interface SaveDeps {
  read: (id: string) => Journal
  write: (id: string, journal: Journal) => void
  remove: (id: string) => void
  // The pages of other items than this one, and those of a finished one are noted.
  made: (item: string) => string[]
  noteMade: (pages: string[]) => void
  done: (id: string) => Promise<boolean>
  places: () => Places
  // Whether this is still the person's page that began it.
  stopped: () => boolean
  file: (item: SharedItem, file: SharedFile, signal?: AbortSignal) => Promise<Blob>
  // A picture as it goes into a page: null or a throw where it cannot be made one.
  prepare: (file: File, rule: SpaceInfo['attachmentTypes']) => Promise<{ blob: Blob; name: string } | null>
  dropByKeys: (keys: string[], signal?: AbortSignal) => Promise<DropItem[]>
  // Answers the item that has the key, which may be one that was there.
  dropAdd: (input: DropInput, signal?: AbortSignal) => Promise<DropItem>
  dropUpload: (
    file: Blob,
    name: string,
    key: string,
    signal?: AbortSignal,
    onProgress?: (loaded: number, total: number) => void,
  ) => Promise<unknown>
  // Before anything is written into a space: an app that keeps it may have to write on the device.
  reach: (space: string) => Promise<void>
  folders: (space: string) => Promise<string[]>
  // The newest pages of a folder.
  pages: (space: string, folder: string) => Promise<PageSummary[]>
  getPage: (space: string, page: string) => Promise<Page>
  createPage: (space: string, input: CreatePageInput, write: WriteId) => Promise<Page>
  savePage: (space: string, page: Page, body: string) => Promise<unknown>
  upload: (space: string, page: string, file: Blob, name: string, signal?: AbortSignal) => Promise<{ path: string }>
  instance: () => string | null
  // Whether the space is written on this device, whose engine knows the id of a write as the server does.
  onDevice: (space: string) => boolean
  now: () => number
}

export type Outcome =
  | { state: 'done'; saved: Saved[] }
  // No connection, or the server asks to wait: after so many seconds, where it says.
  | { state: 'wait'; after?: number; files?: boolean }
  | { state: 'ask'; why: Why }
  | { state: 'stopped' }

export interface SaveOptions {
  signal?: AbortSignal
  // Which part of how many is on its way, and how far its file is.
  onProgress?: (at: number, of: number, fraction: number) => void
}

class Stopped extends Error {}
class Ask extends Error {
  readonly why: Why
  constructor(why: Why) {
    super(why.is)
    this.why = why
  }
}
class NoStorage extends Error {}

// The server's write ids are kept for so long (api/writeIds).
const KNOWN_MS = 10 * 60_000
// How much the clock of the device and that of the server may differ, when a page is looked for.
const CLOCKS_MS = 5 * 60_000

export async function saveShared(item: SharedItem, deps: SaveDeps, options: SaveOptions = {}): Promise<Outcome> {
  const run = new Run(item, deps, options)
  try {
    return await run.all()
  } catch (e) {
    if (e instanceof Stopped || options.signal?.aborted || deps.stopped()) return { state: 'stopped' }
    if (e instanceof NoStorage) return { state: 'ask', why: { is: 'storage' } }
    const outcome = outcomeOf(e)
    if (outcome.state === 'ask') {
      try {
        run.keep((j) => {
          j.why = outcome.why
          delete j.seen
        })
      } catch (failed) {
        if (failed instanceof Stopped) return { state: 'stopped' }
        return { state: 'ask', why: { is: 'storage' } }
      }
    }
    return outcome
  }
}

function outcomeOf(e: unknown): Extract<Outcome, { state: 'wait' | 'ask' }> {
  if (e instanceof Ask) return { state: 'ask', why: e.why }
  if (!(e instanceof ApiError)) return { state: 'ask', why: { is: 'refused', said: failureText(e) } }
  if (e.status === 0 || [401, 408, 426, 502, 504].includes(e.status) || e.code === 'online_only')
    return { state: 'wait' }
  if (e.status === 429 || e.status === 503)
    return { state: 'wait', after: e.retryAfter ?? e.waits, files: e.code === 'temporarily_unavailable' }
  return { state: 'ask', why: { is: 'refused', said: failureText(e) } }
}
// Asked again it would say the same.
const refusedForGood = (e: unknown): e is ApiError => e instanceof ApiError && outcomeOf(e).state === 'ask'
// The server answered that nothing was made.
const refusedOutright = (e: unknown) =>
  e instanceof ApiError && (e.lost === 'notSent' || (e.status >= 400 && e.status < 500 && e.code !== 'already_done'))

// Whether an item of the drop area is this text or link. (Half a character arrives as U+FFFD.)
const whole = (text = '') => text.replace(/\p{Surrogate}/gu, '\uFFFD')
const isPiece = (piece: DropPiece | null, x: DropItem) =>
  piece?.kind === x.kind &&
  (piece.kind === 'text' ? whole(piece.text) === whole(x.text) : whole(piece.url) === whole(x.url))

// What a person says of an item, which any window can change.
const said = (j: Journal) => JSON.stringify([!!j.go, !!j.done, j.text, j.to, j.alt])

class Run {
  private j: Journal
  private at = 0
  private of = 0
  private readonly item: SharedItem
  private readonly deps: SaveDeps
  private readonly options: SaveOptions
  constructor(item: SharedItem, deps: SaveDeps, options: SaveOptions) {
    this.item = item
    this.deps = deps
    this.options = options
    this.j = deps.read(item.id)
  }

  private live() {
    if (this.options.signal?.aborted || this.deps.stopped()) throw new Stopped()
  }
  keep(change: (j: Journal) => void) {
    // Changed, held or deleted in another window: this run ends as if the app had, and what is said there stays.
    if (said(this.deps.read(this.item.id)) !== said(this.j)) throw new Stopped()
    change(this.j)
    try {
      this.deps.write(this.item.id, this.j)
    } catch {
      throw new NoStorage()
    }
  }
  // Everything that leaves the page goes through here: not after it was stopped, and not for another person.
  private async out<T>(work: () => Promise<T>): Promise<T> {
    this.live()
    const answer = await work()
    this.live()
    return answer
  }

  async all(): Promise<Outcome> {
    const { item, deps } = this
    if (this.j.done) return this.finish()
    if (!goesByItself(item, this.j)) return { state: 'ask', why: this.j.why ?? { is: 'held' } }
    // Of an item that was checked nothing may be known: it is looked up like what was sent.
    const fresh = !this.j.started
    const unknown =
      fresh && item.checked ? pendingOf(item, this.j).filter((el) => toOf(item, this.j, el)?.kind === 'drop') : []
    if (fresh)
      this.keep((j) => {
        j.started = true
        j.go = true
        if (!j.to && item.checked) j.to = item.to
        if (unknown.length) j.sent = { ...j.sent, ...Object.fromEntries(unknown.map((el) => [el, true as const])) }
      })
    await this.sentBefore(unknown)
    await this.leftPages()
    const pending = pendingOf(item, this.j)
    if (pending.length === 0) {
      // Nothing was ever there to save: an item is not deleted without a word.
      if (!Object.keys(this.j.gone ?? {}).length) throw new Ask({ is: 'nothing' })
      return this.finish()
    }
    // Nothing is split without a press: one part that does not fit holds them all.
    for (const el of pending) {
      const why = misfitOf(item, this.j, el, deps.places())
      if (why) throw new Ask(why)
    }
    this.of = pending.length
    const inDrop = pending.filter((el) => toOf(item, this.j, el)!.kind === 'drop')
    // The files last to first and the text at the end: the list, newest first, shows them in their order.
    for (const el of [...inDrop.filter((el) => el !== 't').reverse(), ...inDrop.filter((el) => el === 't')])
      await this.drop(el)
    const groups = new Map<string, { to: ShareTo & { kind: 'space' }; parts: string[] }>()
    for (const el of pending) {
      const to = toOf(item, this.j, el)!
      if (to.kind !== 'space') continue
      const key = `${to.space}/${to.folder ?? ''}${to.folder === undefined ? '*' : ''}`
      const group = groups.get(key) ?? { to, parts: [] }
      group.parts.push(el)
      groups.set(key, group)
    }
    for (const [key, group] of groups) await this.page(key, group.to, group.parts)
    return this.finish()
  }

  private async finish(): Promise<Outcome> {
    const saved: Saved[] = []
    for (const [el, at] of Object.entries(this.j.where ?? {}))
      if (this.j.gone?.[el] === 'saved' && !saved.some((s) => sameTo(s.to, at.to) && s.page === at.page)) saved.push(at)
    this.keep((j) => {
      j.done = true
    })
    const made = Object.values(this.j.pages ?? {}).flatMap((p) => (p.page ? [p.page] : []))
    try {
      if (made.length) this.deps.noteMade(made)
    } catch {
      // Until it is noted the journal names them.
      throw new NoStorage()
    }
    this.live()
    if (await this.deps.done(this.item.id)) this.deps.remove(this.item.id)
    return { state: 'done', saved }
  }

  private arrived(el: string, to: ShareTo, page?: string) {
    this.keep((j) => {
      j.gone = { ...j.gone, [el]: 'saved' }
      j.where = { ...j.where, [el]: { to, ...(page && { page }) } }
      if (j.sent) delete j.sent[el]
    })
    this.at++
    this.options.onProgress?.(this.at, this.of, 0)
  }

  // A part that was sent without an answer is looked up before anything else is done with it, also before it goes
  // somewhere else. So is every part of an item that was checked and of which nothing is known.
  private async sentBefore(unknown: string[]) {
    const { item } = this
    const marked = pendingOf(item, this.j).filter((el) => this.j.sent?.[el])
    const keysOf = (el: string) =>
      Array.from({ length: el === 't' ? (this.j.nth ?? 1) : 1 }, (_, i) => dropKey(item, el, i + 1))
    const keys = marked.flatMap(keysOf)
    const found: DropItem[] = []
    try {
      for (let i = 0; i < keys.length; i += 25)
        found.push(...(await this.out(() => this.deps.dropByKeys(keys.slice(i, i + 25), this.options.signal))))
    } catch (e) {
      this.live()
      if (!refusedForGood(e)) throw e
      // It will never say. What goes elsewhere may be there twice then, and what goes there is refused.
      if (marked.some((el) => toOf(item, this.j, el)?.kind !== 'drop'))
        throw new Ask({ is: 'maybe', at: { kind: 'drop' } })
      if (unknown.length)
        this.keep((j) => {
          for (const el of unknown) delete j.sent![el]
        })
      throw e.status === 403 ? new Ask({ is: 'no_drop' }) : e
    }
    for (const el of marked) {
      const there = found.filter((x) => keysOf(el).includes(x.key ?? ''))
      // (A text that was changed since is not there with the old one.)
      if (el !== 't' || this.j.text === undefined ? there.length : there.some((x) => isPiece(this.piece(), x)))
        this.arrived(el, { kind: 'drop' })
      else if (there.some((x) => x.key === this.textKey())) this.nextKey()
    }
  }

  private piece = () => dropPiece(this.item, this.j.text)
  private textKey = () => dropKey(this.item, 't', this.j.nth)
  private nextKey() {
    this.keep((j) => {
      j.nth = (j.nth ?? 1) + 1
    })
  }

  private known(space: string, write: NonNullable<PageSave['write']>): boolean {
    const ago = this.deps.now() - write.at
    if (ago < 0 || ago >= KNOWN_MS) return false
    if (write.device) return this.deps.onDevice(space)
    return write.instance !== null && write.instance === this.deps.instance()
  }

  // A page with exactly this text, made since then, in that folder.
  private async lookFor(space: string, folder: string, body: string, since: number): Promise<Page | null> {
    // (With no text every empty page would be it.)
    if (body.trim() === '') return null
    const list = await this.out(() => this.deps.pages(space, folder))
    const others = this.deps.made(this.item.id)
    const recent = list
      .filter((p) => p.untitled && !others.includes(p.id) && Date.parse(p.created ?? p.updated) >= since - CLOCKS_MS)
      .slice(0, 10)
    for (const summary of recent) {
      const page = await this.out(() => this.deps.getPage(space, summary.id)).catch((e: unknown) => {
        // Deleted since it was listed.
        if (e instanceof ApiError && e.status === 404) return null
        throw e
      })
      if (page?.body.trimEnd() === body.trimEnd()) return page
    }
    return null
  }

  private found(key: string, page: string) {
    this.keep((j) => {
      const p = j.pages![key]
      p.page = page
      p.made = p.write!.input.body ?? ''
      p.device = p.write!.device
      delete p.write
    })
  }

  // A page that was asked for where nothing goes any more (the person chose another place since).
  private async leftPages() {
    const { item, deps } = this
    for (const [key, p] of Object.entries(this.j.pages ?? {})) {
      if (!p.write || pendingOf(item, this.j).some((el) => sameTo(toOf(item, this.j, el), p.to))) continue
      const { input, at } = p.write
      let page: Page | null = null
      try {
        await this.out(() => deps.reach(p.to.space))
        page = await this.lookFor(p.to.space, input.folder ?? '', input.body ?? '', at)
      } catch (e) {
        this.live()
        if (!refusedForGood(e)) throw e
        // A space that is gone took the page with it. Else it may be there, and nobody can look.
        if (e.status !== 404 || deps.places().spaces.some((s) => s.id === p.to.space))
          throw new Ask({ is: 'maybe', at: p.to })
      }
      if (page) {
        const made = input.body ?? ''
        this.found(key, page.id)
        // (A text that was changed since goes where the person chose.)
        if (made && made === textOf(item, this.j) && !this.j.gone?.t) this.arrived('t', p.to, page.id)
      } else
        this.keep((j) => {
          delete j.pages![key]
        })
    }
  }

  private async page(key: string, to: ShareTo & { kind: 'space' }, parts: string[]) {
    const { item, deps } = this
    const space = deps.places().spaces.find((s) => s.id === to.space)!
    const folder = to.folder ?? space.inbox
    await this.out(() => deps.reach(to.space))
    let p = this.j.pages?.[key]
    const text = parts.includes('t') ? textOf(item, this.j) : ''

    if (!p?.page && p?.write) {
      const there = await this.lookFor(to.space, folder, p.write.input.body ?? '', p.write.at)
      if (there) this.found(key, there.id)
      else if (!this.known(to.space, p.write)) throw new Ask({ is: 'maybe', at: to })
    }
    p = this.j.pages?.[key]
    if (!p?.page) {
      let write = p?.write
      // (A folder that was renamed or deleted is not made again.)
      if (!write && to.folder) {
        const folders = await this.out(() => deps.folders(to.space))
        if (!folders.includes(to.folder)) throw new Ask({ is: 'folder_gone', said: to.folder })
      }
      // (What was checked may have been saved by a run of which nothing is left.)
      if (!write && item.checked) {
        const there = await this.lookFor(to.space, folder, text, item.at)
        if (there) {
          this.keep((j) => {
            j.pages = { ...j.pages, [key]: { to, page: there.id, made: text, lines: {} } }
          })
        }
      }
      if (!this.j.pages?.[key]?.page) {
        const first = !write
        const id = writeIds.given(
          write ? { id: write.id, since: clock.now() - (deps.now() - write.at) } : null,
          write && !write.device ? 'here' : null,
        )
        if (!write) {
          write = {
            id: id.id,
            at: deps.now(),
            instance: deps.instance(),
            device: deps.onDevice(to.space),
            input: { folder, body: text, tz: tzOffset() },
          }
          const noted = write
          this.keep((j) => {
            j.pages = { ...j.pages, [key]: { to, write: noted, lines: {} } }
          })
        }
        const input = write.input
        try {
          const page = await this.out(() => deps.createPage(to.space, input, id))
          this.found(key, page.id)
        } catch (e) {
          if (first && refusedOutright(e))
            this.keep((j) => {
              delete j.pages![key]
            })
          throw e
        }
      }
    }
    p = this.j.pages![key]
    const page = p.page!
    // The text the page was made with has arrived.
    if (text && p.made === text && !this.j.gone?.t) this.arrived('t', to, page)

    let refused: Why | null = null
    try {
      for (const el of parts) {
        if (el === 't' || this.j.pages![key].lines[el]) continue
        try {
          const line = await this.upload(to, page, fileOf(item, el))
          this.keep((j) => {
            j.pages![key].lines[el] = line
          })
        } catch (e) {
          // One file that the space will not take does not keep the others out.
          if (!(e instanceof Ask) || e.why.is === 'page_gone') throw e
          refused ??= e.why
        }
      }
      await this.intoPage(key, to, page, parts.includes('t') && !this.j.gone?.t ? textOf(item, this.j) : '')
    } catch (e) {
      // The page was deleted before all was in it: it is made again where the person says.
      if (e instanceof ApiError && e.status === 404) {
        // Made on this device, and the server does not have it yet: it is not gone.
        if (this.j.pages![key].device && !deps.onDevice(to.space)) throw new ApiError(0, 'network', e.message)
        this.keep((j) => {
          for (const [el, at] of Object.entries(j.where ?? {}))
            if (at.page === page) {
              delete j.where![el]
              delete j.gone?.[el]
            }
          delete j.pages![key]
        })
        throw new Ask({ is: 'page_gone' })
      }
      throw e
    }
    if (refused) throw new Ask(refused)
  }

  private async upload(to: ShareTo & { kind: 'space' }, page: string, f: SharedFile): Promise<string> {
    const { item, deps, options } = this
    const el = String(f.n)
    const rule = deps.places().spaces.find((s) => s.id === to.space)?.attachmentTypes
    const file = new File([await this.read(f)], f.name, { type: f.type })
    const picture = isPicture(file)
    let blob: Blob = file
    let name = f.name
    let shown = picture
    if (picture) {
      const made = await deps.prepare(file, rule).catch(() => null)
      // What cannot be made a picture that is shown is attached as a file.
      if (made) ({ blob, name } = made)
      else shown = false
    }
    if (!allows(rule, extOf(name))) throw new Ask({ is: 'type', el })
    const most = deps.places().maxFile
    if (most !== undefined && blob.size > most) throw new Ask({ is: 'too_large', el })
    try {
      const asset = await this.out(() => deps.upload(to.space, page, blob, name, options.signal))
      return fileLine(item.files.find((x) => x.n === f.n)!.name, asset.path, shown)
    } catch (e) {
      if (allowedByRefusal(e)) throw new Ask({ is: 'type', el })
      if (e instanceof ApiError && e.status === 413) throw new Ask({ is: 'too_large', el, said: failureText(e) })
      throw e
    }
  }

  private async read(f: SharedFile): Promise<Blob> {
    try {
      return await this.out(() => this.deps.file(this.item, f, this.options.signal))
    } catch (e) {
      if (e instanceof Stopped || this.options.signal?.aborted) throw e
      throw new Ask({ is: 'unreadable', el: String(f.n) })
    }
  }

  // The lines that are not in the page yet go into it, on its version of now.
  private async intoPage(key: string, to: ShareTo & { kind: 'space' }, id: string, text: string) {
    const { deps } = this
    const { lines, made = '' } = this.j.pages![key]
    const els = Object.keys(lines).sort((a, b) => Number(a) - Number(b))
    if (els.length === 0 && !text) return
    for (let tries = 0; ; tries++) {
      const page = await this.out(() => deps.getPage(to.space, id))
      let body = page.body.replace(/\s+$/, '')
      // The text was changed after the page was made with it.
      if (text) {
        const now = text.replace(/\s+$/, '')
        if (body === made.replace(/\s+$/, '')) body = now
        else if (!body.includes(now)) body = body ? `${body}\n\n${now}` : now
      }
      const have = new Map<string, number>()
      const missing: string[] = []
      for (const el of els) {
        const line = lines[el]
        const nth = (have.get(line) ?? 0) + 1
        have.set(line, nth)
        if (body.split(line).length - 1 < nth) missing.push(line)
      }
      const next = [body, ...missing].filter(Boolean).join('\n\n')
      if (next === page.body.replace(/\s+$/, '')) break
      try {
        await this.out(() => deps.savePage(to.space, page, `${next}\n`))
        break
      } catch (e) {
        if (!(e instanceof ApiError) || e.status !== 409 || e.code === 'already_done' || tries >= 2) throw e
      }
    }
    if (text) this.arrived('t', to, id)
    for (const el of els) this.arrived(el, to, id)
    this.keep((j) => {
      j.pages![key].lines = {}
    })
  }

  private async drop(el: string) {
    const { item, deps, options } = this
    const file = el === 't' ? null : fileOf(item, el)
    const blob = file ? await this.read(file) : null
    this.keep((j) => {
      j.sent = { ...j.sent, [el]: true }
    })
    try {
      if (file && blob)
        await this.out(() =>
          deps.dropUpload(blob, file.name || 'file', dropKey(item, el), options.signal, (loaded, total) =>
            options.onProgress?.(this.at, this.of, total ? loaded / total : 0),
          ),
        )
      else {
        const piece = this.piece()!
        // Another text of this item has the key, and was answered: this one was not added.
        for (let tries = 0; ; tries++) {
          const there = await this.out(() => deps.dropAdd({ ...piece, key: this.textKey() }, options.signal))
          if (isPiece(piece, there)) break
          if (tries >= 9) throw new Ask({ is: 'refused' })
          this.nextKey()
        }
      }
    } catch (e) {
      if (!(e instanceof ApiError)) throw e
      // Refused: nothing was added, and nothing is to be looked up.
      if (refusedOutright(e))
        this.keep((j) => {
          delete j.sent![el]
        })
      if (e.code === 'drop_quota_exceeded' || e.code === 'drop_full') throw new Ask({ is: 'drop_full' })
      if (e.code === 'drop_file_too_large') throw new Ask({ is: 'too_large', el })
      if (e.status === 403) throw new Ask({ is: 'no_drop' })
      throw e
    }
    this.arrived(el, { kind: 'drop' })
  }
}

// --- as the app does them ----------------------------------------------------------------------

export function appDeps(places: () => Places, stopped: () => boolean): SaveDeps {
  return {
    read: readJournal,
    write: writeJournal,
    remove: removeJournal,
    made: madePages,
    noteMade: noteMadePages,
    done: doneShared,
    places,
    stopped,
    file: async (item, file, signal) => {
      const answer = await fetch(sharedFileAddress(item.id, file.n), { signal })
      if (!answer.ok) throw new Error(`the shell answered ${answer.status}`)
      return answer.blob()
    },
    prepare: (file, rule) => preparePicture(file, browserCodec, { original: getUploadOriginal(), rule }),
    dropByKeys: (keys, signal) => api.dropByKeys(keys, signal).then((list) => list.items),
    dropAdd: (input, signal) => api.dropAdd(input, signal),
    dropUpload: (file, name, key, signal, onProgress) => api.dropUpload(file, name, signal, onProgress, key),
    reach: whereAnswered,
    folders: (space) =>
      spaceApi(space)
        .tree()
        .then((tree) => tree.folders.map((f) => f.path)),
    pages: (space, folder) =>
      spaceApi(space)
        .listPages({ folder, limit: 50 })
        .then((list) => [...(list.pinned ?? []), ...list.items]),
    getPage: (space, page) => spaceApi(space).getPage(page, undefined, true),
    createPage: (space, input, write) => spaceApi(space).createPage(input, { id: write }),
    savePage: (space, page, body) => spaceApi(space).savePage(page.id, { baseRev: page.rev, meta: page.meta, body }),
    upload: (space, page, file, name, signal) => spaceApi(space).uploadAsset(page, file, name, signal),
    instance: () => connection.instance(),
    onDevice: (space) => inDevicePlace() || isHere(space),
    now: () => Date.now(),
  }
}
