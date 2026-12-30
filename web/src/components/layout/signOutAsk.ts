// What useSignOut asks before somebody signs out with texts that the server does not have, and SignOutQuestion shows.
// The question is mounted once, above every page, so that the pages a session is held at ask it too.

import type { Why } from '@/editor/draftSender'
import type { UnsentText } from '@/editor/unsentOf'

/** So many texts are named at first; the others once the person asks for them. */
export const NAMED = 3

/** The `id` of texts nobody can send from here: those beside a kept space (with its id), and what only the app knows of. */
export const BESIDE = 'beside:'
/** The `id` of such a line for all of a kept space (with its id). These come first, and every one of them is named. */
export const WHOLE = `${BESIDE}all:`
/** The `id` of a kept space of which nobody knows whether something in it was not sent (with its id). Its name is the text's. */
export const UNCHECKED = 'unchecked:'

/** A line for what nobody can send from here. */
export const besideLine = (space: string, name: string, raw: string, id = BESIDE): UnsentText => ({
  kind: 'device',
  id: id + space,
  ref: '',
  space,
  raw,
  name,
  goes: 'stays',
})

export interface Asks {
  texts: UnsentText[]
  // After a round of sending: why which text is still here, by its `id`.
  left?: ReadonlyMap<string, Why>
  // The session is held: nothing of the person can be reached.
  held: boolean
  // Texts can stay on this device.
  keeps: boolean
  // There are changes in spaces the app keeps here, which go with the sign-out: it can save them as files first. The other
  // texts stay on this device then.
  exports?: boolean
  // Looks up the names that are missing, of texts further down (`signOutAsk.named`): called once the person looks at them.
  name?: () => void
  // It was asked before, and something else is there by now.
  changed?: boolean
  // The app could not sign out: the only way on is to delete what is on this device. No texts are named.
  broken?: boolean
  // A newer version of the app made what is on this device: only an update opens it, and nothing of it is deleted. `leaves`:
  // the app can sign out and leave it here. No texts are named.
  newer?: 'leaves' | 'only'
}
export type Answer = 'send' | 'keep' | 'export' | 'delete' | 'leave'
export type Phase =
  | { is: 'asking' }
  | { is: 'sending'; at: number; of: number; stop: () => void; stopping: boolean }
  // The answer is given, and the session is being ended.
  // (`stop`: the app is still sending, and can be told to end that.)
  | { is: 'leaving'; stop?: () => void; stopping?: boolean }
export interface Shown {
  open: boolean
  asks: Asks
  phase: Phase
}

let shown: Shown | null = null
let reply: ((answer: Answer | null) => void) | null = null
let hosts = 0
const listeners = new Set<() => void>()
function set(next: Shown | null) {
  shown = next
  listeners.forEach((fn) => fn())
}

export const signOutAsk = {
  shown: () => shown,
  subscribe: (fn: () => void) => {
    listeners.add(fn)
    return () => void listeners.delete(fn)
  },
  // The part that shows it is there, until the returned function is called.
  host: () => {
    hosts++
    return () => {
      hosts--
      if (hosts === 0) signOutAsk.gone()
    }
  },
  // The person's answer; null: they do not sign out.
  answer: (answer: Answer | null) => {
    const to = reply
    reply = null
    to?.(answer)
  },
  // It has left the screen.
  gone: () => {
    signOutAsk.answer(null)
    set(null)
  },

  // For useSignOut. Null as well when nobody can be asked.
  ask: (asks: Asks): Promise<Answer | null> => {
    signOutAsk.answer(null)
    if (hosts === 0) return Promise.resolve(null)
    set({ open: true, asks, phase: { is: 'asking' } })
    return new Promise((done) => (reply = done))
  },
  // Names of some of the texts, by their `id`.
  named: (names: ReadonlyMap<string, string>) =>
    shown &&
    set({
      ...shown,
      asks: {
        ...shown.asks,
        texts: shown.asks.texts.map((x) => (names.has(x.id) ? { ...x, name: names.get(x.id)! } : x)),
      },
    }),
  phase: (phase: Phase) => shown && set({ ...shown, phase }),
  close: () => {
    signOutAsk.answer(null)
    if (shown?.open) set({ ...shown, open: false })
  },
}
