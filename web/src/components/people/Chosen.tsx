// What is chosen to be added: a few as chips side by side; many also as a list of its own, with a search.

import { useLayoutEffect, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { Mail, Users, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { ListEnd, ListSearch, useLongList } from '@/components/ui/long-list'
import { Rows } from '@/components/ui/motion'
import { flow, motionOk } from '@/lib/motion'
import { tp } from '@/i18n/people'
import { Address, AddressMark } from './Address'
import { Avatar } from './Avatar'
import { MAIL_PICK } from './inviteRules'
import type { Pick } from './PickBody'
import { ScrollDown } from '@/components/ui/scroll-down'

// More chips than these are not drawn: the rest are in the list.
const CHIPS = 6
// How many rows of the list are drawn at once: each address in it measures itself.
const STEP = 30

const isAddress = (p: Pick) => p.id.startsWith(MAIL_PICK)

export function Chosen({
  selected,
  onRemove,
  onClear,
}: {
  selected: ReadonlyMap<string, Pick>
  onRemove: (p: Pick) => void
  onClear: () => void
}) {
  const all = [...selected.values()]
  const [opened, setOpened] = useState(false)
  if (opened && all.length <= CHIPS) setOpened(false)
  const open = opened && all.length > CHIPS
  const root = useRef<HTMLDivElement>(null)
  const box = useRef<HTMLDivElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const more = useRef<HTMLButtonElement>(null)
  // The place of the one taken out: the focus goes to who stands there now, else to who is before.
  const place = useRef<number | null>(null)
  const elsewhere = () => root.current?.querySelector<HTMLElement>('[data-slot="list-search"]')
  useLayoutEffect(() => {
    const at = place.current
    if (at === null) return
    place.current = null
    const buttons = [...(root.current?.querySelectorAll<HTMLElement>('button[data-pick]') ?? [])].filter(
      (b) => !b.closest('[data-motion-ghost]'),
    )
    ;(buttons[at] ?? buttons[at - 1] ?? elsewhere() ?? document.getElementById('add-people-search'))?.focus()
  }, [selected])
  const remove = (p: Pick, at: number) => {
    // With the last one this goes, and the focus with it.
    if (selected.size === 1) document.getElementById('add-people-search')?.focus()
    else place.current = at
    onRemove(p)
  }
  // It opens and closes by its height alone.
  const show = (to: boolean) => {
    const el = box.current!
    const from = el.offsetHeight
    flushSync(() => setOpened(to))
    ;(to ? list.current : more.current)?.focus({ preventScroll: true })
    const height = el.offsetHeight
    // What closes it again is in view too, where the dialog has the room.
    if (to) el.scrollIntoView?.({ block: 'nearest' })
    if (motionOk())
      flow(el, [
        { height: `${from}px`, overflow: 'hidden' },
        { height: `${height}px`, overflow: 'hidden' },
      ])
  }
  return (
    <div ref={root} className="grid min-w-0 gap-2 text-sm" data-slot="picked">
      <div className="flex items-center justify-between gap-2">
        <span className="font-medium">{tp.selected(all.length)}</span>
        <Button type="button" variant="ghost" size="xs" onClick={onClear}>
          {tp.clearSelected}
        </Button>
      </div>
      <div ref={box} className="min-w-0">
        {open ? (
          <ChosenList all={all} boxRef={list} onRemove={remove} onClose={() => show(false)} />
        ) : (
          // The rows are as far apart as a finger's area of 44 px asks.
          <Rows
            aria-label={tp.selected(all.length)}
            className="flex min-w-0 flex-wrap items-center gap-2"
            data-slot="picked-chips"
          >
            {all.slice(0, CHIPS).map((p, i) => (
              <li
                key={p.id}
                className="flex min-h-7 max-w-full min-w-0 items-center gap-1.5 rounded-full bg-muted pr-1 pl-1.5 text-xs pointer-coarse:min-h-9"
              >
                <ChipMark pick={p} />
                <Words pick={p} />
                <Out pick={p} onClick={() => remove(p, i)} />
              </li>
            ))}
            {all.length > CHIPS && (
              <li key="more">
                <Button
                  ref={more}
                  type="button"
                  variant="outline"
                  size="sm"
                  className="rounded-full"
                  onClick={() => show(true)}
                >
                  {tp.viewAll(all.length)}
                </Button>
              </li>
            )}
          </Rows>
        )}
      </div>
    </div>
  )
}

function ChipMark({ pick }: { pick: Pick }) {
  if (!isAddress(pick) && !pick.group) return <Avatar id={pick.id} name={pick.label} username={pick.sub} size={20} />
  const Icon = isAddress(pick) ? Mail : Users
  return (
    <span className="flex size-5 shrink-0 items-center justify-center">
      <Icon aria-hidden="true" className="size-3.5 text-muted-foreground" />
    </span>
  )
}

// As wide as the words, and cut where there is not that much room. An address is cut in the middle, which it measures
// for itself and so takes no width of its own: an unseen copy gives it the width of the whole.
function Words({ pick }: { pick: Pick }) {
  if (!isAddress(pick))
    return (
      <span className="min-w-0 truncate" title={pick.label}>
        {pick.label}
      </span>
    )
  return (
    <span
      data-value={pick.label}
      className="grid min-w-0 grid-cols-[minmax(0,max-content)] before:invisible before:col-start-1 before:row-start-1 before:h-0 before:overflow-hidden before:pr-0.5 before:whitespace-nowrap before:content-[attr(data-value)]"
    >
      <Address value={pick.label} className="col-start-1 row-start-1" />
    </span>
  )
}

function Out({ pick, onClick }: { pick: Pick; onClick: () => void }) {
  return (
    <button
      type="button"
      data-pick=""
      aria-label={tp.unpick(pick.label)}
      onClick={onClick}
      className="flex size-5 shrink-0 touch-hit items-center justify-center rounded-full text-muted-foreground outline-none hover:bg-foreground/10 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:ring-inset pointer-coarse:size-7"
    >
      <X aria-hidden="true" className="size-3.5" />
    </button>
  )
}

function ChosenList({
  all,
  boxRef,
  onRemove,
  onClose,
}: {
  all: Pick[]
  // The box that scrolls.
  boxRef: React.RefObject<HTMLDivElement | null>
  onRemove: (p: Pick, at: number) => void
  onClose: () => void
}) {
  const long = useLongList(all, (p) => `${p.label} ${p.sub ?? ''}`, { first: STEP, from: 0 })
  return (
    <div className="flex min-w-0 flex-col gap-2">
      <ListSearch
        value={long.query}
        onChange={(q) => {
          long.setQuery(q)
          if (boxRef.current) boxRef.current.scrollTop = 0
        }}
        label={tp.searchChosen}
        className="sm:max-w-none"
      />
      <ScrollDown
        ref={boxRef}
        role="group"
        tabIndex={0}
        aria-label={tp.selected(all.length)}
        className="-mx-2 max-h-[min(14rem,32dvh)] min-w-0 overscroll-contain rounded-md px-2 outline-none focus-visible:ring-2 focus-visible:ring-ring/40 focus-visible:ring-inset"
      >
        <Rows className="grid min-w-0 grid-cols-[minmax(0,1fr)]" data-slot="picked-list">
          {long.shown.map((p, i) => (
            <li key={p.id} className="flex min-h-11 min-w-0 items-center gap-2.5">
              {isAddress(p) ? (
                <AddressMark />
              ) : p.group ? (
                <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-muted">
                  <Users aria-hidden="true" className="size-4 text-muted-foreground" />
                </span>
              ) : (
                <Avatar id={p.id} name={p.label} username={p.sub} />
              )}
              <span className="min-w-0 flex-1">
                {isAddress(p) ? (
                  <Address value={p.label} />
                ) : (
                  <>
                    <span className="block truncate" title={p.label}>
                      {p.label}
                    </span>
                    {p.sub && <span className="block truncate text-xs text-muted-foreground">{p.sub}</span>}
                  </>
                )}
              </span>
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                className="text-muted-foreground"
                data-pick=""
                aria-label={tp.unpick(p.label)}
                onClick={() => onRemove(p, i)}
              >
                <X aria-hidden="true" />
              </Button>
            </li>
          ))}
        </Rows>
        <ListEnd none={long.none} next={long.next} onMore={long.showMore} />
      </ScrollDown>
      <Button type="button" variant="outline" size="sm" className="self-start rounded-full" onClick={onClose}>
        {tp.showFewer}
      </Button>
    </div>
  )
}
