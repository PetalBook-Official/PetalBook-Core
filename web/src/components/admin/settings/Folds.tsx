import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { ChevronDown } from 'lucide-react'
import { tt } from '@/i18n/tenants'
import { useSettingsDraft } from './draft'

const ts = tt.settings

// A block of lines on a quiet ground.
export const BLOCK = 'rounded-2xl bg-muted/60 p-1.5 dark:bg-muted/40'

// A group of lines behind one line. Once opened it stays drawn (nothing high and out of reach when shut), so that what
// was typed in it is still part of the page: counted, saved and found. It says how much in it is changed, and opens by
// itself for a line that was refused or is asked for.
export function Fold({
  id,
  name,
  keys,
  ids,
  asked,
  children,
}: {
  id: string
  name: string
  // The settings in the group, for the search and for links to one of them.
  keys: readonly string[]
  // The ids the group's lines have in the page's draft.
  ids: readonly string[]
  // The key the address asks for, if any.
  asked?: string | null
  children: ReactNode
}) {
  const draft = useSettingsDraft()
  const wanted = !!asked && keys.includes(asked)
  const [open, setOpen] = useState(wanted)
  const [drawn, setDrawn] = useState(wanted)
  const show = (on: boolean) => {
    setOpen(on)
    if (on) setDrawn(true)
  }
  const [seen, setSeen] = useState(wanted)
  if (seen !== wanted) {
    setSeen(wanted)
    if (wanted) show(true)
  }
  const mine = useRef(ids)
  useEffect(() => {
    mine.current = ids
  })
  const store = draft?.store
  useEffect(
    () =>
      store?.subscribe(() => {
        if (mine.current.some((i) => store.message(i)?.tone === 'error')) {
          setOpen(true)
          setDrawn(true)
        }
      }),
    [store],
  )
  const changed = ids.filter((i) => draft?.changed.has(i)).length
  const panel = useId()
  return (
    <li
      data-slot="fold"
      data-fold={id}
      data-keys={keys.join(' ')}
      data-changed={changed > 0 ? '' : undefined}
      data-open={open ? '' : undefined}
      className="relative before:absolute before:inset-y-3 before:left-0 before:w-1 before:rounded-full before:bg-transparent data-[changed]:before:bg-primary data-[open]:before:hidden"
    >
      <button
        type="button"
        aria-expanded={open}
        aria-controls={drawn ? panel : undefined}
        onClick={() => show(!open)}
        className="flex min-h-12 w-full cursor-pointer items-center gap-3 rounded-xl px-3 py-1.5 text-left text-[0.9375rem]/5 outline-none hover:bg-background/80 focus-visible:ring-2 focus-visible:ring-ring/50"
      >
        <span className="flex min-w-0 flex-1 flex-wrap items-baseline gap-x-2">
          <span className="min-w-0 [overflow-wrap:anywhere]">{name}</span>
          {changed > 0 && (
            <span className="pb-fade text-xs font-medium" data-slot="group-changed-note">
              {ts.groupChanged(changed)}
            </span>
          )}
        </span>
        <ChevronDown
          aria-hidden="true"
          className={`size-4 shrink-0 text-muted-foreground/50 transition-transform duration-base ease-move ${open ? 'rotate-180' : ''}`}
        />
      </button>
      {/* Not a Reveal: that takes its content off the page, and what was typed with it. */}
      <div
        id={panel}
        inert={!open}
        data-slot="fold-panel"
        onTransitionEnd={(e) => {
          // A line brought into view while the group was still opening is brought into view again.
          const focused = document.activeElement
          if (open && e.target === e.currentTarget && focused && e.currentTarget.contains(focused))
            focused.scrollIntoView?.({ block: 'center' })
        }}
        className={`grid grid-cols-[minmax(0,1fr)] transition-[grid-template-rows,opacity] duration-base ease-move motion-reduce:transition-none ${open ? 'grid-rows-[1fr]' : 'grid-rows-[0fr] opacity-0'}`}
      >
        <div className="min-h-0 overflow-clip">
          {drawn && <div className="mx-1 mb-1.5 rounded-xl bg-background py-1">{children}</div>}
        </div>
      </div>
    </li>
  )
}
