// The ids of the writes (docs/api.md, "Answers that never came"): the server makes a write once however often its id
// arrives. Each write has a new one, but for the write of which no answer came: its id is kept for as long as the server
// remembers it, and the next identical write takes it, so a person who presses again after a lost answer makes one page
// and not two. Two identical writes that were both answered have two ids: two empty pages made on purpose are two.

export const REQUEST_HEADER = 'PetalBook-Request'
const KEEP_MS = 10 * 60_000

export interface WriteId {
  id: string
  // When it was first sent.
  since: number
  // It was sent before, by an earlier press, and no answer came.
  reused: boolean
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

export function createWriteIds(now: () => number) {
  // By what was sent and for whom, without the body: a write looks at the bodies only when there is something to find.
  const kept = new Map<string, { body: string; id: string; since: number; instance: string }[]>()

  const fresh = (place: string) => {
    const list = (kept.get(place) ?? []).filter((k) => now() - k.since < KEEP_MS)
    if (list.length) kept.set(place, list)
    else kept.delete(place)
    return list
  }

  return {
    // The id of a write about to be sent to `place` (method, address, organization). `instance` is the running server:
    // another one remembers nothing, so the ids from before are of no use.
    take(place: string, body: string | Blob | undefined, instance: string | null): WriteId {
      const list = fresh(place)
      if (list.length) {
        const key = bodyKey(body)
        const at = list.findIndex((k) => k.body === key && k.instance === instance)
        if (at >= 0) {
          const [k] = list.splice(at, 1)
          return { id: k.id, since: k.since, reused: true }
        }
      }
      return { id: randomId(), since: now(), reused: false }
    },
    // No answer came: the next identical write is this one. Says whether it can be.
    keep(place: string, body: string | Blob | undefined, w: WriteId, instance: string | null): boolean {
      if (instance === null || now() - w.since >= KEEP_MS) return false
      kept.set(place, [...fresh(place), { body: bodyKey(body), id: w.id, since: w.since, instance }])
      return true
    },
    // Whether the server, if it is the same, still remembers the write.
    remembered: (w: WriteId) => now() - w.since < KEEP_MS,
    clear: () => kept.clear(),
  }
}
export const writeIds = createWriteIds(() => performance.now())
