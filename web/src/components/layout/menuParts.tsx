import { useRef, type ComponentProps, type KeyboardEvent, type ReactNode } from 'react'
import { cn } from 'cn'
import { scrollFadeDownClass, useScrollFadeDown } from '@/components/ui/scroll-fade'
import { matchRange } from '@/lib/spaceList'

// What the two steps of the space menu are made of.

// A finger needs more room than a pointer.
export const ROW = 'gap-2.5 max-md:min-h-11 pointer-coarse:min-h-11'
// The rows one under the other. The space in use keeps its ground, so the ground of the row under the pointer needs a gap
// to it: without one the two are a single block.
export const ROWS = 'flex flex-col gap-0.5'
const NOTE = 'truncate text-xs text-muted-foreground'

// The menu's search box: a box of its own in the menu, not one of its items.
export const SEARCH =
  'my-1 h-9 w-full shrink-0 rounded-md border border-input bg-background px-2.5 text-base outline-none placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring/50 pointer-coarse:h-11 max-md:h-11 md:text-sm'

const items = (within: Element) => [...within.querySelectorAll<HTMLElement>('[role^="menuitem"]')]
const follows = (a: Node, b: Node) => !!(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING)

// The menu goes through its items with the arrows. A search box between them is one stop of the same way: down from
// the item before it and up from the item after it lead into it.
export function intoSearch(e: KeyboardEvent<HTMLElement>) {
  if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return
  const menu = e.currentTarget
  const box = menu.querySelector<HTMLInputElement>('input[type="search"]')
  const at = e.target as HTMLElement
  if (!box || at === box) return
  const all = items(menu)
  const before = all.filter((x) => follows(x, box))
  const next = e.key === 'ArrowDown' ? before.at(-1) : all[before.length]
  if (at !== next) return
  e.preventDefault()
  e.stopPropagation()
  box.focus()
}

// In the box the letters are the search's (the menu would find an item by them), and up and down leave it.
export function inSearch(e: KeyboardEvent<HTMLInputElement>) {
  if (e.key === 'Escape' || e.key === 'Tab') return
  e.stopPropagation()
  if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return
  const box = e.currentTarget
  const all = items(box.closest('[role="menu"]')!)
  const before = all.filter((x) => follows(x, box))
  const next = e.key === 'ArrowDown' ? all[before.length] : before.at(-1)
  if (!next) return
  e.preventDefault()
  next.focus()
}

// A name with what a search found in it marked.
function Name({ name, query }: { name: string; query: string }) {
  const found = matchRange(name, query)
  return (
    <span className="truncate" data-slot="menu-name">
      {found ? (
        <>
          {name.slice(0, found[0])}
          <mark className="bg-transparent font-semibold text-primary">{name.slice(found[0], found[1])}</mark>
          {name.slice(found[1])}
        </>
      ) : (
        name
      )}
    </span>
  )
}

// What a row says: its name, and a small line under it where there is something to say.
export function Words({ name, note, query = '' }: { name: string; note?: ReactNode; query?: string }) {
  return (
    <span className="flex min-w-0 flex-1 flex-col text-left leading-tight">
      <Name name={name} query={query} />
      {note && <span className={NOTE}>{note}</span>}
    </span>
  )
}

// The part of a step that scrolls. It is as high as the window leaves it, down to 8rem (`gives`: two rows are less than
// that, and stay whole).
export function ScrollList({ gives, className, ...props }: ComponentProps<'div'> & { gives: boolean }) {
  const list = useRef<HTMLDivElement>(null)
  useScrollFadeDown(list)
  return (
    <div
      ref={list}
      className={cn('max-h-[min(26rem,60dvh)]', scrollFadeDownClass, gives && 'min-h-32 shrink!', className)}
      {...props}
    />
  )
}
