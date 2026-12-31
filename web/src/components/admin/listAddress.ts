import { useEffect, useRef, useState } from 'react'
import { useLocation, useSearchParams } from 'react-router'
import { ApiError } from '@/api/client'

// What a list shows is kept in its entry of the history, so that Back and a reload find it as it was left. A change takes
// the entry's place: Back leaves the list, however much was typed or chosen.
//
// - The filters, the order and how many rows are drawn are in the address. What an address says and does not exist is as
//   if it said nothing; whoever reads a name says what exists (`oneOf`).
// - The words, and the cursors of the pages come to with them, are in the entry's state and never in the address: words
//   may be a person's name or email, and the server's cursor for an order by name has the name of the last row. An address
//   is kept by the browser, copied, and written to the logs of what it passes.

const STATE = 'adminList'
// Not for an address. One that has them all the same is cleared of them, and nothing is made of what they say.
const PRIVATE = ['q', 'after']
const ROWS = 'rows'

interface Kept {
  // The list it is of: a state may be handed on to another page.
  list: string
  q: string
  after: string[]
}
function keptIn(state: unknown, list: string): Kept {
  const kept = (state as Record<string, Partial<Kept> | undefined> | null)?.[STATE]
  if (kept?.list !== list) return { list, q: '', after: [] }
  const { q, after } = kept
  return {
    list,
    q: typeof q === 'string' ? q : '',
    after: Array.isArray(after) ? after.filter((c) => typeof c === 'string' && c !== '') : [],
  }
}

export function useListAddress(list: string) {
  const [params, setParams] = useSearchParams()
  const { key, state } = useLocation()
  const { q, after } = keptIn(state, list)
  // The scroll of an entry is kept as it scrolls (lib/navPlaces), and the entry that took its place has not scrolled yet.
  const first = useRef(key)
  useEffect(() => {
    if (first.current !== key) window.dispatchEvent(new Event('scroll'))
  }, [key])
  const write = (patch: Record<string, string>, kept: Omit<Kept, 'list'>) =>
    setParams(
      (prev) => {
        const to = new URLSearchParams(prev)
        for (const name of PRIVATE) to.delete(name)
        for (const [name, value] of Object.entries(patch)) {
          if (value) to.set(name, value)
          else to.delete(name)
        }
        return to
      },
      // (What else the state says is another's.)
      { replace: true, state: { ...(state as object | null), [STATE]: { list, ...kept } } },
    )
  const tidy = useRef(() => {})
  useEffect(() => {
    tidy.current = () => write({}, { q, after })
  })
  const untidy = PRIVATE.some((name) => params.has(name))
  useEffect(() => {
    if (untidy) tidy.current()
  }, [untidy])
  return {
    get: (name: string) => params.get(name) ?? '',
    oneOf: <T extends string>(name: string, values: readonly T[]): T | '' =>
      values.find((v) => v === params.get(name)) ?? '',
    // Any change but one of the page itself starts again at the first page, and at the first rows.
    set: (patch: Record<string, string>) => write({ [ROWS]: '', ...patch }, { q, after: [] }),
    q,
    search: (words: string) => write({ [ROWS]: '' }, { q: words, after: [] }),
    after,
    turn: (to: string[]) => write({}, { q, after: to }),
  }
}
export type ListAddress = ReturnType<typeof useListAddress>

const TYPED_MS = 300

// The words of the search field: `text` is what is typed, `q` what the list is searched by, a moment after.
export function useListWords({ q, search }: ListAddress) {
  const [text, setText] = useState(q)
  // What the entry said last, and what was typed into it from here: any other change of it is one to show in the field.
  const [seen, setSeen] = useState(q)
  const [typed, setTyped] = useState(q)
  if (seen !== q) {
    setSeen(q)
    if (typed !== q) {
      setTyped(q)
      setText(q)
    }
  }
  const latest = useRef(search)
  useEffect(() => {
    latest.current = search
  })
  useEffect(() => {
    const words = text.trim()
    if (words === q) return
    const timer = setTimeout(() => {
      setTyped(words)
      latest.current(words)
    }, TYPED_MS)
    return () => clearTimeout(timer)
  }, [text, q])
  return { text, setText, q }
}

// Previous and next over a list the server pages by cursor. The entry has the cursor of each page after the first, so
// that going back asks for the same pages again. `limit` is how many to a page: another number starts over.
export function useListPages({ after: cursors, turn }: ListAddress, limit: number) {
  const cursor = cursors.at(-1) ?? ''
  const latest = useRef(turn)
  useEffect(() => {
    latest.current = turn
  })
  const before = useRef(limit)
  useEffect(() => {
    if (before.current === limit) return
    before.current = limit
    latest.current([])
  }, [limit])
  return {
    cursor,
    page: cursors.length + 1,
    hasPrev: cursors.length > 0,
    next: (to: string) => {
      if (to) turn([...cursors, to])
    },
    prev: () => turn(cursors.slice(0, -1)),
    first: () => turn([]),
  }
}

// Whether the server did not take the cursor (an address changed by hand, or one of an older server): the first page is asked for
// in its place, and the list waits for that.
export function usePageRefused({ cursor, first }: ReturnType<typeof useListPages>, error: unknown): boolean {
  const refused = cursor !== '' && error instanceof ApiError && error.status === 400
  const latest = useRef(first)
  useEffect(() => {
    latest.current = first
  })
  useEffect(() => {
    if (refused) latest.current()
  }, [refused])
  return refused
}
