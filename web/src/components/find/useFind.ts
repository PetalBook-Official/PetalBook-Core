// The state of one search field and what it finds. The index (the words of its pages in the language of the page, and the rules
// of matching) is read at the first use; nothing is asked of the server while typing.

import { useId, useState } from 'react'
import { loadTexts } from './texts'
import type { Entry, Index } from './types'

export function useFind<C>(load: () => Promise<Index<C>>, context: () => C) {
  const id = useId()
  const [query, setText] = useState('')
  const [index, setIndex] = useState<Index<C> | null>(null)
  const [used, setUsed] = useState(false)
  const [active, setActive] = useState(0)
  const start = () => {
    setUsed(true)
    // A read that failed is made again at the next letter.
    if (!index)
      void Promise.all([load(), loadTexts()]).then(
        ([read]) => setIndex(() => read),
        () => {},
      )
  }
  const searching = query.trim() !== ''
  const hits: Entry[] = index && searching ? index.search(index.build(context()), query) : []
  return {
    id,
    query,
    searching,
    // The index is there: what is not among the hits is not found.
    ready: !!index,
    used,
    hits,
    active: Math.min(active, Math.max(0, hits.length - 1)),
    setActive,
    start,
    setQuery: (q: string) => {
      setText(q)
      setActive(0)
      if (q) start()
    },
    show: (entry: Entry) => {
      if (entry.spot) index?.showSpot(entry.spot, entry.to)
    },
  }
}

export type Find = ReturnType<typeof useFind>
