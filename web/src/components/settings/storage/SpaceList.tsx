import { useRef, useState, type ReactNode } from 'react'
import { ChevronRight } from 'lucide-react'
import { MeRow } from '@/components/layout/MeRow'
import { SpaceMark } from '@/components/spaces/SpaceMark'
import { Logo } from '@/components/brand/Logo'
import type { SpaceIcon } from '@/api/types'
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { ListEnd, ListSearch, useLongList } from '@/components/ui/long-list'
import { Rows, Swap } from '@/components/ui/motion'
import { SkeletonInline } from '@/components/ui/skeleton-inline'
import { useFinePointer } from '@/hooks/use-fine-pointer'
import { tds } from '@/i18n/deviceStorage'
import { formatBytes } from '@/lib/bytes'
import type { Size } from '@/lib/deviceStorage'
import { ROW_LIST, ROW_LIST_OUT } from '@/lib/listRow'

export interface SpaceRow {
  id: string
  name: string
  icon?: SpaceIcon | null
  size: Size
  note?: string
}

// How many are on the page; the others are in the dialog, this many more at each step.
const FIRST = 5
const STEP = 50

export function SizeText({ size }: { size: Size }) {
  if (size === 'waiting') return <SkeletonInline className="inline-block w-14">&nbsp;</SkeletonInline>
  const text = size === 'unavailable' ? tds.unavailable : formatBytes(size)
  return (
    <span className="shrink-0 text-sm text-muted-foreground tabular-nums">
      <Swap on={text}>{text}</Swap>
    </span>
  )
}

// The largest first. The order is that of when the list was opened, not changed under the finger: a space that came
// since stands at the end.
function useOpenedOrder(rows: SpaceRow[]): SpaceRow[] {
  const bySize = [...rows].sort(
    (a, b) =>
      (typeof b.size === 'number' ? b.size : -1) - (typeof a.size === 'number' ? a.size : -1) ||
      a.name.localeCompare(b.name),
  )
  const [order, setOrder] = useState<string[] | null>(null)
  if (!order && rows.length > 0 && !rows.some((r) => r.size === 'waiting')) setOrder(bySize.map((r) => r.id))
  if (!order) return bySize
  const at = new Map(order.map((id, i) => [id, i]))
  return bySize.sort((a, b) => (at.get(a.id) ?? order.length) - (at.get(b.id) ?? order.length))
}

function List({ rows, onPress }: { rows: SpaceRow[]; onPress: (id: string) => void }) {
  const two = rows.some((r) => r.note)
  return (
    <Rows as="ul" className={`${ROW_LIST} ${ROW_LIST_OUT} empty:hidden`}>
      {rows.map((r) => (
        <li key={r.id} data-space={r.id}>
          <MeRow
            mark={
              <SpaceMark
                icon={r.icon}
                className="size-[1.125rem]"
                fallback={
                  <span aria-hidden="true" className="inline-flex opacity-45 grayscale">
                    <Logo className="size-[1.125rem] rounded-[22%]" />
                  </span>
                }
              />
            }
            label={r.name}
            note={r.note}
            two={two}
            aria-haspopup="dialog"
            onClick={() => onPress(r.id)}
            end={
              <>
                <SizeText size={r.size} />
                <ChevronRight aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
              </>
            }
          />
        </li>
      ))}
    </Rows>
  )
}

/**
 * Spaces by size: the largest, and all of them in a dialog that can be searched. `dialog` draws the dialog of one that
 * was pressed, inside the list's dialog when it is open, so that it lies over it.
 */
export function SpaceList({
  rows,
  title,
  help,
  dialog,
}: {
  rows: SpaceRow[]
  title: string
  help: string
  dialog: (pressed: string | null, close: () => void) => ReactNode
}) {
  const ordered = useOpenedOrder(rows)
  const [all, setAll] = useState(false)
  const [pressed, setPressed] = useState<string | null>(null)
  const close = () => setPressed(null)
  // On a touch screen the search of the dialog does not take the focus: the keyboard would cover the list.
  const fine = useFinePointer()
  const head = useRef<HTMLDivElement>(null)
  return (
    <>
      <List rows={ordered.slice(0, FIRST)} onPress={setPressed} />
      {rows.length > FIRST && (
        <div className={ROW_LIST_OUT}>
          <MeRow
            label={tds.viewAll(rows.length)}
            aria-haspopup="dialog"
            onClick={() => setAll(true)}
            end={<ChevronRight aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />}
          />
        </div>
      )}
      <Dialog open={all} onOpenChange={setAll}>
        <DialogContent
          scroll
          className="sm:max-w-md"
          data-slot="storage-all"
          initialFocus={() => fine || (head.current?.closest<HTMLElement>('[role="dialog"]') ?? true)}
        >
          <DialogHeader ref={head} className="pr-9">
            <DialogTitle>{title}</DialogTitle>
            <DialogDescription>{help}</DialogDescription>
          </DialogHeader>
          <All rows={rows} onPress={setPressed} />
          {all && dialog(pressed, close)}
        </DialogContent>
      </Dialog>
      {!all && dialog(pressed, close)}
    </>
  )
}

function All({ rows, onPress }: { rows: SpaceRow[]; onPress: (id: string) => void }) {
  const ordered = useOpenedOrder(rows)
  const list = useLongList(ordered, (r) => r.name, { first: STEP })
  return (
    <>
      {list.search && <ListSearch value={list.query} onChange={list.setQuery} label={tds.search} />}
      <DialogBody className="grid-cols-[minmax(0,1fr)]">
        <List rows={list.shown} onPress={onPress} />
        <ListEnd none={list.none} next={list.next} onMore={list.showMore} />
      </DialogBody>
    </>
  )
}
