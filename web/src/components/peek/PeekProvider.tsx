import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type MouseEvent,
  type ReactNode,
  type RefObject,
} from 'react'
import { PanelRight } from 'lucide-react'
import { cn } from 'cn'
import { touchHit } from '@/lib/touch'
import { t } from '@/i18n'
import { getPeekClick, usePeek, type Peek } from './usePeek'

// The side peek of one listing: which page is in it, the order its previous and next follow, and how a row opens it.
// A listing gives the order of its rows; a layout that reads its own rows (the table, the board, reading) gives its
// own instead, while it is shown.

interface PeekContext extends Peek {
  // Whether a plain click on a row opens the peek (the person's choice, and not on a phone).
  clickOpens: boolean
  order: string[]
  setOwnOrder: (ids: string[] | null) => void
  // What opened the peek, to give the focus back to when it closes.
  opener: RefObject<HTMLElement | null>
  openFrom: (id: string, opener: HTMLElement | null) => void
}

const Ctx = createContext<PeekContext | null>(null)

export const usePeekContext = () => useContext(Ctx)

export function PeekProvider({ order, children }: { order: string[]; children: ReactNode }) {
  const peek = usePeek()
  // Read once for the listing: the choice is made on the settings page, which is another page.
  const [click] = useState(getPeekClick)
  const [own, setOwnOrder] = useState<string[] | null>(null)
  const opener = useRef<HTMLElement | null>(null)
  const value: PeekContext = {
    ...peek,
    clickOpens: peek.available && click === 'peek',
    order: own ?? order,
    setOwnOrder,
    opener,
    openFrom: (id, from) => {
      if (!peek.current) opener.current = from
      peek.open(id)
    },
  }
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}

/** A layout that reads its own rows names them here, in the order shown, for the peek's previous and next. */
export function usePeekOrder(ids: string[]) {
  const set = useContext(Ctx)?.setOwnOrder
  const key = ids.join('\n')
  // eslint-disable-next-line react-hooks/exhaustive-deps -- the ids by value, not the array of each render
  const stable = useMemo(() => ids, [key])
  useEffect(() => {
    if (!set) return
    set(stable)
    return () => set(null)
  }, [set, stable])
}

export interface EntryPeek {
  // Whether a plain click opens the peek.
  available: boolean
  open: (opener: HTMLElement | null) => void
}

/** What a row of page `id` needs to open it in the peek; undefined outside a listing that has one. */
export function useEntryPeek(id: string | undefined): EntryPeek | undefined {
  const ctx = useContext(Ctx)
  if (!ctx || id === undefined) return undefined
  return { available: ctx.clickOpens, open: (from) => ctx.openFrom(id, from) }
}

/** Opens page `id` beside the listing, whatever a click does; null where there is no peek (no listing, a phone). */
export function useOpenBeside(): ((id: string, opener?: HTMLElement | null) => void) | null {
  const ctx = useContext(Ctx)
  if (!ctx?.available) return null
  return (id, from = null) => ctx.openFrom(id, from)
}

/** The peek's part of the click rule of a row (see entryClick): a plain left click opens the peek instead of the page,
 *  when the person chose that. Any modifier, or another button, is left to the browser and the selection. */
export function peekClick(e: MouseEvent, peek: EntryPeek | undefined) {
  if (!peek?.available || e.defaultPrevented) return
  if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return
  e.preventDefault()
  peek.open(e.currentTarget instanceof HTMLElement ? e.currentTarget : null)
}

// "Open beside": the button at the end of a page's row or card, next to its "…", for a peek whatever a click does.
// Seen on hover or focus with a mouse, always on a touch screen, where it is 44 px to hit.
// `hit` false is for a row that sizes its buttons itself (the files table's own 32 px actions).
export function OpenBesideButton({
  id,
  label,
  className = '',
  hit = true,
}: {
  id: string
  label: string
  className?: string
  hit?: boolean
}) {
  const open = useOpenBeside()
  if (!open) return null
  const name = `${t.peek.openBeside}: ${label}`
  return (
    <button
      type="button"
      data-slot="open-beside"
      aria-label={name}
      title={t.peek.openBeside}
      onClick={(e) => {
        e.preventDefault()
        e.stopPropagation()
        open(id, e.currentTarget)
      }}
      className={cn(
        'flex size-7 shrink-0 items-center justify-center rounded-md text-muted-foreground opacity-0 transition-opacity outline-none group-focus-within/entry:opacity-100 group-hover/entry:opacity-100 pointer-coarse:opacity-100 hover:bg-muted hover:text-foreground focus-visible:opacity-100 focus-visible:ring-2 focus-visible:ring-ring/50',
        hit && touchHit,
        className,
      )}
    >
      <PanelRight className="size-4" />
    </button>
  )
}
