import { useEffect, useRef, useState } from 'react'
import { useLocation, useSearchParams } from 'react-router'
import { ApiError } from '@/api/client'

// What a list shows (its words, filters, order and page) is in its address, so that Back and a reload find it as it was
// left. A change takes the entry's place in the history: Back leaves the list, however much was typed or chosen. What an
// address says and does not exist is as if it said nothing; whoever reads a name says what exists (`oneOf`).

type Patch = Record<string, string | readonly string[]>
const PAGE = 'after'
const ROWS = 'rows'

export function useListAddress() {
  const [params, setParams] = useSearchParams()
  const { key, state } = useLocation()
  // The scroll of an entry is kept as it scrolls (lib/navPlaces), and the entry that took its place has not scrolled yet.
  const first = useRef(key)
  useEffect(() => {
    if (first.current !== key) window.dispatchEvent(new Event('scroll'))
  }, [key])
  // Any change but one of the page itself starts again at the first page, and at the first rows.
  const set = (patch: Patch) =>
    setParams(
      (prev) => {
        const to = new URLSearchParams(prev)
        for (const [name, value] of Object.entries({ [PAGE]: '', [ROWS]: '', ...patch })) {
          to.delete(name)
          for (const v of typeof value === 'string' ? [value] : value) if (v) to.append(name, v)
        }
        return to
      },
      { replace: true, state },
    )
  return {
    get: (name: string) => params.get(name) ?? '',
    all: (name: string) => params.getAll(name),
    oneOf: <T extends string>(name: string, values: readonly T[]): T | '' =>
      values.find((v) => v === params.get(name)) ?? '',
    set,
  }
}
export type ListAddress = ReturnType<typeof useListAddress>

const WORDS = 'q'
const TYPED_MS = 300

// The words of the search field: `text` is what is typed, `q` what the address says a moment after.
export function useAddressWords({ get, set }: ListAddress) {
  const q = get(WORDS).trim()
  const [text, setText] = useState(q)
  // What the address said last, and what was typed into it from here: any other change of it is one to show in the field.
  const [seen, setSeen] = useState(q)
  const [typed, setTyped] = useState(q)
  if (seen !== q) {
    setSeen(q)
    if (typed !== q) {
      setTyped(q)
      setText(q)
    }
  }
  const latest = useRef(set)
  useEffect(() => {
    latest.current = set
  })
  useEffect(() => {
    const words = text.trim()
    if (words === q) return
    const timer = setTimeout(() => {
      setTyped(words)
      latest.current({ [WORDS]: words })
    }, TYPED_MS)
    return () => clearTimeout(timer)
  }, [text, q])
  return { text, setText, q }
}

// Previous and next over a list the server pages by cursor. The address has the cursor of each page after the first, so
// that going back asks for the same pages again. `limit` is how many to a page: another number starts over.
export function useAddressPages({ all, set }: ListAddress, limit: number) {
  const cursors = all(PAGE).filter(Boolean)
  const cursor = cursors.at(-1) ?? ''
  const latest = useRef(set)
  useEffect(() => {
    latest.current = set
  })
  const before = useRef(limit)
  useEffect(() => {
    if (before.current === limit) return
    before.current = limit
    latest.current({})
  }, [limit])
  return {
    cursor,
    page: cursors.length + 1,
    hasPrev: cursors.length > 0,
    next: (to: string) => {
      if (to) set({ [PAGE]: [...cursors, to] })
    },
    prev: () => set({ [PAGE]: cursors.slice(0, -1) }),
    first: () => set({}),
  }
}

// Whether the server did not take the cursor (an address made by hand, or for another order): the first page is asked for
// in its place, and the list waits for that.
export function usePageRefused({ cursor, first }: ReturnType<typeof useAddressPages>, error: unknown): boolean {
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
