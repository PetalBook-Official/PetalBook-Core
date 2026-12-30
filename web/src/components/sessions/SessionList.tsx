import { useRef, useState, type ReactNode } from 'react'
import { Search } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Rows } from '@/components/ui/motion'
import { tcl } from '@/i18n/clients'
import { scrollFadeUpDownClass, useScrollFadeDown } from '@/components/ui/scroll-fade'

const words = tcl.devices
// How many show before "View all", and from how many on there is a search.
const FEW = 5
const SEARCH_FROM = 10

// A list of sign-ins: a few of them, this device always among these; then all of them in a box that scrolls, with a
// search where they are many.
export function SessionList<T extends { id: string; current?: boolean }>({
  items,
  textOf,
  render,
  slot,
  className = '',
}: {
  items: T[]
  // What the search looks in.
  textOf: (item: T) => string
  // A row, keyed by its id.
  render: (item: T) => ReactNode
  slot: string
  className?: string
}) {
  const [all, setAll] = useState(false)
  const [text, setText] = useState('')
  // One more than the few is shown whole: a button for a single row saves nothing.
  const short = !all && items.length > FEW + 1
  const q = all ? text.trim().toLowerCase() : ''
  let shown = q ? items.filter((s) => textOf(s).toLowerCase().includes(q)) : items
  if (short) {
    const few = items.slice(0, FEW)
    const own = items.find((s) => s.current)
    shown = own && !few.includes(own) ? [...few.slice(0, FEW - 1), own] : few
  }
  const long = all && items.length > SEARCH_FROM
  const box = useRef<HTMLDivElement>(null)
  useScrollFadeDown(box)
  return (
    <>
      {long && (
        <div className={`relative ${className ? '' : 'mx-4 my-2'}`}>
          <Search
            aria-hidden="true"
            className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground"
          />
          <Input
            type="search"
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder={words.search}
            aria-label={words.search}
            className="pl-8"
            autoComplete="off"
          />
        </div>
      )}
      <Rows
        box={box}
        className={`min-w-0 divide-y divide-border/60 empty:hidden ${long ? `max-h-[min(28rem,60dvh)] overscroll-contain ${scrollFadeUpDownClass}` : ''} ${className}`}
        data-slot={slot}
      >
        {shown.map(render)}
      </Rows>
      {q !== '' && shown.length === 0 && (
        <p className={`pb-fade text-sm text-muted-foreground ${className ? '' : 'px-4 py-3'}`}>{words.noMatch}</p>
      )}
      {short && (
        <Button
          type="button"
          variant="ghost"
          className={`self-start ${className ? '' : 'mx-2 my-1'}`}
          onClick={() => setAll(true)}
        >
          {words.viewAll(items.length)}
        </Button>
      )}
    </>
  )
}
