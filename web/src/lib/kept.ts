import { useCallback, useEffect, useState, type RefObject, type SetStateAction } from 'react'

// What was typed into a dialog that was closed without being sent: there again when it is opened again. Back, Escape
// and a press outside close a dialog as easily by accident as on purpose. Kept in memory only, while the tab lives, and
// gone when another person is signed in. A switch of organization drops nothing: the key of what is about one
// organization names it. What is sent, and what is canceled with its button, is dropped.

const kept = new Map<string, unknown>()

// Others that hold something typed and not sent: called when it is no longer the person's.
const forgetting = new Set<() => void>()
export const onForget = (fn: () => void) => void forgetting.add(fn)

/** For another person. */
export const forgetKept = () => {
  kept.clear()
  forgetting.forEach((fn) => fn())
}

const same = (a: unknown, b: unknown) =>
  Object.is(a, b) || (a instanceof Set && b instanceof Set && a.size === b.size && [...a].every((x) => b.has(x)))

/** `useState` whose value outlives the dialog. `key` names the form, what the form is about, and the field. */
export function useKept<T>(key: string, initial: T): [T, (value: SetStateAction<T>) => void] {
  const [start] = useState(() => initial)
  const [value, setValue] = useState<T>(() => (kept.has(key) ? (kept.get(key) as T) : initial))
  const set = useCallback(
    (next: SetStateAction<T>) =>
      setValue((was) => {
        const now = typeof next === 'function' ? (next as (was: T) => T)(was) : next
        // What is as it started was not changed: the next opening starts from what is true then.
        if (same(now, start)) kept.delete(key)
        else kept.set(key, now)
        return now
      }),
    [key, start],
  )
  return [value, set]
}

/** Keeps a value for a field of a form that is not open. */
export const keep = (key: string, value: unknown) => void kept.set(key, value)

/** Tells the dialog around a form, through `ref`, what decides whether it may close: a send on its way, input held. */
export function useTold(ref: RefObject<boolean> | undefined, value: boolean) {
  useEffect(() => {
    if (!ref) return
    ref.current = value
    return () => {
      ref.current = false
    }
  }, [ref, value])
}

/** Drops every field of a form: the keys that begin with `form`. */
export function dropKept(form: string) {
  for (const key of [...kept.keys()]) if (key.startsWith(form)) kept.delete(key)
}
