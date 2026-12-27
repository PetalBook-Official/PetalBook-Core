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
import { writeIds, type WriteId } from '@/api/writeIds'
import { alone } from '@/editor/pageLock'
import { clock } from './clock'
import { currentPersonId, runAs } from './currentPerson'
import { currentTenantId, runInTenant } from './currentTenant'
import { copyOf, deviceCopies, opens } from './deviceCopies'
import { isHere } from './deviceSides'
import { keepOfPerson, keepsAnswers, ofPerson, readOfPerson, tenantsOfSpaces } from './lastAnswers'
import { keepsSpaces } from './shell'
import {
  addChange,
  addDelete,
  addPut,
  addUnput,
  editOps,
  isAs,
  isMade,
  isOutbox,
  newKey,
  readOps,
  withOps,
  type Add,
  type Sent,
  type TodoOp,
} from './todoOutbox'

// In milliseconds. Tests shorten them. `first`: after a start the to-dos are read, once the first screen has what it
// needs. `soon`: a change waits so long for its answer before it is said to be made here. `again`: what was not taken is
// sent again. `old`: a copy is read anew.
export const todoPace = { first: 4_000, soon: 3_000, again: 60_000, old: 15 * 60_000 }
// (The server keeps 1,000 open ones and 200 done ones, and gives 100 at a time.)
const MOST_PARTS = 20

interface Kept {
  // When all of them were read last; 0: never.
  at: number
  items: Todo[]
  // There are some of other spaces.
  others: boolean
  emailAllowed: boolean
  emailOffBy?: TodoEmailOffBy
}
const NONE: Kept = { at: 0, items: [], others: false, emailAllowed: true }
const NAME = 'todos'

let who: string | null = null
let copy: Kept = NONE
// Goes up with every to-do that is changed here, so that a reading that took a while is known to be old.
let version = 0
const listeners = new Set<() => void>()
const tell = () => listeners.forEach((fn) => fn())
let refusedOne: (name: string, e: ApiError) => void = () => undefined

/** Whether they are kept here: in an app, of the person it follows. */
export const keepsTodos = (): boolean => who !== null && currentPersonId() === who && keepsAnswers()

// Whether the space is kept on this device, or there is none.
function isOfHere({ space }: Todo): boolean {
  const c = space && copyOf(space.id)
  return !space || isHere(space.id) || (!!c && opens(c))
}

function setCopy(next: Partial<Kept>) {
  copy = { ...copy, ...next }
  keepOfPerson(NAME, copy, copy.at)
}
function noteTodo(t: Todo) {
  version++
  const items = copy.items.filter((x) => x.id !== t.id)
  if (isOfHere(t)) setCopy({ items: [...items, t] })
  else setCopy({ items, others: true })
}
const forgetTodo = (is: (t: Todo) => boolean) => {
  version++
  if (copy.items.some(is)) setCopy({ items: copy.items.filter((t) => !is(t)) })
}
const inState = (state: TodoState) => (t: Todo) => (t.done === null) === (state === 'open')

// --- reading ---------------------------------------------------------------------------------

/** An answer of the server's, with what it does not know yet. */
function noteList(state: TodoState, whole: boolean, first: boolean, got: TodoList): TodoList {
  const here = got.items.filter(isOfHere)
  const others = here.length < got.items.length
  const { emailAllowed, emailOffBy } = got
  if (whole)
    setCopy({
      items: [...copy.items.filter((t) => !inState(state)(t)), ...here],
      others: state === 'open' ? others : copy.others || others,
      emailAllowed,
      emailOffBy,
    })
  else {
    const ids = new Set(here.map((t) => t.id))
    setCopy({ items: [...copy.items.filter((t) => !ids.has(t.id)), ...here], others: copy.others || others })
  }
  const items = withOps(got.items, readOps(who!), copy.items, first)
  return { ...got, items: items.filter(inState(state)) }
}
function listHere(state: TodoState, tenant: string): TodoList {
  const all = withOps(copy.items, readOps(who!), copy.items, true)
  const of = tenantsOfSpaces()
  const shown = all.filter((t) => inState(state)(t) && (!tenant || (!!t.space && of.get(t.space.id) === tenant)))
  const items = shown.filter(isOfHere)
  if (state === 'done') items.sort((a, b) => (a.done! < b.done! ? 1 : -1))
  const { emailAllowed, emailOffBy, others, at } = copy
  return {
    items,
    next: null,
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
    return who === mine ? note(got) : got
  } catch (e) {
    if (!NOT_THERE(e) || signal?.aborted || who !== mine) throw e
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
          if (state === 'open') list = got
        }
      }
      if (who !== mine) return
      // (Something was sent or answered meanwhile, which these may not have.)
      if (version !== was && again < 2) continue
      const here = items.filter(isOfHere)
      const { emailAllowed, emailOffBy } = list!
      return setCopy({ at: Date.now(), items: here, others: here.length < items.length, emailAllowed, emailOffBy })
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
// What waits in this window for the answer to a change.
const waiting = new Map<string, { done: () => void; refused: (e: unknown) => void }>()
// The to-dos that were made here, by the id they had until then.
const made = new Map<string, string>()

const knows = (s: Sent): Pick<WriteId, 'id' | 'since'> | null => {
  const ago = Date.now() - s.at
  const was = { id: s.id, since: clock.now() - ago }
  return s.instance !== null && s.instance === connection.instance() && ago >= 0 && writeIds.remembered(was)
    ? was
    : null
}
// The id a change goes out with, which is noted before it does.
function sending(person: string, o: Extract<TodoOp, { sent?: Sent }>, more: Partial<Add> = {}): WriteId {
  const known = o.sent && knows(o.sent)
  if (known) return writeIds.given(known, 'here')
  const id = writeIds.given(null, null)
  const sent: Sent = { id: id.id, at: Date.now(), instance: connection.instance(), ...more.sent }
  put(person, o.key, (x) => ({ ...x, ...more, sent }) as TodoOp)
  return id
}
const put = (person: string, key: string, to: (x: TodoOp) => TodoOp | null) =>
  editOps(person, (ops) => ops.flatMap((x) => (x.key === key ? (to(x) ?? []) : [x])))

// A time that has passed while it waited is now: the reminder comes late, and comes.
const timely = <T extends { remindAt?: string | null }>(c: T): T =>
  c.remindAt && Date.parse(c.remindAt) < Date.now() ? { ...c, remindAt: new Date().toISOString() } : c

async function whichIsMade(person: string, o: Add): Promise<Todo | undefined> {
  for (const state of ['open', 'done'] as const)
    for (let cursor: string | null = '', i = 0; cursor !== null && i < MOST_PARTS; i++) {
      const got: TodoList = await as(person, () => api.todos(state, cursor || undefined))
      const it = got.items.find((t) => isMade(t, o))
      if (it) return it
      cursor = got.next
    }
  return undefined
}

// `skip`: it can go later, and the others need not wait for it.
async function sendOne(person: string, o: TodoOp): Promise<'done' | 'skip' | 'changed'> {
  const ask = <T>(make: () => Promise<T>) => as(person, make, o.tenant)
  // Changed while it was on its way: that goes out as well.
  const taken = () => put(person, o.key, (x) => (JSON.stringify(x) === JSON.stringify(o) ? null : x))
  switch (o.op) {
    case 'add': {
      let todo = o.sent && !knows(o.sent) ? await whichIsMade(person, o) : undefined
      if (!todo) {
        const input = o.sent && knows(o.sent) ? o.input : timely(o.input)
        const known = copy.items.filter((t) => t.title === input.title).map((t) => t.id)
        const id = sending(person, o, { input, sent: { known } as Sent })
        todo = await ask(() => api.todoCreate(input, undefined, id)).catch(async (e: unknown) => {
          // The server made it, and does not say which it is.
          const now = readOps(person).find((x) => x.key === o.key)
          const it =
            (isDone(e) || (e instanceof ApiError && e.status === 404)) && now?.op === 'add'
              ? await whichIsMade(person, now)
              : undefined
          if (!it) throw e
          return it
        })
      }
      const { id, rev } = todo
      made.set(o.key, id)
      noteTodo(todo)
      put(person, o.key, (x) => {
        const { key, at, name, tenant, then, gone } = x as Add
        const of = { key: `${key}+`, at, name, tenant, id }
        return gone ? { ...of, op: 'delete' } : then ? { ...of, op: 'change', change: { ...then, rev } } : null
      })
      return 'done'
    }
    case 'change': {
      const before = o.sent
      const change = before && knows(before) ? o.change : timely(o.change)
      const id = sending(person, o, { change } as object)
      try {
        noteTodo(await ask(() => api.todoChange(o.id, change, undefined, id)))
      } catch (e) {
        if (isDone(e)) {
          put(person, o.key, () => null)
          void readAll()
          return 'done'
        }
        const now = e instanceof ApiError && e.code === 'todo_changed' ? (e.body as { todo?: Todo })?.todo : undefined
        if (!now) throw e
        noteTodo(now)
        if (!isAs(now, change)) {
          // It may have been made and changed elsewhere after that: nobody can tell, so it is said.
          if (before) throw e
          put(person, o.key, (x) => ({ ...x, change: { ...change, rev: now.rev }, sent: undefined }) as TodoOp)
          return 'changed'
        }
      }
      put(person, o.key, () => null)
      return 'done'
    }
    case 'delete':
      await ask(() => api.todoDelete(o.id)).catch(unlessGone)
      forgetTodo((t) => t.id === o.id)
      taken()
      return 'done'
    case 'put':
      try {
        const todo = await ask(() => api.pageTodoPut(o.space, o.page, timely(o.input)))
        made.set(o.key, todo.id)
        noteTodo(todo)
      } catch (e) {
        // The page is not on the server yet.
        if (e instanceof ApiError && e.status === 404 && isHere(o.space)) return 'skip'
        throw e
      }
      taken()
      return 'done'
    case 'unput':
      await ask(() => api.pageTodoDelete(o.space, o.page)).catch(unlessGone)
      forgetTodo((t) => t.page === o.page && t.space?.id === o.space)
      taken()
      return 'done'
  }
}
const isDone = (e: unknown) => e instanceof ApiError && e.code === 'already_done'
function unlessGone(e: unknown) {
  if (!isDone(e) && !(e instanceof ApiError && e.status === 404)) throw e
}

// What a failure says of this change: the server refused it for good, or it is to go again later.
function isRefused(e: unknown): e is ApiError {
  if (!(e instanceof ApiError) || e.lost || e.status === 0) return false
  if ([401, 408, 429].includes(e.status) || e.status >= 500 || isDone(e)) return false
  // The account is held (terms, a passkey), which is not about the to-do.
  return e.status !== 403 || e.code === 'no_permission'
}

let running: Promise<void> | null = null
let once = false
let timer: ReturnType<typeof setTimeout> | undefined
function send(): Promise<void> {
  once = true
  running ??= (async () => {
    while (once) {
      once = false
      const mine = who
      if (mine && !(await alone(`todos/${encodeURIComponent(mine)}`, () => round(mine)))) sendLater(1_000)
    }
  })().finally(() => {
    running = null
    waiting.forEach((w) => w.done())
    waiting.clear()
    if (who && readOps(who).length) sendLater(todoPace.again)
  })
  return running
}
function sendLater(ms: number) {
  clearTimeout(timer)
  timer = setTimeout(() => connection.state() !== 'away' && void send(), ms)
}

async function round(person: string): Promise<void> {
  const passed = new Set<string>()
  let any = false
  while (who === person && connection.state() !== 'away') {
    const o = readOps(person).find((x) => !passed.has(x.key))
    if (!o) break
    const w = waiting.get(o.key)
    try {
      const how = await sendOne(person, o)
      if (how === 'changed') continue
      if (how === 'skip') passed.add(o.key)
      any = true
    } catch (e) {
      if (!isRefused(e)) {
        // Nothing went out, so nothing was made.
        if (e instanceof ApiError && e.lost === 'notSent' && !('sent' in o && o.sent))
          put(person, o.key, (x) => ({ ...x, sent: undefined }) as TodoOp)
        break
      }
      any = true
      passed.add(o.key)
      if (e.status === 404 && o.op === 'change') forgetTodo((t) => t.id === o.id)
      // A new one stays, so that no words are lost, but for one whose person is told in the field they are in.
      const stays = o.op === 'add' && !w
      put(person, o.key, (x) => (stays ? ({ ...x, sent: undefined, refused: true } as TodoOp) : null))
      if (w) w.refused(e)
      else if (!(o.op === 'add' && o.refused)) refusedOne(o.name, e)
    }
    waiting.get(o.key)?.done()
    waiting.delete(o.key)
  }
  if (any) tell()
}

// Writes a change down and sends it. Resolves when the server has it, or when it is safe here and no answer came soon;
// rejects with the refusal when one did.
async function through(key: string, edit: (ops: TodoOp[]) => TodoOp[]): Promise<void> {
  editOps(who!, edit)
  if (connection.state() !== 'away') {
    let soon: ReturnType<typeof setTimeout> | undefined
    try {
      await new Promise<void>((done, refused) => {
        waiting.set(key, { done, refused })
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
const of = (name: string) => ({ key: newKey(), at: Date.now(), name, tenant: currentTenantId() ?? undefined })
const adding = new Map<string, Promise<void>>()
const idOf = (id: string) => made.get(id) ?? id
const here = (id: string) => withOps(copy.items, readOps(who!), copy.items, true).find((t) => t.id === id)
const nameOf = (t: Todo | undefined) => t?.title || t?.pageTitle || ''

/** The reads and changes of the to-dos in an app. In a browser each is the server's alone. */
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
        if (got.todo) noteTodo(got.todo)
        else forgetTodo(mine)
        return { ...got, todo: now(got.todo ? [got.todo] : [], true) }
      },
      () => {
        const todo = now(copy.items, true)
        return { todo, emailAllowed: todo?.emailAllowed ?? true, emailOffBy: todo?.emailOffBy }
      },
      signal,
    )
  },

  async create(input: TodoCreate): Promise<void> {
    if (!keepsTodos()) return void (await api.todoCreate(input))
    // Pressed again before the button shows the first, it is that one.
    const which = `${who} ${JSON.stringify(input)}`
    const first = adding.get(which)
    if (first) return first
    const o = of(input.title)
    const mine = through(o.key, (ops) => [...ops, { ...o, op: 'add', input }]).finally(() => adding.delete(which))
    adding.set(which, mine)
    return mine
  },
  async change(id: string, change: TodoChange): Promise<void> {
    if (!keepsTodos()) return void (await api.todoChange(id, change))
    const [real, o] = [idOf(id), of(nameOf(here(id)))]
    // (What is not on this device is changed as it always was: the last one wins.)
    const rev = copy.items.find((t) => t.id === real)?.rev
    await through(o.key, addChange({ ...o, id: real, change: rev === undefined ? change : { ...change, rev } }))
  },
  async remove(id: string): Promise<void> {
    if (!keepsTodos()) return api.todoDelete(id)
    const o = of(nameOf(here(id)))
    await through(o.key, addDelete({ ...o, id: idOf(id) }))
  },
  async putPage(space: string, page: string, title: string, input: TodoPut): Promise<void> {
    if (!keepsTodos()) return void (await api.pageTodoPut(space, page, input))
    const o = of(title)
    await through(o.key, addPut({ ...o, space, spaceName: copyOf(space)?.name ?? '', page, input }))
  },
  async removePage(space: string, page: string): Promise<void> {
    if (!keepsTodos()) return api.pageTodoDelete(space, page)
    const o = of('')
    await through(o.key, addUnput({ ...o, space, page }))
  },
}

/** Sends what waits, because the person says so. Whether all of it went. */
export async function sendTodos(): Promise<boolean> {
  await send()
  return !who || readOps(who).length === 0
}
export const onTodos = (fn: () => void): (() => void) => {
  listeners.add(fn)
  return () => void listeners.delete(fn)
}
export const unsentTodos = (): number => (who ? readOps(who).length : 0)

/**
 * Follows the to-dos of one person until the returned function is called. `changed`: what is shown of them is another
 * now. `refused`: the server did not take a change that nobody waits for any more.
 */
export function watchTodos(
  person: string,
  on: { changed: () => void; refused: (name: string, e: ApiError) => void },
): () => void {
  if (!keepsAnswers()) return () => undefined
  who = person
  copy = ofPerson<Kept>(NAME) ?? NONE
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
  let later = setTimeout(function look() {
    if (document.visibilityState === 'visible' && Date.now() - copy.at > todoPace.old) void refresh()
    later = setTimeout(look, todoPace.old)
  }, todoPace.first)
  let was = connection.state() === 'away'
  const onStorage = (e: StorageEvent) => {
    if (!isOutbox(e.key)) return
    // Another window sent something, and has the answer in the copy.
    void readOfPerson<Kept>(NAME).then((got) => {
      if (who !== person) return
      if (got && got.at >= copy.at) copy = got
      tell()
    })
  }
  window.addEventListener('storage', onStorage)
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
  if (readOps(person).length) sendLater(todoPace.first)
  // What a killed app had not on the disk may be put back only now.
  void whenRestored().then(() => {
    if (who !== person || !readOps(person).length) return
    tell()
    sendLater(todoPace.first)
  })
  // (What was read before this knew whose they are.)
  if (was || readOps(person).length) setTimeout(tell)
  return () => {
    clearTimeout(later)
    clearTimeout(timer)
    window.removeEventListener('storage', onStorage)
    off.forEach((fn) => fn())
    listeners.delete(on.changed)
    who = null
    copy = NONE
    made.clear()
  }
}
