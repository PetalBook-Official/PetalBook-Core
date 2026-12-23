// Who this tab's requests are made for. The cookie is the browser's, so what one person began in the tab (a row of
// writes, a step after an await) could go out in the name of whoever signed in since: a request is bound to the person
// it is made for, and api/client refuses it when that is no longer who is signed in.
//
// The binding is taken as the organization is (lib/currentTenant): a function run for a person (runAs) makes its
// requests before its first await for them, and every request made later with the abort signal it was given. An
// organization's client runs its queries and mutations so (lib/tenantClient).

let current: string | null = null

// Who is signed in, as far as this tab has seen (api/client says).
export const currentPersonId = (): string | null => current

export function adoptCurrentPersonId(id: string | null): void {
  current = id
}

// While nobody is known here, a page may still show a person (api/client says when and whom): what is done on it is
// theirs.
let shownWhileUnknown: () => string | null = () => null
export function setShownWhileUnknown(fn: () => string | null): void {
  shownWhileUnknown = fn
}

// Whose an action made now is: the person signed in, else the one the page shows (null: nobody's). Decided when the
// action is made, so that it stays theirs through every step and repeat, also once another is known to be signed in.
export const actingPersonId = (): string | null => current ?? shownWhileUnknown()

const bySignal = new WeakMap<AbortSignal, string>()
let running: string | null = null

// Notes that requests made with signal are made for who.
export function bindPerson(signal: AbortSignal, who: string): void {
  bySignal.set(signal, who)
}

// Calls fn for who: every request it makes at once, and every one made later with `signal`, is made for them.
export function runAs<T>(who: string, fn: () => T, signal?: AbortSignal): T {
  if (signal) bySignal.set(signal, who)
  const prev = running
  running = who
  try {
    return fn()
  } finally {
    running = prev
  }
}

// The person a request is bound to: its signal's, the one decided beforehand (`made`), or that of the function making
// it (null: none, and it is made for whoever is signed in).
export function personOfRequest(signal?: AbortSignal | null, made?: string | null): string | null {
  return (signal ? bySignal.get(signal) : undefined) ?? made ?? running
}
