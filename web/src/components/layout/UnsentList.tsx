import { useEffect, useId, useRef, useState, type ComponentProps } from 'react'
import { Button } from '@/components/ui/button'
import { ListEnd, useLongList } from '@/components/ui/long-list'
import { Reveal } from '@/components/ui/motion'
import { scrollFadeUpDownClass, useScrollFadeDown } from '@/components/ui/scroll-fade'
import { changeOf } from '@/components/device/changeVersions'
import { useLook } from '@/components/device/WithChange'
import type { UnsentText } from '@/editor/unsentOf'
import { t } from '@/i18n'
import { tsi } from '@/i18n/sharedIn'
import { ttd } from '@/i18n/todos'
import { touchHit } from '@/lib/touch'
import { cn } from '@/lib/utils'
import { NAMED, WHOLE, type Asks } from './signOutAsk'

// The list of what is on this device and not on the server, in the questions before it is deleted: at the sign-out
// (SignOutQuestion), and when a space is no longer kept on the device (useKeepHere).

function nameOf(x: UnsentText): string {
  const words = t.unsent.signOut
  const name = x.name || t.editor.untitled
  if (x.kind === 'todo') return ttd.unsent(name)
  if (x.kind === 'share') return tsi.inQuestion(x.name || tsi.unnamed)
  return x.kind === 'note' ? words.note(name) : x.kind === 'template' ? words.template(name) : name
}

// A box that scrolls by itself, so that the title and the answers stay on the screen. `stop`: the keyboard stops at it, as
// there is more in it than fits. `two`: it is one of two.
export function Scrolling({ stop, two, ...props }: { stop: boolean; two: boolean } & ComponentProps<'div'>) {
  const own = useRef<HTMLDivElement>(null)
  useScrollFadeDown(own)
  // (The ring is outside of the box, whose edges fade.)
  return (
    <div className="w-full rounded-sm keys:has-[>:focus-visible]:ring-2 keys:has-[>:focus-visible]:ring-ring/50">
      <div
        ref={own}
        role="group"
        tabIndex={stop ? 0 : undefined}
        className={cn(
          'overscroll-contain text-sm outline-none',
          two ? 'max-h-[min(14rem,25dvh)]' : 'max-h-[min(14rem,35dvh)]',
          scrollFadeUpDownClass,
        )}
        {...props}
      />
    </div>
  )
}

// So many rows are drawn at a time.
const STEP = 500

// The texts, those of `first` before the others. `folded`: the others only when they are asked for.
export function UnsentList({
  first,
  others,
  label,
  folded,
  two = false,
  left,
  onAll,
}: {
  first: UnsentText[]
  others: UnsentText[]
  label: string
  folded: boolean
  // Another list may be open under it.
  two?: boolean
  left?: Asks['left']
  onAll?: () => void
}) {
  const words = t.unsent.signOut
  const [asked, setAsked] = useState(false)
  const open = asked || !folded
  const more = useLongList(others, nameOf, { first: STEP, from: Infinity })
  const id = useId()
  useEffect(() => {
    if (open) onAll?.()
  }, [open, onAll])
  const look = useLook()
  const gap = left ? 'gap-2' : 'gap-1'
  const row = (x: UnsentText) => {
    const name = nameOf(x)
    // (Of all of a space the end says why it goes.)
    const face = cn(
      '[overflow-wrap:anywhere]',
      !x.id.startsWith(WHOLE) && 'line-clamp-2',
      !left && 'text-muted-foreground',
    )
    const change = look && changeOf(x)
    return (
      <li key={x.id} className="min-w-0">
        {change ? (
          <button
            type="button"
            title={name}
            onClick={(e) => look(change, e.currentTarget)}
            className={cn(
              face,
              'touch-hit-y rounded-sm text-left underline decoration-muted-foreground/40 underline-offset-3 outline-none hover:text-foreground hover:decoration-current focus-visible:ring-2 focus-visible:ring-ring/50',
            )}
          >
            {name}
          </button>
        ) : (
          <p className={face} title={name}>
            {name}
          </p>
        )}
        {left && (
          <p className="text-xs text-muted-foreground">
            {words.why[x.goes === 'stays' ? 'stays' : (left.get(x.id) ?? 'now')]}
          </p>
        )}
      </li>
    )
  }
  return (
    <div className="grid w-full min-w-0 justify-items-start gap-1">
      <Scrolling
        id={id}
        two={two}
        aria-label={label}
        stop={first.length > NAMED || (open && others.length > 0)}
        data-slot="unsent-texts"
      >
        <ul className={cn('grid', gap)}>{first.map(row)}</ul>
        <Reveal open={open && others.length > 0} edge>
          <ul className={cn('grid', gap, left ? 'pt-2' : 'pt-1')}>{more.shown.map(row)}</ul>
          <ListEnd
            none={false}
            next={more.next}
            onMore={() => {
              // The button goes with the last step.
              if (others.length - more.shown.length <= STEP) document.getElementById(id)?.focus()
              more.showMore()
            }}
          />
        </Reveal>
      </Scrolling>
      {folded && others.length > 0 && (
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className={cn('-ml-2.5', touchHit)}
          aria-expanded={open}
          aria-controls={id}
          onClick={() => setAsked(!asked)}
        >
          {open ? words.fewer : words.all(first.length + others.length)}
        </Button>
      )}
    </div>
  )
}
