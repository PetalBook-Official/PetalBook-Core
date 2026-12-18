// The organizations a person entered in the console lately, remembered on this device for each person (by their user
// id), newest first. Only the ids are kept: the names are read where they are shown, and an id that no longer leads to
// an organization is taken out there (forget). A change is told to the components that read it (useRecentScopes).

import { useMemo, useSyncExternalStore } from 'react'

export const RECENT_SCOPES_MAX = 5

const keyOf = (user: string) => `pb.admin.recentScopes.${user}`

const listeners = new Set<() => void>()
const subscribe = (fn: () => void) => {
  listeners.add(fn)
  return () => void listeners.delete(fn)
}
const told = () => listeners.forEach((fn) => fn())

function raw(user: string | null | undefined): string | null {
  if (!user) return null
  try {
    return localStorage.getItem(keyOf(user))
  } catch {
    return null
  }
}

function parse(text: string | null): string[] {
  try {
    const raw: unknown = JSON.parse(text ?? '[]')
    if (!Array.isArray(raw)) return []
    const ids = raw.filter((x): x is string => typeof x === 'string' && x !== '')
    return [...new Set(ids)].slice(0, RECENT_SCOPES_MAX)
  } catch {
    return []
  }
}

export const recentScopes = (user: string | null | undefined): string[] => parse(raw(user))

// The remembered places of a person, read again whenever they change.
export function useRecentScopes(user: string | null | undefined): string[] {
  const text = useSyncExternalStore(subscribe, () => raw(user))
  return useMemo(() => parse(text), [text])
}

function store(user: string, ids: string[]) {
  try {
    if (ids.length === 0) localStorage.removeItem(keyOf(user))
    else localStorage.setItem(keyOf(user), JSON.stringify(ids.slice(0, RECENT_SCOPES_MAX)))
  } catch {
    // Storage full or refused: the list is a convenience.
  }
  told()
}

// Puts an organization first, once.
export function rememberScope(user: string | null | undefined, id: string) {
  if (!user || !id) return
  const now = recentScopes(user)
  if (now[0] === id) return
  store(user, [id, ...now.filter((x) => x !== id)])
}

// Takes out the ids that no longer lead to an organization.
export function forgetScopes(user: string | null | undefined, gone: readonly string[]) {
  if (!user || gone.length === 0) return
  const now = recentScopes(user)
  const kept = now.filter((x) => !gone.includes(x))
  if (kept.length !== now.length) store(user, kept)
}
