// The ids of the writes (docs/api.md, "Answers that never came"): the server makes a write once however often its id
// arrives. Each write has a new one, but for the write of which no answer came: its id is kept for as long as the server
// remembers it, and the next identical write takes it, so a person who presses again after a lost answer makes one page
// and not two, unless something was changed since that can have undone it. Two identical writes that were both answered have two ids: two empty pages made on purpose are two.

import { clock } from '@/lib/clock'
import { byItself, makesAnother, takesAway, type Method } from './limits'

export const REQUEST_HEADER = 'PetalBook-Request'
const KEEP_MS = 10 * 60_000

export interface WriteId {
  id: string
  // When it was first sent.
  since: number
  // The place of this press among all of them.
  order: number
  // An earlier press sent the same write, and no answer came. here: this id is that one's. elsewhere: the server was
  // started again since, and remembers nothing of it.
  before: 'here' | 'elsewhere' | null
}

// crypto.randomUUID is missing on a plain http address other than localhost; this is not.
export function randomId(): string {
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('')
}

// A digest of a text (two 32-bit halves, and its length). It only tells the person's own last writes apart, and an id
// used for another body is refused by the server.
function digest(s: string): string {
  let a = 0xdeadbeef
  let b = 0x41c6ce57
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i)
    a = Math.imul(a ^ c, 2654435761)
    b = Math.imul(b ^ c, 1597334677)
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909)
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909)
  return `${(b >>> 0).toString(36)}.${(a >>> 0).toString(36)}.${s.length}`
}

// A file is the file it is: the same item of a list sent again.
const files = new WeakMap<Blob, string>()
const bodyKey = (body: string | Blob | undefined): string => {
  if (body === undefined || typeof body === 'string') return digest(body ?? '')
  let key = files.get(body)
  if (!key) files.set(body, (key = `file ${randomId()}`))
  return key
}

interface Kept {
  body: string
  id: string
  since: number
  order: number
  instance: string
}

export function createWriteIds(now: () => number) {
  // By what was sent and for whom, without the body: a write looks at the bodies only when there is something to find.
  const kept = new Map<string, Kept[]>()
  let count = 0

  const only = (place: string, which: (k: Kept) => boolean) => {
    const list = (kept.get(place) ?? []).filter(which)
    if (list.length) kept.set(place, list)
    else kept.delete(place)
    return list
  }
  const fresh = (place: string) => only(place, (k) => now() - k.since < KEEP_MS)

  return {
    // The id of a write about to be sent to `place` (method, address, organization, each on its line). `instance` is
    // the running server: another one remembers nothing, so an id from before is of no use, and is not kept further.
    take(place: string, body: string | Blob | undefined, instance: string | null): WriteId {
      const order = ++count
      const list = fresh(place)
      if (list.length) {
        const key = bodyKey(body)
        const at = list.findIndex((k) => k.body === key)
        if (at >= 0) {
          const [k] = list.splice(at, 1)
          if (k.instance === instance) return { id: k.id, since: k.since, order, before: 'here' }
          return { id: randomId(), since: now(), order, before: 'elsewhere' }
        }
      }
      return { id: randomId(), since: now(), order, before: null }
    },
    // The id of a write whose sender remembers it: that of an earlier sending, or a new one.
    given(was: Pick<WriteId, 'id' | 'since'> | null, before: WriteId['before']): WriteId {
      return { id: was?.id ?? randomId(), since: was?.since ?? now(), order: ++count, before }
    },
    // No answer came: the next identical write is this one. Says whether it can be.
    keep(place: string, body: string | Blob | undefined, w: WriteId, instance: string | null): boolean {
      if (instance === null || now() - w.since >= KEEP_MS) return false
      const { id, since, order } = w
      kept.set(place, [...fresh(place), { body: bodyKey(body), id, since, order, instance }])
      return true
    },
    // The write to `place` was made, or may have been. It can have undone the ones before it whose answer was lost, and
    // an id of theirs would then bring back an old answer and change nothing. So they are writes of their own from now
    // on; but what makes one more of something is undone only by what takes things away, and would otherwise be made
    // twice.
    made(place: string, w: WriteId) {
      const [method, path] = parts(place)
      for (const other of [...kept.keys()]) {
        const [m, p] = parts(other)
        if (byItself(method, path) ? other !== place : makesAnother(m, p) && !takesAway(method, path)) continue
        only(other, (k) => k.order >= w.order)
      }
    },
    // Whether the server, if it is the same, still remembers the write.
    remembered: (w: Pick<WriteId, 'since'>) => now() - w.since < KEEP_MS,
    clear: () => kept.clear(),
  }
}
const parts = (place: string) => {
  const [method, path] = place.split('\n')
  return [method as Method, path.split('?')[0]] as const
}
export const writeIds = createWriteIds(clock.now)
