// What the server does so that a client can tell its answers from a network's, and can send a write again: the headers
// on every answer, the ping, and the writes it remembers by their id (docs/api.md, "Answers that never came").

import { reply, type Reply } from './kit.ts'

const MARK = /^[\w.~-]{1,64}$/
const KEEP_MS = 10 * 60_000
const LARGEST = 1 << 20
// Writes that are made each time they are sent.
const NOT_REMEMBERED = /^(PUT \/api\/spaces\/[^/]+\/pages\/[^/]+\/draft|POST \/api\/spaces\/[^/]+\/import)$/

export function createAnswers(now: () => number) {
  const instance = crypto.randomUUID()
  const made = new Map<string, { at: number; answer: Reply; body: string }>()

  // Every answer under /api/ says that it is the server's.
  const mark = (path: string, answer: Reply): Reply =>
    path.startsWith('/api/')
      ? { ...answer, headers: { ...answer.headers, 'PetalBook-API': '1', 'PetalBook-Instance': instance } }
      : answer

  function ping(search: string): Reply {
    const n = new URLSearchParams(search).get('n') ?? ''
    if (!MARK.test(n)) return reply(400, { error: 'invalid', message: 'Give a random value in n.' })
    return reply(204, undefined, { 'PetalBook-Ping': n, 'Cache-Control': 'no-store' })
  }

  // Makes the write, or answers what the write of the same id was answered. Nothing is remembered of someone who is not
  // signed in (`person` null).
  function once(
    w: { person: string | null; tenant: string; method: string; target: string; id: string | null; body: string },
    make: () => Reply,
  ): Reply {
    const path = w.target.split('?')[0]
    if (w.id === null || w.person === null || w.method === 'GET') return make()
    if (NOT_REMEMBERED.test(`${w.method} ${path}`)) return make()
    if (!MARK.test(w.id)) return reply(400, { error: 'invalid', message: 'PetalBook-Request is one id.' })
    for (const [key, m] of made) if (now() - m.at >= KEEP_MS) made.delete(key)
    const key = JSON.stringify([w.person, w.tenant, w.method, w.target, w.id])
    const before = made.get(key)
    if (before)
      return before.body === w.body
        ? before.answer
        : reply(400, { error: 'invalid', message: 'This PetalBook-Request was used for a write with another body.' })
    const answer = make()
    if (answer.status < 200 || answer.status > 299) return answer
    // The answer as it is now: the routes hand out objects that change later.
    const text = answer.body === undefined ? undefined : JSON.stringify(answer.body)
    const location = answer.headers?.Location
    const kept =
      (text?.length ?? 0) > LARGEST
        ? reply(
            409,
            { error: 'already_done', message: 'This was done already; its answer is not kept.' },
            location ? { Location: location } : undefined,
          )
        : { ...answer, body: text === undefined ? undefined : JSON.parse(text) }
    made.set(key, { at: now(), answer: kept, body: w.body })
    return answer
  }

  return { mark, ping, once }
}
