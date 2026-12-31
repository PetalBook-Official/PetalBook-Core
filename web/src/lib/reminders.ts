// The reminders a phone shows (docs/design/apps.md §7.2, "Reminders"): the engine of the device fires nothing, so the
// page hands the shell the whole list of coming ones. That of an account is what the device knows of it (lib/keptTodos), so it
// is there without a connection and costs no request.

import { useSyncExternalStore } from 'react'
import { api } from '@/api/client'
import { ttd } from '@/i18n/todos'
import type { Todo } from '@/api/types'
import { currentPersonId } from './currentPerson'
import { onTimedTodos, timedTodos } from './keptTodos'
import { recall, SITE_PLACE } from './known'
import { nextOf } from './repeat'
import { onAppState, remindsByShell, setReminders, inLocalPlace, type ReminderItem, type Reminding } from './shell'
import { spaceUrls } from './urls'

const MOST_ITEMS = 100
// (The list comes 50 at a time, and the device keeps 1,000 open ones.)
const MOST_PARTS = 20
const PAST = 24 * 3_600_000

// Whether a time can be set: the account's to-dos are the server's to remind of; the device's only the shell's.
export const remindsHere = (): boolean => !inLocalPlace() || remindsByShell()

const cut = (s: string, most: number) => [...s].slice(0, most).join('')
function itemOf(t: Todo, id: string, at: number): ReminderItem {
  const path = t.access === 'ok' && t.space && t.page ? spaceUrls(t.space.id).page(t.page) : '/todos'
  return {
    id,
    at: new Date(at).toISOString(),
    title: cut(t.title || t.pageTitle || ttd.row.untitled, 200),
    body: cut(t.space?.name ?? '', 200),
    path: path.length > 500 ? '/todos' : path,
  }
}

// A to-do and the time its next reminder is for: it repeats, so there may be more than one to come.
interface Coming {
  todo: Todo
  at: number
}
// After an overdue one that repeats come the later times of its rule, as the server reminds again too.
function comingAfter({ todo, at }: Coming, since: number): Coming | null {
  const next = nextOf(todo, Math.max(at, since))
  return next ? { todo, at: next } : null
}
// The present time of a to-do goes by its id, a later one by that and its minute.
const nameOf = ({ todo, at }: Coming) =>
  at === Date.parse(todo.remindAt!) ? todo.id : `${todo.id}-${(at / 60_000).toString(36)}`

/**
 * The reminders of the to-dos `todos`, soonest first, at most 100. Those older than a day are none. `each`: every to-do has
 * its first one, and what room is left goes to the later ones of those that repeat; else it is the soonest of all.
 */
export function remindersOf(todos: Todo[], each: boolean, now = Date.now()): ReminderItem[] {
  const since = now - PAST
  const queue: Coming[] = []
  for (const todo of todos) {
    if (!todo.remindAt || todo.done || todo.access === 'lost') continue
    const first = { todo, at: Date.parse(todo.remindAt) }
    const c = first.at >= since ? first : comingAfter(first, since)
    if (c) queue.push(c)
  }
  queue.sort((a, b) => a.at - b.at)
  const out: Coming[] = each ? queue.splice(0, MOST_ITEMS) : []
  if (each) queue.splice(0, Infinity, ...out.flatMap((c) => comingAfter(c, since) ?? []))
  while (out.length < MOST_ITEMS && queue.length) {
    let i = 0
    for (let k = 1; k < queue.length; k++) if (queue[k]!.at < queue[i]!.at) i = k
    const c = queue[i]!
    out.push(c)
    const next = comingAfter(c, since)
    if (next) queue[i] = next
    else queue.splice(i, 1)
  }
  return out.sort((a, b) => a.at - b.at).map((c) => itemOf(c.todo, nameOf(c), c.at))
}

// The open to-dos of the device, page by page: the overdue ones come first.
async function readDevice(): Promise<Todo[]> {
  const todos: Todo[] = []
  let cursor: string | null = ''
  for (let i = 0; cursor !== null && i < MOST_PARTS && remindersOf(todos, true).length < MOST_ITEMS; i++) {
    const got = await api.todos('open', cursor || undefined)
    todos.push(...got.items)
    cursor = got.next
  }
  return todos
}
// Null: the account's were never read on this device.
async function read(): Promise<{ items: ReminderItem[]; asOf?: string } | null> {
  if (inLocalPlace()) return { items: remindersOf(await readDevice(), true) }
  const known = timedTodos()
  // Turned off in the account's notifications: the phone reminds of none of them (docs/api.md, "Push").
  const who = currentPersonId()
  const off = !!who && recall(who, SITE_PLACE)['push.reminders'] === false
  // The soonest of all: what is after the last of them the server reminds of.
  return known && { items: off ? [] : remindersOf(known.items, false), asOf: known.asOf }
}

// What the shell said last, while there is something to remind of.
let said: Reminding | null = null
const listeners = new Set<() => void>()
function note(next: Reminding | null) {
  if (said?.notices === next?.notices && said?.exact === next?.exact) return
  said = next
  listeners.forEach((fn) => fn())
}
const subscribe = (fn: () => void) => {
  listeners.add(fn)
  return () => void listeners.delete(fn)
}
export const useReminding = (): Reminding | null => useSyncExternalStore(subscribe, () => said)

let watching = false
let running = false
let again = false
let asking = false
// What the shell has, and whether it is to be told again all the same: its answer says how the notices stand.
let sent = ''
let anyway = false
// One at a time, so that the shell has them in order; what changed meanwhile is read after.
async function send(): Promise<void> {
  if (running) return void (again = true)
  running = true
  do {
    again = false
    const ask = asking
    asking = false
    try {
      const list = await read()
      if (!watching) break
      if (!list) {
        asking ||= ask
        continue
      }
      const text = JSON.stringify(list)
      if (text === sent && !ask && !anyway) continue
      anyway = false
      const answer = await setReminders(list.items, ask, list.asOf)
      sent = text
      note(list.items.length ? answer : null)
    } catch {
      // At the next occasion (the question too).
      asking ||= ask
    }
  } while (again && watching)
  running = false
}

/** A to-do or a space changed. `ask`: the person has just set a time. Nothing where no list is sent. */
export function remindersChanged(ask = false) {
  if (!watching) return
  asking ||= ask
  anyway ||= inLocalPlace()
  void send()
}

/** Sends the list now, after every change, and as the app comes and goes, until the returned function is called. */
export function watchReminders(): () => void {
  if (!remindsByShell()) return () => undefined
  watching = true
  sent = ''
  const again = () => {
    anyway = true
    remindersChanged()
  }
  const off = [onAppState(again), inLocalPlace() ? null : onTimedTodos(() => remindersChanged())]
  again()
  return () => {
    watching = asking = anyway = false
    off.forEach((fn) => fn?.())
    note(null)
  }
}
/** Nobody is signed in: the phone reminds of nobody's. (The shell does so by itself as somebody signs out.) */
export function noReminders() {
  if (remindsByShell() && !inLocalPlace()) void setReminders([])
}
