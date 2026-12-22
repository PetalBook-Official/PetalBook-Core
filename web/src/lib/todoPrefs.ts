// The person's last choice of "Also send me an email" when setting a reminder (docs/api.md, "To-dos"): the preference
// `pb.todos.email`, kept with their other preferences. On until they turn it off.

import { useSyncExternalStore } from 'react'
import { prefsStore } from './prefsStore'
import { syncedPrefs } from './syncedPrefs'

export const TODO_EMAIL_PREF = 'pb.todos.email'

export function getTodoEmail(): boolean {
  return prefsStore().read(TODO_EMAIL_PREF) !== false
}

const listeners = new Set<() => void>()
export function setTodoEmail(on: boolean): void {
  if (on) prefsStore().remove(TODO_EMAIL_PREF)
  else prefsStore().write(TODO_EMAIL_PREF, false)
  listeners.forEach((fn) => fn())
}

function subscribe(fn: () => void): () => void {
  listeners.add(fn)
  const off = syncedPrefs()?.subscribe(fn)
  return () => {
    listeners.delete(fn)
    off?.()
  }
}
export const useTodoEmail = (): boolean => useSyncExternalStore(subscribe, getTodoEmail)
