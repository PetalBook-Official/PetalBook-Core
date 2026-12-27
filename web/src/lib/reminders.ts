// The reminders a phone shows (docs/design/apps.md §7.2, "Reminders"): the engine of the device fires nothing, so the
// page hands the shell the whole list of coming ones. In this version only the local place does.

import { useSyncExternalStore } from 'react'
import { api } from '@/api/client'
import { ttd } from '@/i18n/todos'
import type { Todo } from '@/api/types'
import { onAppState, remindsByShell, setReminders, inDevicePlace, type ReminderItem, type Reminding } from './shell'
import { spaceUrls } from './urls'

const MOST_ITEMS = 100
// (The list comes 50 at a time, and the device keeps 1,000 open ones.)
const MOST_PARTS = 20
const PAST = 24 * 3_600_000

// Whether a time can be set: the account's to-dos are the server's to remind of; the device's only the phone's.
export const remindsHere = (): boolean => !inDevicePlace() || remindsByShell()

const cut = (s: string, most: number) => [...s].slice(0, most).join('')
function itemOf(t: Todo): ReminderItem {
  const path = t.access === 'ok' && t.space && t.page ? spaceUrls(t.space.id).page(t.page) : '/todos'
  return {
    id: t.id,
    at: t.remindAt!,
    title: cut(t.title || t.pageTitle || ttd.row.untitled, 200),
    body: cut(t.space?.name ?? '', 200),
    path: path.length > 500 ? '/todos' : path,
  }
}

// The whole list, read page by page: the overdue ones come first, and those older than a day are no reminders.
async function read(): Promise<ReminderItem[]> {
  const items: ReminderItem[] = []
  let cursor: string | null = ''
  for (let i = 0; cursor !== null && i < MOST_PARTS && items.length < MOST_ITEMS; i++) {
    const got = await api.todos('open', cursor || undefined)
    const since = Date.now() - PAST
    for (const t of got.items)
      if (t.remindAt && Date.parse(t.remindAt) >= since && t.access !== 'lost') items.push(itemOf(t))
    cursor = got.next
  }
  return items.slice(0, MOST_ITEMS)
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
// One at a time, so that the shell has them in order; what changed meanwhile is read after.
async function send(): Promise<void> {
  if (running) return void (again = true)
  running = true
  do {
    again = false
    const ask = asking
    asking = false
    try {
      const items = await read()
      if (!watching) break
      const answer = await setReminders(items, ask)
      note(items.length ? answer : null)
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
  void send()
}

/** Sends the list now, after every change, and as the app comes and goes, until the returned function is called. */
export function watchReminders(): () => void {
  if (!remindsByShell()) return () => undefined
  watching = true
  const off = onAppState(() => remindersChanged())
  remindersChanged()
  return () => {
    watching = false
    asking = false
    off?.()
    note(null)
  }
}
