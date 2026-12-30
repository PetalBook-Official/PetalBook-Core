// Copying the pages and to-dos of a phone's local place to the account (docs/api.md, "Copying to the account"): the steps
// alone, with what they ask given to them. Who runs them, and what is shown meanwhile, is lib/copyRun.
//
// The server makes an import once by its id, for as long as it remembers it: within a run it is asked for again after a
// lost answer. What may have been sent is noted before, with that id. What became of it after the app was closed, or the
// server started again, is read from the folder it went to, but only once the server has said that the import has ended:
// while it is at work, the folder has any number of the pages. A folder that was ever sent to is not sent to again.

import { anyType } from './fileTypes.ts'
import { refusedEntries } from './refusedEntries.ts'
import { ApiError } from '@/api/client'
import { pageLabel } from '@/api/pageLabel'
import type {
  ExportPlan,
  Handover,
  HandoverSpace,
  ImportReport,
  Page,
  PageList,
  PageMeta,
  PageSummary,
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
  // Changes the record as it is now, and gives what is kept.
  note(change: (now: Handover) => Handover): Promise<Handover>
}
/** The server, for the person and in their personal space. */
export interface ToAccount {
  tree(): Promise<TreeResponse>
  // One import however often `send` is called, with the id `request`; where the server cannot know it any more, the answer
  // is lost again.
  importer(): { request: string; send: (file: Blob, folder: string, name: string) => Promise<ImportReport> }
  // Asks with the id of an import and nothing to import, which makes nothing whether the server knows the id or not. It is
  // refused (400), and where the import is at work, only after that has ended.
  probe(folder: string, name: string, request: string): Promise<unknown>
  pages(folder: string, cursor?: string): Promise<PageList>
  todos(state: TodoState, cursor?: string): Promise<TodoList>
  pageTodo(page: string, input: TodoPut): Promise<Todo>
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
// The name an import is sent with: always the same, as the server knows an id only at the address it came to.
const FILE = 'pages.zip'

export type SpaceResult = { space: string; name: string } &
  // `twice`: the folder where an earlier attempt has arrived too. `doubled`: the web view sent the request twice, and both
  // are in the folder. `part`: the folder where a part of an earlier attempt is. `unsure`: read from the folder alone, so
  // attachments may be missing. `before`: an earlier attempt that was whole, so nothing was sent, and what was changed on
  // the device since is not in it.
  (
    | {
        kind: 'copied'
        pages: number
        folder: string
        skipped: string[]
        more: number
        twice?: string
        doubled?: boolean
        part?: string
        unsure?: boolean
        before?: boolean
      }
    | { kind: 'partial'; pages: number; folder: string }
    // Over a limit of the server's: `limit` in bytes, or null for the number of files.
    | { kind: 'tooLarge'; limit: number | null }
    // Refused, or not read: nothing of it is in the account.
    | { kind: 'failed'; error: unknown }
    // Sent, and no answer: it may still appear in the folder.
    | { kind: 'unknown'; folder: string; error?: unknown }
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
  // A copy that was interrupted goes on: what had arrived of it is this one's.
  resumed?: boolean
}
export type CopyStep =
  { kind: 'space'; name: string; done: number; of: number } | { kind: 'todos'; done: number; of: number }

const isoNow = (p: Pick<CopyPorts, 'now'>) => new Date(p.now()).toISOString().replace(/\.\d{3}Z$/, 'Z')
const same = (s: string) => s.normalize('NFC').toLowerCase()

/**
 * The files of the chosen spaces that a space with this rule does not take, each with its space's name: read from what
 * would be sent, before anything is.
 */
export async function notTaken(
  device: Pick<FromDevice, 'export'>,
  spaces: readonly { id: string; name: string }[],
  rule: readonly string[] | undefined,
): Promise<string[]> {
  if (anyType(rule)) return []
  const out: string[] = []
  for (const { id, name } of spaces) {
    // A space that cannot be read is for the copy itself to say something about.
    const files = await device
      .export(id)
      .then(zipEntries)
      .catch(() => null)
    const names = (files ?? []).map((f) => f.name).filter((f) => f !== LACKING)
    out.push(...refusedEntries(names, rule!).map((f) => `${name}/${f}`))
  }
  return out
}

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
 * What became of an attempt that was sent: null where there is no folder. Waits for an import that is still at work, and
 * fails where the server does not say that it has ended: then nothing is known. As many pages as were sent, or more, is
 * all of them; fewer is a part, as of a server that stopped in the middle.
 */
export async function outcome(p: Pick<CopyPorts, 'server' | 'wait'>, entry: HandoverSpace) {
  const { request, ...rest } = entry
  if (request)
    await patiently(p, () => p.server.probe(entry.folder, FILE, request)).catch((e: unknown) => {
      if (!(e instanceof ApiError && !e.lost && e.status === 400)) throw e
    })
  const n = pagesIn(await p.server.tree(), entry.folder)
  return n === null ? null : ({ ...rest, state: n >= entry.pages ? 'done' : 'partial', copied: n } as HandoverSpace)
}

/** The record with what an attempt came to, unless it has another one by now. */
export function withOutcome(now: Handover, id: string, was: HandoverSpace, is: HandoverSpace): Handover {
  const at = now.spaces[id]
  if (at?.state !== 'sending' || at.folder !== was.folder) return now
  const then = { ...now, spaces: { ...now.spaces, [id]: is } }
  return is.state === 'done' ? withoutChosen(then, id) : then
}

/** The record as a copy begins, before anything is asked for: what was chosen is open until it has come to an end. */
export const begun = (now: Handover, { spaces, todos }: CopyChoice): Handover => ({
  ...now,
  asked: true,
  chosen: { spaces: spaces.map((s) => s.id), todos },
})

const withChosen = (now: Handover, chosen: Handover['chosen']): Handover =>
  toNote({ ...now, chosen: chosen && (chosen.spaces.length || chosen.todos) ? chosen : undefined })
/** The record once a space, or the to-dos, are in the account: in one change with that, or it would be copied twice. */
const withoutChosen = (now: Handover, what: string | 'todos'): Handover =>
  withChosen(
    now,
    now.chosen &&
      (what === 'todos'
        ? { ...now.chosen, todos: false }
        : { ...now.chosen, spaces: now.chosen.spaces.filter((id) => id !== what) }),
  )

/** What is stored: the record without what only an answer has. */
export function toNote({ asked, spaces, todos, chosen }: Handover): Handover {
  return { asked, spaces, ...(todos ? { todos } : {}), ...(chosen ? { chosen } : {}) }
}

const titleIn = ({ title }: PageMeta) =>
  typeof title === 'string' || typeof title === 'number' ? String(title).trim() : ''
const lostOf = (e: unknown) => (e instanceof ApiError ? e.lost : undefined)
const codeOf = (e: unknown) => (e instanceof ApiError ? e.code : undefined)
/** After these the next request would end the same way. */
const endsAll = (e: unknown) =>
  !(e instanceof ApiError) || !!e.lost || e.status === 401 || e.status === 403 || e.status === 429 || e.status >= 500

/** The server will not have it: asked for again without the person, it would say the same. */
const refuses = (e: unknown) => e instanceof ApiError && !e.lost && (e.status === 403 || e.status === 507)

/** A refusal of the import itself, which says that it was not made. */
const decided = (e: unknown) => e instanceof ApiError && !e.lost && e.status !== 429 && e.status < 500

/** Asks again while the server says how long to wait, which is before it did anything. */
async function patiently<T>(p: Pick<CopyPorts, 'wait'>, ask: () => Promise<T>): Promise<T> {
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

/** What is said of an attempt whose folder has all its pages, without the server's report. */
const copiedAs = (
  of: { space: string; name: string },
  is: HandoverSpace,
  lacking: string[],
): Extract<SpaceResult, { kind: 'copied' }> => ({
  ...of,
  kind: 'copied',
  pages: Math.min(is.copied ?? 0, is.pages),
  folder: is.folder,
  skipped: lacking,
  more: 0,
  doubled: (is.copied ?? 0) > is.pages,
  // Items that an earlier run left out, without their names.
  unsure: is.skipped === undefined || is.skipped > lacking.length,
})

/** Copies what was chosen, one space after the other and then the to-dos. */
export async function copyToAccount(
  p: CopyPorts,
  from: Handover,
  choice: CopyChoice,
  onStep: (step: CopyStep) => void = () => {},
): Promise<CopyResult> {
  let record = toNote(from)
  const note = async (change: (now: Handover) => Handover) => {
    record = await p.device.note((now) => ({ ...change(toNote(now)), asked: true }))
  }
  // `arrived`: this is what was chosen, whole.
  const noteSpace = (id: string, entry: HandoverSpace | undefined, arrived = false) =>
    note((now) => {
      const spaces = { ...now.spaces }
      if (entry) spaces[id] = entry
      else delete spaces[id]
      const then = { ...now, spaces }
      return arrived ? withoutChosen(then, id) : then
    })
  const noteTodos = (todos: Partial<NonNullable<Handover['todos']>>) =>
    note((now) => {
      const then: Handover = { ...now, todos: { state: 'sending', at: isoNow(p), ...now.todos, ...todos } }
      return todos.state === 'done' ? withoutChosen(then, 'todos') : then
    })
  // What was learned stays true when it cannot be written down: the next time the folder says it again.
  const quietly = (done: Promise<void>) => done.catch(() => undefined)

  async function copySpace({ id, name }: { id: string; name: string }): Promise<SpaceResult & { ends?: boolean }> {
    const of = { space: id, name }
    let before = record.spaces[id]
    // What an earlier attempt came to is known before anything is sent again.
    if (before?.state === 'sending') {
      try {
        const is = await outcome(p, before)
        if (is) {
          await quietly(noteSpace(id, is, is.state === 'done'))
          if (is.state === 'done') return { ...copiedAs(of, is, []), before: !choice.resumed }
          before = is
        }
      } catch (error) {
        // All of it may be there.
        return { ...of, kind: 'unknown', folder: before.folder, error, ends: endsAll(error) }
      }
    }
    let blob: Blob
    let pages: number
    let lacking: string[] = []
    let attachments: boolean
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
      attachments = files.length > pages + (list ? 1 : 0)
    } catch (e) {
      // Without a page there is nothing to copy.
      if (codeOf(e) === 'not_found') return { ...of, kind: 'copied', pages: 0, folder: '', skipped: [], more: 0 }
      return { ...of, kind: 'failed', error: e }
    }

    const { request, send } = p.server.importer()
    let sending: HandoverSpace
    try {
      const tree = await p.server.tree()
      const used = before?.used ?? []
      const folder = newFolder(`${p.folder}/${folderOf(name, id)}`, tree, used)
      sending = { state: 'sending', folder, request, pages, at: isoNow(p), used: [...used, folder] }
      // Without attachments it is known what is left out, whatever becomes of the answer.
      if (!attachments) sending.skipped = lacking.length
      await noteSpace(id, sending)
    } catch (e) {
      // Not noted, so not sent.
      return { ...of, kind: 'failed', error: e, ends: true }
    }

    const { folder } = sending
    const back = () => quietly(noteSpace(id, before && { ...before, used: sending.used }))
    // The folder of the earlier attempt: a part, or one that arrived after all since it was looked for.
    const earlier = (tree: TreeResponse | null) =>
      before && before.state !== 'done' && tree && pagesIn(tree, before.folder) !== null
        ? { [before.state === 'partial' ? 'part' : 'twice']: before.folder }
        : {}
    const ask = () => patiently(p, () => send(blob, folder, FILE))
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
        noteSpace(
          id,
          {
            ...sending,
            request: undefined,
            state: 'done',
            copied: doubled ? there : report.pages,
            skipped: skipped.length + more,
            at: isoNow(p),
          },
          true,
        ),
      )
      return { ...of, kind: 'copied', pages: report.pages, folder, skipped, more, doubled, ...earlier(after) }
    }
    // Once the import has ended: what the folder has, or that nothing was made. Fails where that is not known.
    // (An import that was refused has.)
    const look = async (error?: unknown): Promise<SpaceResult> => {
      const is = await outcome(p, error === undefined ? sending : { ...sending, request: undefined })
      if (!is) {
        await back()
        return { ...of, kind: 'failed', error }
      }
      await quietly(noteSpace(id, { ...is, at: isoNow(p) }, is.state === 'done'))
      if (is.state === 'partial') return { ...of, kind: 'partial', pages: is.copied ?? 0, folder }
      return { ...copiedAs(of, is, lacking), ...earlier(await p.server.tree().catch(() => null)) }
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
    // what became of it when the server knows the id no more, or gives no answer to it.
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
        return { ...(await look(error)), ends: endsAll(error) }
      } catch {
        // Not known, as without an answer.
      }
    }
    // Not known: it stays noted as sent.
    return { ...of, kind: 'unknown', folder, error, ends: true }
  }

  const spaces: SpaceResult[] = []
  // What another run is to go on with, and what ended this one. The rest has an answer, which is told.
  const open: string[] = []
  const errors: unknown[] = []
  let ended = false
  for (const [n, space] of choice.spaces.entries()) {
    if (ended) {
      spaces.push({ space: space.id, name: space.name, kind: 'notSent' })
      open.push(space.id)
      continue
    }
    onStep({ kind: 'space', name: space.name, done: n, of: choice.spaces.length })
    const { ends, ...result } = await copySpace(space)
    ended = !!ends
    spaces.push(result)
    if (result.kind === 'unknown' || (result.kind === 'failed' && ends)) {
      open.push(space.id)
      errors.push(result.error)
    }
  }
  const todos = choice.todos ? await copyTodos() : undefined
  const todosOpen = todos?.error !== undefined && codeOf(todos.error) !== 'todos_full'
  if (todosOpen) errors.push(todos.error)
  if (record.chosen)
    await quietly(
      note((now) =>
        withChosen(now, { spaces: open, todos: todosOpen, ...(errors.some(refuses) ? { stopped: true } : {}) }),
      ),
    )
  return todos ? { spaces, todos } : { spaces }

  async function copyTodos(): Promise<TodosResult> {
    let mine: Todo[] = []
    let copied = 0
    const left: string[] = []
    const titleOf = (t: Todo) => t.title.trim() || (t.pageTitle ?? '').trim()
    try {
      mine = await all((c) => p.device.todos(c))
      onStep({ kind: 'todos', done: 0, of: mine.length })
      await noteTodos({ state: 'sending', at: isoNow(p), copied: undefined })
      // What the account has already: by the ids of earlier copies, and by page.
      const theirs = [
        ...(await all((c) => p.server.todos('open', c))),
        ...(await all((c) => p.server.todos('done', c))),
      ]
      const ids = new Set(theirs.map((t) => t.id))
      const onPages = new Map(theirs.flatMap((t) => (t.page ? [[t.page, t.id] as const] : [])))
      // One on a page has an id of the server's. It is noted, as the page can have another name or a second copy later.
      const made = Object.fromEntries(Object.entries(record.todos?.pages ?? {}).filter(([, id]) => ids.has(id)))
      const isMade = async (t: Todo, id: string) => {
        copied++
        if (made[t.id] === id) return
        made[t.id] = id
        await quietly(noteTodos({ pages: made }))
      }
      const listed = new Map<string, Promise<PageSummary[]>>()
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
      // The copy of the page: the one with its title in its folder, or, without a title, with its first line. Where two
      // have the same, an import may have numbered them the other way round, and none is certain.
      const copyOf = async (t: Todo): Promise<string | null> => {
        const entry = t.space ? record.spaces[t.space.id] : undefined
        if (t.access !== 'ok' || !t.space || !t.page || !entry || entry.state === 'sending') return null
        let of: Page
        try {
          of = await p.device.page(t.space.id, t.page)
        } catch (e) {
          if (codeOf(e) === 'not_found') return null
          throw e
        }
        const sub = of.path.split('/').slice(0, -1)
        const title = titleIn(of.meta)
        // (What the to-do says of its page may be from before the space was opened.)
        const lines = [t.pageTitle, pageLabel('', of.body)]
        const named = (await pagesOf([entry.folder, ...sub].join('/'))).filter((x) =>
          title ? x.title === title : x.untitled && lines.includes(x.label),
        )
        return named.length === 1 ? named[0]!.id : null
      }
      for (const [n, t] of mine.entries()) {
        onStep({ kind: 'todos', done: n, of: mine.length })
        const id = t.id.slice(0, 12) + sha256Hex(`${p.account}/${t.id}`).slice(0, 6)
        if (ids.has(id) || made[t.id]) {
          copied++
          continue
        }
        // (One that repeats keeps a time that has passed too: its next ones go by it.)
        const time =
          t.remindAt && (t.repeat || Date.parse(t.remindAt) > p.now())
            ? {
                remindAt: t.remindAt,
                tz: t.tz,
                email: p.email,
                ...(t.repeat ? { repeat: t.repeat, passed: true as const } : {}),
              }
            : {}
        const page = await copyOf(t)
        if (page !== null && onPages.has(page)) {
          await isMade(t, onPages.get(page)!)
          continue
        }
        if (page !== null) {
          try {
            const is = await patiently(p, () =>
              p.server.pageTodo(page, { ...(t.title ? { title: t.title } : {}), ...time }),
            )
            onPages.set(page, is.id)
            await isMade(t, is.id)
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
      if (codeOf(error) === 'todos_full') await quietly(noteTodos({ state: 'done', at: isoNow(p), copied }))
      return { copied, left: [...left, ...rest], error }
    }
    await quietly(noteTodos({ state: 'done', at: isoNow(p), copied }))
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
  async function allPages(ask: (cursor?: string) => Promise<PageList>): Promise<PageSummary[]> {
    const items: PageSummary[] = []
    let cursor: string | undefined
    do {
      const at = cursor
      const list = await patiently(p, () => ask(at))
      items.push(...list.items)
      cursor = list.next || undefined
    } while (cursor)
    return items
  }
}
