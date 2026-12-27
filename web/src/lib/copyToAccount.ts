// Copying the pages and to-dos of a phone's local place to the account (docs/api.md, "Copying to the account"): the steps
// alone, with what they ask given to them. Who runs them, and what is shown meanwhile, is lib/copyRun.
//
// The server makes an import once by its id, for as long as it remembers it: within a run it is asked for again after a
// lost answer. What may have been sent is noted before; what became of it after the app was closed, or the server started
// again, is read from the folder it went to. A folder that was ever sent to is not sent to again.

import { ApiError } from '@/api/client'
import type {
  ExportPlan,
  Handover,
  HandoverSpace,
  ImportReport,
  Page,
  PageList,
  Todo,
  TodoCreate,
  TodoList,
  TodoPut,
  TodoState,
  TreeResponse,
} from '@/api/types'
import { sha256Hex } from '@/editor/digest'
import { folderRuleMessage } from './folderRules'
import { zipEntries, zipText } from './zipList'

/** The local engine. */
export interface FromDevice {
  page(space: string, page: string): Promise<Page>
  todos(cursor?: string): Promise<TodoList>
  exportPlan(space: string): Promise<ExportPlan>
  export(space: string): Promise<Blob>
  note(record: Handover): Promise<unknown>
}
/** The server, for the person and in their personal space. */
export interface ToAccount {
  tree(): Promise<TreeResponse>
  // One import however often what this gives is called; where the server cannot know it any more, the answer is lost again.
  importer(): (file: Blob, folder: string, name: string) => Promise<ImportReport>
  pages(folder: string, cursor?: string): Promise<PageList>
  todos(state: TodoState, cursor?: string): Promise<TodoList>
  pageTodo(page: string, input: TodoPut): Promise<unknown>
  todo(input: TodoCreate): Promise<unknown>
}
export interface CopyPorts {
  // The person's id at the server.
  account: string
  device: FromDevice
  server: ToAccount
  // The name of the folder that the copies go to.
  folder: string
  // The most an import may be; undefined while the server has not said.
  maxImport: number | undefined
  // Whether an e-mail is asked for with a time.
  email: boolean
  wait(ms: number): Promise<void>
  now(): number
}

const MAX_FILES = 20_000
// How long after an import without an answer its folder is looked for: the server may still be at it.
export const LOOKS = [1_000, 4_000, 10_000]
// A refusal that asks to come back within this many seconds is waited for.
const LONGEST_WAIT = 90
const TRIES = 5
const LACKING = 'NOT-INCLUDED.txt'

export type SpaceResult = { space: string; name: string } &
  // `twice`: the folder where an earlier attempt has arrived too. `doubled`: the web view sent the request twice, and both
  // are in the folder.
  (
    | {
        kind: 'copied'
        pages: number
        folder: string
        skipped: string[]
        more: number
        twice?: string
        doubled?: boolean
      }
    | { kind: 'partial'; pages: number; folder: string }
    // Over a limit of the server's: `limit` in bytes, or null for the number of files.
    | { kind: 'tooLarge'; limit: number | null }
    // Refused, or not read: nothing of it is in the account.
    | { kind: 'failed'; error: unknown }
    // Sent, and no answer: it may still appear in the folder.
    | { kind: 'unknown'; folder: string }
    // The run ended before it.
    | { kind: 'notSent' }
  )
export interface TodosResult {
  copied: number
  // The titles of those that were not copied.
  left: string[]
  // What ended it before all were sent.
  error?: unknown
}
export interface CopyResult {
  spaces: SpaceResult[]
  todos?: TodosResult
}
export interface CopyChoice {
  spaces: { id: string; name: string }[]
  todos: boolean
}
export type CopyStep =
  { kind: 'space'; name: string; done: number; of: number } | { kind: 'todos'; done: number; of: number }

const isoNow = (p: Pick<CopyPorts, 'now'>) => new Date(p.now()).toISOString().replace(/\.\d{3}Z$/, 'Z')
const same = (s: string) => s.normalize('NFC').toLowerCase()

/** How many pages are in the folder and below it; null where there is no such folder. */
export function pagesIn(tree: TreeResponse, folder: string): number | null {
  const at = same(folder)
  const inside = tree.folders.filter((f) => same(f.path) === at || same(f.path).startsWith(`${at}/`))
  return inside.length ? inside.reduce((n, f) => n + f.pages, 0) : null
}

/** The name of the folder of a space: what a folder can be named, else the id. */
export function folderOf(name: string, id: string): string {
  const s = name
    // eslint-disable-next-line no-control-regex
    .replace(/[<>:"/\\|?*\u0000-\u001f\u007f]/g, '-')
    .replace(/^[. ]+|[. ]+$/g, '')
    .replace(/\.(md)$/i, '-$1')
  return s === '' || folderRuleMessage(`${s} (999)`) !== null ? id : s
}

/** A folder that the account does not have and that was never sent to. */
export function newFolder(base: string, tree: TreeResponse, used: string[]): string {
  const taken = new Set([...used, ...tree.folders.map((f) => f.path)].map(same))
  for (let n = 1; ; n++) {
    const folder = n === 1 ? base : `${base} (${n})`
    if (!taken.has(same(folder))) return folder
  }
}

/**
 * What became of an attempt, as its folder says: as many pages as were sent, or more, is all of them; fewer is a part.
 * Null where there is no folder.
 */
function found(entry: HandoverSpace, tree: TreeResponse, at: string): HandoverSpace | null {
  const n = pagesIn(tree, entry.folder)
  return n === null ? null : { ...entry, state: n >= entry.pages ? 'done' : 'partial', copied: n, at }
}

/** The record with every attempt settled whose folder is there now; the same one where nothing is new. */
export function settled(record: Handover, tree: TreeResponse, now: number): Handover {
  let next = record
  for (const [id, entry] of Object.entries(record.spaces)) {
    const is = entry.state === 'sending' ? found(entry, tree, entry.at || isoNow({ now: () => now })) : null
    if (is) next = { ...next, spaces: { ...next.spaces, [id]: is } }
  }
  return next
}

/** What is stored: the record without what only an answer has. */
export function toNote({ asked, spaces, todos }: Handover): Handover {
  return { asked, spaces, ...(todos ? { todos } : {}) }
}

const lostOf = (e: unknown) => (e instanceof ApiError ? e.lost : undefined)
const codeOf = (e: unknown) => (e instanceof ApiError ? e.code : undefined)
/** After these the next request would end the same way. */
const endsAll = (e: unknown) =>
  !(e instanceof ApiError) || !!e.lost || e.status === 401 || e.status === 403 || e.status === 429 || e.status >= 500

/** A refusal of the import itself, which says that it was not made. */
const decided = (e: unknown) => e instanceof ApiError && !e.lost && e.status !== 429 && e.status < 500

/** Asks again while the server says how long to wait, which is before it did anything. */
async function patiently<T>(p: CopyPorts, ask: () => Promise<T>): Promise<T> {
  for (let n = 1; ; n++) {
    try {
      return await ask()
    } catch (e) {
      const s = e instanceof ApiError && e.status === 429 ? (e.retryAfter ?? e.waits ?? 1) : null
      if (s === null || s > LONGEST_WAIT || n >= TRIES) throw e
      await p.wait(Math.max(1, s) * 1000)
    }
  }
}

/** Copies what was chosen, one space after the other and then the to-dos. `onRecord` hears the record at each change. */
export async function copyToAccount(
  p: CopyPorts,
  from: Handover,
  choice: CopyChoice,
  onStep: (step: CopyStep) => void = () => {},
  onRecord: (record: Handover) => void = () => {},
): Promise<CopyResult> {
  let record = toNote(from)
  const note = async (next: Handover) => {
    await p.device.note(next)
    record = next
    onRecord(record)
  }
  const noteSpace = (id: string, entry: HandoverSpace | undefined) => {
    const spaces = { ...record.spaces }
    if (entry) spaces[id] = entry
    else delete spaces[id]
    return note({ ...record, spaces })
  }
  // What was learned stays true when it cannot be written down: the next time the folder says it again.
  const quietly = (done: Promise<void>) => done.catch(() => undefined)

  async function copySpace({ id, name }: { id: string; name: string }): Promise<SpaceResult & { ends?: boolean }> {
    const of = { space: id, name }
    const before = record.spaces[id]
    let blob: Blob
    let pages: number
    let lacking: string[] = []
    try {
      const plan = await p.device.exportPlan(id)
      if (plan.mode === 'job' || (p.maxImport !== undefined && plan.bytes > p.maxImport))
        return { ...of, kind: 'tooLarge', limit: p.maxImport ?? plan.bytes }
      if (plan.files > MAX_FILES) return { ...of, kind: 'tooLarge', limit: null }
      blob = await p.device.export(id)
      const files = await zipEntries(blob)
      // Cut short, as when the disk refused: it is not sent.
      if (!files) return { ...of, kind: 'failed', error: undefined }
      if (p.maxImport !== undefined && blob.size > p.maxImport) return { ...of, kind: 'tooLarge', limit: p.maxImport }
      if (files.length > MAX_FILES) return { ...of, kind: 'tooLarge', limit: null }
      pages = files.filter((f) => /\.(md|markdown)$/i.test(f.name)).length
      const list = files.find((f) => f.name === LACKING)
      if (list) {
        const text = await zipText(blob, list)
        // Its lines are two sentences in two languages, then the files. A file has its folder.
        lacking = text?.split('\n').filter((l) => l.includes('/') && !/[:：]$/.test(l)) ?? []
      }
    } catch (e) {
      // Without a page there is nothing to copy.
      if (codeOf(e) === 'not_found') return { ...of, kind: 'copied', pages: 0, folder: '', skipped: [], more: 0 }
      return { ...of, kind: 'failed', error: e }
    }

    let sending: HandoverSpace
    let late: string | undefined
    try {
      const tree = await p.server.tree()
      const used = before?.used ?? []
      // An attempt whose folder is not there yet may still arrive.
      if (before?.state === 'sending' && pagesIn(tree, before.folder) === null) late = before.folder
      const folder = newFolder(`${p.folder}/${folderOf(name, id)}`, tree, used)
      sending = { state: 'sending', folder, pages, at: isoNow(p), used: [...used, folder] }
      await noteSpace(id, sending)
    } catch (e) {
      // Not noted, so not sent.
      return { ...of, kind: 'failed', error: e, ends: true }
    }

    const { folder } = sending
    const back = () => quietly(noteSpace(id, before && { ...before, used: sending.used }))
    const settle = async (entry: HandoverSpace): Promise<SpaceResult> => {
      await quietly(noteSpace(id, entry))
      const copied = entry.copied ?? 0
      return entry.state === 'done'
        ? {
            ...of,
            kind: 'copied',
            pages: Math.min(copied, pages),
            folder,
            skipped: lacking,
            more: 0,
            doubled: copied > pages,
          }
        : { ...of, kind: 'partial', pages: copied, folder }
    }
    const send = p.server.importer()
    const ask = () => patiently(p, () => send(blob, folder, `${folderOf(name, id)}.zip`))
    const arrived = async (report: ImportReport): Promise<SpaceResult> => {
      const skipped = [
        ...lacking,
        ...(report.skipped ?? []).filter((s) => !(s.path === LACKING && lacking.length)).map((s) => s.path),
      ]
      const more = report.skippedMore ?? 0
      // The server makes an import once by its id, but not when it was started again between two sendings, and a web view
      // sends a request again by itself. The folder is new, so more pages than were sent are the same ones twice.
      const after = await p.server.tree().catch(() => null)
      const there = after && pagesIn(after, folder)
      const doubled = there !== null && there > report.pages
      await quietly(
        noteSpace(id, {
          ...sending,
          state: 'done',
          copied: doubled ? there : report.pages,
          skipped: skipped.length + more,
          at: isoNow(p),
        }),
      )
      const twice = late !== undefined && after && pagesIn(after, late) !== null ? late : undefined
      return { ...of, kind: 'copied', pages: report.pages, folder, skipped, more, twice, doubled }
    }
    const look = async () => {
      const tree = await p.server.tree()
      const is = found(sending, tree, isoNow(p))
      return is && (await settle(is))
    }
    let error: unknown
    try {
      return await arrived(await ask())
    } catch (e) {
      error = e
    }
    if (lostOf(error) === 'notSent') {
      await back()
      return { ...of, kind: 'failed', error, ends: true }
    }
    // Without an answer it is asked for again with its id: the server says what it said, or makes it now. The folder says
    // what became of it when the server knows the id no more.
    for (const ms of lostOf(error) ? LOOKS : []) {
      await p.wait(ms)
      try {
        return await arrived(await ask())
      } catch (e) {
        if (decided(e)) {
          error = e
          break
        }
      }
      const is = await look().catch(() => null)
      if (is) return is
    }
    // Refused: nothing was made, or what the folder has.
    if (!lostOf(error)) {
      try {
        const is = await look()
        if (is) return { ...is, ends: endsAll(error) }
        await back()
        return { ...of, kind: 'failed', error, ends: endsAll(error) }
      } catch {
        // Not known, as without an answer.
      }
    }
    // Not known: it stays noted as sent.
    return { ...of, kind: 'unknown', folder, ends: true }
  }

  const spaces: SpaceResult[] = []
  let ended = false
  for (const [n, space] of choice.spaces.entries()) {
    if (ended) {
      spaces.push({ space: space.id, name: space.name, kind: 'notSent' })
      continue
    }
    onStep({ kind: 'space', name: space.name, done: n, of: choice.spaces.length })
    const { ends, ...result } = await copySpace(space)
    ended = !!ends
    spaces.push(result)
  }
  if (!choice.todos) return { spaces }
  return { spaces, todos: await copyTodos() }

  async function copyTodos(): Promise<TodosResult> {
    let mine: Todo[] = []
    let copied = 0
    const left: string[] = []
    const titleOf = (t: Todo) => t.title.trim() || (t.pageTitle ?? '').trim()
    try {
      mine = await all((c) => p.device.todos(c))
      onStep({ kind: 'todos', done: 0, of: mine.length })
      await note({ ...record, todos: { state: 'sending', at: isoNow(p) } })
      // What the account has already: by the ids of earlier copies, and by page.
      const theirs = [
        ...(await all((c) => p.server.todos('open', c))),
        ...(await all((c) => p.server.todos('done', c))),
      ]
      const ids = new Set(theirs.map((t) => t.id))
      const onPages = new Set(theirs.flatMap((t) => (t.page ? [t.page] : [])))
      const listed = new Map<string, Promise<{ id: string; title: string }[]>>()
      const pagesOf = (folder: string) => {
        let list = listed.get(folder)
        if (!list) {
          list = allPages((c) => p.server.pages(folder, c)).catch((e: unknown) => {
            if (codeOf(e) === 'not_found') return []
            throw e
          })
          listed.set(folder, list)
        }
        return list
      }
      // The copy of the page: the one with its title in its folder. Where two have the title, an import may have
      // numbered them the other way round, and none is certain.
      const copyOf = async (t: Todo): Promise<string | null> => {
        const entry = t.space ? record.spaces[t.space.id] : undefined
        if (t.access !== 'ok' || !t.space || !t.page || !entry || entry.state === 'sending') return null
        let path: string
        try {
          path = (await p.device.page(t.space.id, t.page)).path
        } catch (e) {
          if (codeOf(e) === 'not_found') return null
          throw e
        }
        const sub = path.split('/').slice(0, -1)
        const named = (await pagesOf([entry.folder, ...sub].join('/'))).filter((x) => x.title === (t.pageTitle ?? ''))
        return named.length === 1 ? named[0]!.id : null
      }
      for (const [n, t] of mine.entries()) {
        onStep({ kind: 'todos', done: n, of: mine.length })
        const id = t.id.slice(0, 12) + sha256Hex(`${p.account}/${t.id}`).slice(0, 6)
        if (ids.has(id)) {
          copied++
          continue
        }
        const time =
          t.remindAt && Date.parse(t.remindAt) > p.now() ? { remindAt: t.remindAt, tz: t.tz, email: p.email } : {}
        const page = await copyOf(t)
        if (page !== null && onPages.has(page)) {
          copied++
          continue
        }
        if (page !== null) {
          try {
            await patiently(p, () => p.server.pageTodo(page, { ...(t.title ? { title: t.title } : {}), ...time }))
            onPages.add(page)
            copied++
            continue
          } catch (e) {
            // Without the page it is one of its own.
            if (codeOf(e) !== 'not_found') {
              if (endsAll(e) || codeOf(e) === 'todos_full') throw e
              left.push(titleOf(t))
              continue
            }
          }
        }
        const title = titleOf(t)
        if (title === '') {
          left.push('')
          continue
        }
        try {
          await patiently(p, () => p.server.todo({ id, title, ...time }))
          copied++
        } catch (e) {
          if (endsAll(e) || codeOf(e) === 'todos_full') throw e
          left.push(title)
        }
      }
    } catch (error) {
      // It stays noted as sent, and the next time goes through all of them again; but a full list is an answer.
      const rest = mine.slice(copied + left.length).map(titleOf)
      if (codeOf(error) === 'todos_full')
        await quietly(note({ ...record, todos: { state: 'done', at: isoNow(p), copied } }))
      return { copied, left: [...left, ...rest], error }
    }
    await quietly(note({ ...record, todos: { state: 'done', at: isoNow(p), copied } }))
    return { copied, left }
  }

  async function all(ask: (cursor?: string) => Promise<TodoList>): Promise<Todo[]> {
    const items: Todo[] = []
    let cursor: string | undefined
    do {
      const at = cursor
      const list = await patiently(p, () => ask(at))
      items.push(...list.items)
      cursor = list.next || undefined
    } while (cursor)
    return items
  }
  async function allPages(ask: (cursor?: string) => Promise<PageList>): Promise<{ id: string; title: string }[]> {
    const items: { id: string; title: string }[] = []
    let cursor: string | undefined
    do {
      const at = cursor
      const list = await patiently(p, () => ask(at))
      items.push(...list.items.map((s) => ({ id: s.id, title: s.title || s.label })))
      cursor = list.next || undefined
    } while (cursor)
    return items
  }
}
