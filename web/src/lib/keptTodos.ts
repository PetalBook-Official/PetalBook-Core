// The to-dos of an app's person on the device (docs/api.md, "To-dos", "In an app"). They are no part of a page and the
// engine has none of them, so the window keeps them: a copy of those of the spaces kept here and of no page, which is read
// whole now and then and follows every answer; and what was done to them (lib/todoOutbox), which goes from there to the
// server, one after the other. A browser keeps nothing and asks the server as ever.

import { whenRestored } from './lastingStorage'
import { api, ApiError, isSignedOut } from '@/api/client'
import { connection } from '@/api/exchange'
import type {
  Todo,
  TodoChange,
  TodoCreate,
  TodoEmailOffBy,
  TodoList,
  TodoPageAnswer,
  TodoPut,
  TodoState,
} from '@/api/types'
import { writeIds } from '@/api/writeIds'
import { alone } from '@/editor/pageLock'
import { ttd } from '@/i18n/todos'
import { currentPersonId, runAs } from './currentPerson'
import { HOME_TENANT, runInTenant, tenantOfRequest } from './currentTenant'
import { copyOf, deviceCopies, opens } from './deviceCopies'
import { isHere } from './deviceSides'
import { keepOfPerson, keepsAnswers, ofPerson, readOfPerson, tenantsOfSpaces } from './lastAnswers'
import { wallOf } from './repeat'
import { keepsSpaces, remindsByShell, pushesByShell } from './shell'
import {
  aboutOf,
  addChange,
  addDelete,
  addPut,
  addUnput,
  editOps,
  finished,
  isDone,
  isOutboxOf,
  newTodoId,
  onto,
  pageId,
  pageOfId,
  readOps,
  unsentOps,
  wasOf,
  withOps,
  type TodoOp,
} from './todoOutbox'

// In milliseconds. Tests shorten them. `first`: after a start the to-dos are read, once the first screen has what it
// needs. `soon`: a change waits so long for its answer before it is said to be made here. `again`: what was not taken is
// sent again. `old`: a copy is read anew. `settle`: what another window did is read, once it did it.
export const todoPace = { first: 4_000, soon: 3_000, again: 60_000, old: 15 * 60_000, settle: 250 }
// (The server keeps 1,000 open ones and 200 done ones, and gives 100 at a time.)
const MOST_PARTS = 20
const MOST_OPEN = 1_000

interface Kept {
  // When all of them were read last; 0: never.
  at: number
  items: Todo[]
  // There are some of other spaces.
  others: boolean
  // Of those the ones a phone is still to remind of (lib/reminders), soonest first.
  far?: Todo[]
  // The server's time of the last reading of all that are open.
  asOf?: string
  // Undefined until the server said it.
  emailAllowed?: boolean
  emailOffBy?: TodoEmailOffBy
}
const NONE: Kept = { at: 0, items: [], others: false }
const NAME = 'todos'

let who: string | null = null
let copy: Kept = NONE
// Goes up with every to-do that is changed here, so that a reading that took a while is known to be old.
let version = 0
const listeners = new Set<() => void>()
let telling: ReturnType<typeof setTimeout> | undefined
/** What is shown is another now. Said once for all that happens at the same time. */
function tell() {
  telling ??= setTimeout(() => {
    telling = undefined
    listeners.forEach((fn) => fn())
  })
}
let refusedOne: (name: string, why: string) => void = () => undefined
/** Tells the person what the server refused, in the window they look at. */
function say() {
  if (!who || document.visibilityState !== 'visible' || !readOps(who).some((o) => o.op === 'said')) return
  const said: TodoOp[] = []
  editOps(who, (ops) => ops.filter((o) => o.op !== 'said' || !said.push(o)))
  for (const o of said) if (o.op === 'said') refusedOne(o.name, o.why)
}

/** Whether they are kept here: in an app, of the person it follows. */
const isOf = (person: string | null) => who !== null && who === person && currentPersonId() === who
export const keepsTodos = (): boolean => isOf(who) && keepsAnswers()

// Whether the space is kept on this device, or there is none.
function isOfHere({ space }: Todo): boolean {
  const c = space && copyOf(space.id)
  return !space || isHere(space.id) || (!!c && opens(c))
}

const MOST_FAR = 100
const FAR_PAST = 24 * 3_600_000
// Of the to-dos `items` those of other spaces that a phone reminds of.
function farOf(items: Todo[]): Todo[] {
  if (!remindsByShell()) return []
  const since = Date.now() - FAR_PAST
  const at = (t: Todo) => Date.parse(t.remindAt!)
  return items
    .filter((t) => !isOfHere(t) && !t.done && t.access !== 'lost' && t.remindAt && (t.repeat || at(t) >= since))
    .sort((a, b) => at(a) - at(b))
    .slice(0, MOST_FAR)
}
// Those of `got` in place of what was known of them.
function farWith(got: Todo[]): Todo[] {
  const ids = new Set(got.map((t) => t.id))
  return farOf([...(copy.far ?? []).filter((t) => !ids.has(t.id)), ...got])
}

const timedListeners = new Set<() => void>()
function setCopy(next: Partial<Kept>) {
  copy = { ...copy, ...next }
  timedListeners.forEach((fn) => fn())
  if (who) keepOfPerson(who, NAME, copy, copy.at)
}
// (`person`: whose it is. Somebody else may have signed in since it was asked for.)
function noteTodo(person: string, t: Todo) {
  if (!isOf(person)) return
  version++
  // (A page has one.)
  const items = copy.items.filter((x) => x.id !== t.id && aboutOf(x) !== aboutOf(t))
  if (isOfHere(t)) setCopy({ items: [...items, t] })
  else setCopy({ items, others: true, far: farWith([t]) })
}
const forgetTodo = (person: string, is: (t: Todo) => boolean) => {
  if (!isOf(person)) return
  version++
  const far = copy.far ?? []
  if (copy.items.some(is) || far.some(is))
    setCopy({ items: copy.items.filter((t) => !is(t)), far: far.filter((t) => !is(t)) })
}
const inState = (state: TodoState) => (t: Todo) => (t.done === null) === (state === 'open')

// --- reading ---------------------------------------------------------------------------------

/** An answer of the server's, with what it does not know yet. */
function noteList(state: TodoState, whole: boolean, first: boolean, got: TodoList): TodoList {
  const here = got.items.filter(isOfHere)
  const others = here.length < got.items.length
  const { emailAllowed, emailOffBy } = got
  const ids = new Set(here.map((t) => t.id))
  const rest = copy.items.filter((t) => !ids.has(t.id))
  if (whole)
    setCopy({
      items: [...rest.filter((t) => !inState(state)(t)), ...here],
      others: state === 'open' ? others : copy.others || others,
      emailAllowed,
      emailOffBy,
      ...(state === 'open' ? { far: farOf(got.items), asOf: got.asOf } : {}),
    })
  else setCopy({ items: [...rest, ...here], others: copy.others || others, far: farWith(got.items) })
  const items = withOps(got.items, readOps(who!), copy.items, first)
  return { ...got, items: items.filter(inState(state)) }
}
function listHere(state: TodoState, tenant: string): TodoList {
  const all = withOps(copy.items, readOps(who!), copy.items, true)
  const of = tenantsOfSpaces()
  const shown = all.filter((t) => inState(state)(t) && (!tenant || (!!t.space && of.get(t.space.id) === tenant)))
  const items = shown.filter(isOfHere)
  if (state === 'done') items.sort((a, b) => (a.done! < b.done! ? 1 : -1))
  const { emailAllowed, emailOffBy, others, at, asOf } = copy
  return {
    items,
    next: null,
    asOf,
    emailAllowed,
    emailOffBy,
    here: { all: at > 0 && !others && items.length === shown.length },
  }
}
const NOT_THERE = (e: unknown) => e instanceof ApiError && !!e.lost
// Asks the server, and the device where it cannot be reached.
async function either<T>(ask: () => Promise<T>, note: (got: T) => T, here: () => T, signal?: AbortSignal): Promise<T> {
  if (!keepsTodos()) return ask()
  const mine = who
  if (connection.state() === 'away') return here()
  try {
    const got = await ask()
    return isOf(mine) ? note(got) : got
  } catch (e) {
    if (!NOT_THERE(e) || signal?.aborted || !isOf(mine)) throw e
    return here()
  }
}

// All of them, for the copy.
let reading = false
async function readAll(): Promise<void> {
  const mine = who
  if (reading || !mine || !keepsTodos() || connection.state() === 'away') return
  reading = true
  try {
    for (let again = 0; again < 3; again++) {
      const was = version
      const items: Todo[] = []
      let list: TodoList | undefined
      for (const state of ['open', 'done'] as const) {
        let cursor: string | null = ''
        for (let i = 0; cursor !== null && i < MOST_PARTS; i++) {
          const got: TodoList = await as(mine, () => api.todos(state, cursor || undefined))
          items.push(...got.items)
          cursor = got.next
          if (state === 'open') list ??= got
        }
      }
      if (!isOf(mine)) return
      // (Something was sent or answered meanwhile, which these may not have.)
      if (version !== was && again < 2) continue
      const here = items.filter(isOfHere)
      const { emailAllowed, emailOffBy, asOf } = list!
      // (There may be room again for what was refused.)
      if (items.filter(inState('open')).length < MOST_OPEN && refusals(mine)) tryRefused()
      const others = here.length < items.length
      return setCopy({ at: Date.now(), items: here, others, far: farOf(items), asOf, emailAllowed, emailOffBy })
    }
  } catch {
    // At the next occasion.
  } finally {
    reading = false
  }
}

// --- sending ---------------------------------------------------------------------------------

const as = <T>(person: string, ask: () => Promise<T>, tenant?: string): Promise<T> => {
  if (isSignedOut() || currentPersonId() !== person) return Promise.reject(new Error('somebody else'))
  return runAs(person, () => (tenant === undefined ? ask() : runInTenant(tenant, ask)))
}
// A to-do is the person's, in no organization: they may have left the one the window was in.
const own = <T>(person: string, ask: () => Promise<T>) => as(person, ask, HOME_TENANT)
// Each sending has an id of its own: what goes twice is known by the to-do's.
const once = () => writeIds.given(null, null)

// What waits in this window for the answer to a change. `there`: whether the one who is told of a refusal is still shown.
interface Waiting {
  done: () => void
  refused: (e: unknown) => void
  there: () => boolean
}
const waiting = new Map<string, Waiting>()

const put = (person: string, key: string, to: (x: TodoOp) => TodoOp | null) =>
  editOps(person, (ops) => ops.flatMap((x) => (x.key === key ? (to(x) ?? []) : [x])))
const drop = (person: string, key: string) => put(person, key, () => null)
// Gone, unless it was changed while it was on its way: that goes out as well.
const taken = (person: string, o: TodoOp) =>
  put(person, o.key, (x) => (JSON.stringify(x) === JSON.stringify(o) ? null : x))
const saying = (o: TodoOp, why: string): TodoOp => ({
  op: 'said',
  key: `${o.key}!`,
  about: o.about,
  at: o.at,
  name: o.name,
  why,
})

// Refused, with nobody there to hear it. A new one that is refused again was told of already.
function refuse(person: string, o: TodoOp, why: string) {
  const stays: TodoOp[] = o.op === 'add' ? [{ ...o, sent: undefined, refused: true }] : []
  const told = o.op === 'add' && o.refused ? [] : [saying(o, why)]
  try {
    editOps(person, (ops) => ops.flatMap((x) => (x.key === o.key ? [...stays, ...told] : [x])))
  } catch {
    // No room to write that down.
    if (o.op !== 'add') drop(person, o.key)
    if (isOf(person)) refusedOne(o.name, why)
  }
}

// A time that has passed while it waited is now: the reminder comes late, and comes. One that repeats keeps its time, by
// which the next ones go: it is overdue, and those come.
function timely<T extends TodoChange>(c: T): T {
  const { remindAt, tz, repeat } = c
  if (!remindAt || c.passed || Date.parse(remindAt) >= Date.now()) return c
  if (!repeat || !tz) return { ...c, remindAt: new Date().toISOString() }
  return { ...c, passed: true, repeat: { ...repeat, from: repeat.from ?? wallOf(Date.parse(remindAt), tz) } }
}
// Of a new one that was given another time since, or is done, a time that has passed is none: it would fire at once.
function inputOf(person: string, { id, input }: Extract<TodoOp, { op: 'add' }>): TodoCreate {
  const next = timely(input)
  const over = readOps(person).some(
    (x) => x.op === 'change' && x.id === id && (x.change.remindAt !== undefined || x.change.done),
  )
  return next !== input && !input.repeat && over ? { ...input, remindAt: undefined, tz: undefined } : next
}

const is404 = (e: unknown) => e instanceof ApiError && e.status === 404
const unlessGone = (e: unknown) => {
  if (!is404(e)) throw e
}
// `again`: at once, as it is another now. `later`: the server cannot take it yet.
async function sendOne(person: string, o: TodoOp): Promise<'done' | 'again' | 'later'> {
  switch (o.op) {
    case 'add': {
      put(person, o.key, (x) => ({ ...x, sent: true }) as TodoOp)
      noteTodo(person, await own(person, () => api.todoCreate({ ...inputOf(person, o), id: o.id }, undefined, once())))
      drop(person, o.key)
      return 'done'
    }
    case 'change': {
      put(person, o.key, (x) => ({ ...x, sent: true }) as TodoOp)
      try {
        const change = timely(finished(o.was, o.change, o.at))
        noteTodo(person, await own(person, () => api.todoChange(o.id, change, undefined, once())))
      } catch (e) {
        const now = e instanceof ApiError && e.code === 'todo_changed' ? (e.body as { todo?: Todo })?.todo : undefined
        if (!now) throw e
        noteTodo(person, now)
        const { left, lost } = onto(now, o)
        editOps(person, (ops) =>
          ops.flatMap((x) =>
            x.key !== o.key
              ? [x]
              : [
                  ...(left ? [{ ...o, change: left, was: wasOf(now, left), sent: undefined }] : []),
                  ...(lost ? [saying(o, ttd.row.changed)] : []),
                ],
          ),
        )
        return left ? 'again' : 'done'
      }
      drop(person, o.key)
      return 'done'
    }
    case 'delete':
      await own(person, () => api.todoDelete(o.id, undefined, once()))
        .catch((e: unknown) => {
          // That of a page may be another one by now.
          if (!is404(e) || !o.page) throw e
          return as(person, () => api.pageTodoDelete(o.page!.space, o.page!.page, undefined, once()), o.page.tenant)
        })
        .catch(unlessGone)
      forgetTodo(person, (t) => t.id === o.id || (!!o.page && aboutOf(t) === o.about))
      drop(person, o.key)
      return 'done'
    case 'put':
      try {
        noteTodo(
          person,
          await as(person, () => api.pageTodoPut(o.space, o.page, timely(o.input), undefined, once()), o.tenant),
        )
      } catch (e) {
        // The page is not on the server yet.
        if (is404(e) && isHere(o.space)) return 'later'
        throw e
      }
      taken(person, o)
      return 'done'
    case 'unput':
      await as(person, () => api.pageTodoDelete(o.space, o.page, undefined, once()), o.tenant).catch(unlessGone)
      forgetTodo(person, (t) => t.page === o.page && t.space?.id === o.space)
      taken(person, o)
      return 'done'
    case 'said':
      return 'done'
  }
}

// What a failure says of this change: the server refused it for good, or it is to go again later.
function isRefused(e: unknown): e is ApiError {
  if (!(e instanceof ApiError) || e.lost || e.status === 0 || e.code === 'already_done') return false
  if ([401, 408, 429].includes(e.status) || e.status >= 500) return false
  // The account or the organization is held (terms, a passkey, a sign-in), which is not about the to-do.
  return e.status !== 403 || e.code === 'no_permission'
}

// New ones the server had no place for are kept, and are sent again only when there may be one.
const refusals = (person: string) => readOps(person).some((o) => o.op === 'add' && o.refused)
let room = false
function tryRefused() {
  room = true
  void send()
}

let running: Promise<void> | null = null
let wanted = false
let timer: ReturnType<typeof setTimeout> | undefined
function send(): Promise<void> {
  wanted = true
  running ??= (async () => {
    // (So that it is noted as running before it can end.)
    await Promise.resolve()
    try {
      while (wanted) {
        wanted = false
        const mine = who
        if (mine && !(await alone(`todos/${encodeURIComponent(mine)}`, () => round(mine)))) sendLater(1_000)
      }
    } finally {
      // In one go with the end of the loop: what is done after this starts another.
      running = null
      waiting.forEach((w) => w.done())
      waiting.clear()
      if (who && unsentOps(who).some((o) => !(o.op === 'add' && o.refused))) sendLater(todoPace.again)
    }
  })()
  return running
}
function sendLater(ms: number) {
  clearTimeout(timer)
  timer = setTimeout(() => connection.state() !== 'away' && void send(), ms)
}

// How many may fail in a row before the rest waits for the next time; and when each to-do failed last, by a count: those
// that did not come first, so that nothing is held up for ever.
const MOST_FAILED = 5
const failed = new Map<string, number>()
let turn = 0

async function round(person: string): Promise<void> {
  const passed = new Set<string>()
  const refusedToo = room
  room = false
  let [any, failures, again] = [false, 0, 0]
  const next = () => {
    const seen = new Set<string>()
    // The first of each to-do.
    const firsts = readOps(person).filter((o) => {
      if (o.op === 'said' || seen.has(o.about)) return false
      seen.add(o.about)
      return !passed.has(o.about) && (refusedToo || !(o.op === 'add' && o.refused))
    })
    return firsts.sort((a, b) => (failed.get(a.about) ?? 0) - (failed.get(b.about) ?? 0))[0]
  }
  while (isOf(person) && connection.state() !== 'away' && failures < MOST_FAILED) {
    const o = next()
    if (!o) break
    let went = false
    try {
      const how = await sendOne(person, o)
      if (how === 'again' && ++again < 10) continue
      went = how === 'done'
      if (went && (o.op === 'delete' || (o.op === 'change' && o.change.done)) && refusals(person)) wanted = room = true
    } catch (e) {
      // (It may have stopped waiting while the server took its time.)
      const w = waiting.get(o.key)
      if (isRefused(e)) {
        went = true
        if (is404(e) && o.op === 'change') forgetTodo(person, (t) => t.id === o.id)
        if (w?.there()) {
          drop(person, o.key)
          w.refused(e)
        } else {
          // A new one stays, so that no words are lost. (The server does not have it.)
          if (o.op === 'add') passed.add(o.about)
          refuse(person, o, e.message)
        }
      } else {
        const { lost, status } = (e ?? {}) as Partial<ApiError>
        // Nothing went out, so nothing was made.
        if (lost === 'notSent' && !(o as { sent?: true }).sent)
          put(person, o.key, (x) => ({ ...x, sent: undefined }) as TodoOp)
        if (status === 401 || status === 426 || status === 429) break
      }
    }
    if (went) {
      any = true
      failures = 0
      failed.delete(o.about)
    } else {
      failures++
      passed.add(o.about)
      failed.set(o.about, ++turn)
    }
    waiting.get(o.key)?.done()
    waiting.delete(o.key)
  }
  if (any && isOf(person)) {
    say()
    tell()
    // A phone is pushed what changed since the list it reminds from was read: the server's time of it is read again.
    if (pushesByShell()) void readAll()
  }
}

// Writes a change down and sends it. Resolves when the server has it, or when it is safe here and no answer came soon;
// rejects with the refusal when one did. `direct`: how it is asked of the server where the device has no room for it.
async function through(
  key: string,
  edit: (ops: TodoOp[]) => TodoOp[],
  direct: () => Promise<Todo | void>,
  there: () => boolean,
): Promise<void> {
  const person = who!
  try {
    editOps(person, edit)
  } catch {
    if (connection.state() === 'away') throw new ApiError(0, 'invalid', ttd.noRoom)
    const todo = await direct()
    if (todo) noteTodo(person, todo)
    return tell()
  }
  if (connection.state() !== 'away') {
    let soon: ReturnType<typeof setTimeout> | undefined
    try {
      await new Promise<void>((done, refused) => {
        waiting.set(key, { done, refused, there })
        soon = setTimeout(done, todoPace.soon)
        void send()
      })
    } finally {
      clearTimeout(soon)
      waiting.delete(key)
    }
  }
  tell()
}
const here = (id: string) => withOps(copy.items, readOps(who!), copy.items, true).find((t) => t.id === id)
const nameOf = (t: Todo | undefined) => t?.title || t?.pageTitle || ''
const adding = new Map<string, Promise<void>>()
const yes = () => true

/**
 * The reads and changes of the to-dos in an app. In a browser each is the server's alone. `there`: whether the one that says
 * a refusal is still on the screen; without it the person is told by lib/keptTodos.
 */
export const keptTodos = {
  list: (state: TodoState, cursor: string | undefined, tenant: string, signal?: AbortSignal): Promise<TodoList> =>
    either(
      () => api.todos(state, cursor, tenant || undefined, signal),
      (got) => noteList(state, !cursor && !tenant && got.next === null, !cursor && !tenant, got),
      () => listHere(state, tenant),
      signal,
    ),
  due: (before: number, ask: () => Promise<number>, signal?: AbortSignal): Promise<number> =>
    either(
      ask,
      (n) => n,
      () =>
        listHere('open', '').items.filter((t) => t.access !== 'lost' && t.remindAt && Date.parse(t.remindAt) < before)
          .length,
      signal,
    ),
  page: (space: string, page: string, signal?: AbortSignal): Promise<TodoPageAnswer> => {
    const mine = (t: Todo) => t.page === page && t.space?.id === space
    const now = (items: Todo[], news: boolean) => withOps(items, readOps(who!), copy.items, news).find(mine) ?? null
    return either(
      () => api.pageTodo(space, page, signal),
      (got) => {
        if (got.todo) noteTodo(who!, got.todo)
        else forgetTodo(who!, mine)
        return { ...got, todo: now(got.todo ? [got.todo] : [], true) }
      },
      () => {
        const todo = now(copy.items, true)
        return { todo, emailAllowed: todo?.emailAllowed, emailOffBy: todo?.emailOffBy }
      },
      signal,
    )
  },

  async create(input: TodoCreate, there = yes): Promise<void> {
    if (!keepsTodos()) return void (await api.todoCreate(input))
    // Pressed again before the button shows the first, it is that one.
    const which = `${who} ${JSON.stringify(input)}`
    const first = adding.get(which)
    if (first) return first
    const id = newTodoId()
    const mine = through(
      id,
      (ops) => [...ops, { op: 'add', key: id, id, about: id, at: Date.now(), name: input.title, input }],
      () => own(who!, () => api.todoCreate({ ...input, id }, undefined, once())),
      there,
    ).finally(() => adding.delete(which))
    adding.set(which, mine)
    return mine
  },
  /** `shown`: the to-do as the person saw it, for one that is not kept here. */
  async change(id: string, change: TodoChange, shown?: Todo, there = yes): Promise<void> {
    if (!keepsTodos()) return void (await api.todoChange(id, change))
    const t = here(id) ?? shown
    // What was on the screen may be old: the one the person finished is finished, and not the next one with it.
    if (change.done && t && shown && !shown.done && isDone(t, shown)) {
      change = { ...change, done: undefined }
      if (Object.values({ ...change, rev: undefined }).every((v) => v === undefined)) return tell()
    }
    const page = pageOfId(id)
    if (page) {
      // (The server has none that a revision could be of, and it may go twice.)
      const { rev: _rev, ...input } = t ? finished(wasOf(t, change), change, Date.now()) : change
      void _rev
      return keptTodos.putPage(page.space, page.page, nameOf(t), input as TodoPut, there)
    }
    const [key, sending] = [newTodoId(), t ? { ...change, rev: t.rev } : change]
    const about = t ? aboutOf(t) : id
    await through(
      key,
      addChange({ key, about, at: Date.now(), name: nameOf(t), id, change: sending, was: t ? wasOf(t, change) : {} }),
      () => own(who!, () => api.todoChange(id, change, undefined, once())),
      there,
    )
  },
  async remove(id: string, there = yes): Promise<void> {
    if (!keepsTodos()) return api.todoDelete(id)
    const page = pageOfId(id)
    if (page) return keptTodos.removePage(page.space, page.page, there)
    const [key, t] = [newTodoId(), here(id)]
    await through(
      key,
      addDelete({ key, about: t ? aboutOf(t) : id, at: Date.now(), name: nameOf(t), id }),
      () => own(who!, () => api.todoDelete(id, undefined, once())),
      there,
    )
  },
  async putPage(space: string, page: string, title: string, input: TodoPut, there = yes): Promise<void> {
    if (!keepsTodos()) return void (await api.pageTodoPut(space, page, input))
    const key = newTodoId()
    const o = { key, about: pageId(space, page), at: Date.now(), name: title, tenant: tenantOfRequest() ?? undefined }
    await through(
      key,
      addPut({ ...o, space, spaceName: copyOf(space)?.name ?? '', page, input }),
      () => api.pageTodoPut(space, page, input),
      there,
    )
  },
  async removePage(space: string, page: string, there = yes): Promise<void> {
    if (!keepsTodos()) return api.pageTodoDelete(space, page)
    const key = newTodoId()
    const about = pageId(space, page)
    // One that is known goes by its id, which holds when the person has left the space's organization.
    const id = copy.items.find((t) => aboutOf(t) === about)?.id
    const [o, of] = [
      { key, about, at: Date.now(), name: '' },
      { space, page, tenant: tenantOfRequest() ?? undefined },
    ]
    await through(
      key,
      (ops) =>
        id
          ? addDelete({ ...o, id, page: of })(ops.filter((x) => x.op !== 'put' || x.about !== about))
          : addUnput({ ...o, ...of })(ops),
      () => api.pageTodoDelete(space, page),
      there,
    )
  },
}

/** Sends what waits, because the person says so. Whether all of it went. */
export async function sendTodos(): Promise<boolean> {
  room = true
  await send()
  return !who || unsentOps(who).length === 0
}
export const onTodos = (fn: () => void): (() => void) => {
  listeners.add(fn)
  return () => void listeners.delete(fn)
}
/**
 * What a phone reminds of: all open to-dos with a time, as far as this device knows them, and the server's time of that
 * list. Null while they were never read. No request is made for it.
 */
export function timedTodos(): { items: Todo[]; asOf?: string } | null {
  if (!who || copy.at === 0) return null
  const known = [...copy.items, ...(copy.far ?? [])]
  return { items: withOps(known, readOps(who), known, true).filter((t) => !t.done && t.remindAt), asOf: copy.asOf }
}
/** `fn` hears when that is another. */
export function onTimedTodos(fn: () => void): () => void {
  timedListeners.add(fn)
  listeners.add(fn)
  return () => {
    timedListeners.delete(fn)
    listeners.delete(fn)
  }
}
export const unsentTodos = (): number => (who ? unsentOps(who).length : 0)

/**
 * Follows the to-dos of one person until the returned function is called. `changed`: what is shown of them is another
 * now. `refused`: the server did not take a change that nobody waits for any more.
 */
export function watchTodos(
  person: string,
  on: { changed: () => void; refused: (name: string, why: string) => void },
): () => void {
  if (!keepsAnswers()) return () => undefined
  who = person
  copy = ofPerson<Kept>(person, NAME) ?? NONE
  refusedOne = on.refused
  listeners.add(on.changed)
  // The spaces kept here, as far as the engine has said.
  const spaces = () =>
    deviceCopies
      .get()
      .copies.filter(opens)
      .map((c) => c.space)
      .sort()
      .join()
  let had = spaces()
  const known = () => !keepsSpaces() || deviceCopies.get().on
  const refresh = async () => {
    if (known()) await readAll()
  }
  const refreshOld = () => {
    if (document.visibilityState === 'visible' && Date.now() - copy.at > todoPace.old) void refresh()
  }
  let later = setTimeout(function look() {
    refreshOld()
    later = setTimeout(look, todoPace.old)
  }, todoPace.first)
  // (An app that was put away has no timers.)
  const seen = () => {
    say()
    if (copy.at > 0) refreshOld()
  }
  let was = connection.state() === 'away'
  // Another window did something, and has the answer in the copy. It is read once: when nothing is on its way any more, or
  // no answer came soon.
  let settled: ReturnType<typeof setTimeout> | undefined
  const onStorage = (e: StorageEvent) => {
    if (!isOutboxOf(person, e.key)) return
    clearTimeout(settled)
    const still = connection.state() !== 'away' && unsentOps(person).length > 0
    settled = setTimeout(
      () => {
        say()
        void readOfPerson<Kept>(person, NAME).then((got) => {
          if (!isOf(person)) return
          if (got && got.at >= copy.at) copy = got
          tell()
        })
      },
      still ? todoPace.soon : todoPace.settle,
    )
  }
  window.addEventListener('storage', onStorage)
  document.addEventListener('visibilitychange', seen)
  const off = [
    connection.subscribe(() => {
      const away = connection.state() === 'away'
      if (away === was) return
      was = away
      tell()
      if (!away) void send().then(refresh)
    }),
    deviceCopies.subscribe(() => {
      const now = spaces()
      if (now === had) return
      had = now
      tell()
      void refresh()
    }),
  ]
  say()
  if (unsentOps(person).length) sendLater(todoPace.first)
  // What a killed app had not on the disk may be put back only now.
  void whenRestored().then(() => {
    if (who !== person || !readOps(person).length) return
    say()
    tell()
    if (unsentOps(person).length) sendLater(todoPace.first)
  })
  // (What was read before this knew whose they are.)
  if (was || readOps(person).length) tell()
  return () => {
    clearTimeout(later)
    clearTimeout(timer)
    clearTimeout(settled)
    clearTimeout(telling)
    telling = undefined
    window.removeEventListener('storage', onStorage)
    document.removeEventListener('visibilitychange', seen)
    off.forEach((fn) => fn())
    listeners.delete(on.changed)
    who = null
    copy = NONE
    room = false
    failed.clear()
  }
}
