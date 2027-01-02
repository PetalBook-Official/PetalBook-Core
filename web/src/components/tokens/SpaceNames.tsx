import { useState } from 'react'
import { Rows } from '@/components/ui/motion'
import { t } from '@/i18n'
import { tk } from '@/i18n/tokens'
import { ScrollDown } from '@/components/ui/scroll-down'

// How many names a row shows before "+N"; one more than this is shown as it is, not as "+1".
const FIRST = 3

// The spaces a token or a connected app reaches: the first few, and "+N" that opens the rest in a box that scrolls.
export function SpaceNames({ spaces, gone }: { spaces: { id: string; name: string }[]; gone: string }) {
  const [open, setOpen] = useState(false)
  const folds = spaces.length > FIRST + 1
  const shown = folds && !open ? spaces.slice(0, FIRST) : spaces
  // A name is not broken: one too long for a line is cut, the whole of it in its title.
  const chip = 'max-w-full min-w-0 truncate rounded-md bg-muted px-1.5 py-0.5 text-xs'
  return (
    <ScrollDown both className="max-h-40 min-w-0">
      <Rows className="flex min-w-0 flex-wrap gap-1" aria-label={tk.spaces}>
        {shown.map((s) => (
          <li key={s.id} className={chip} title={s.name === '' ? gone : s.name}>
            {s.name === '' ? `${s.id} ${gone}` : s.name}
          </li>
        ))}
        {folds && (
          <li key="more" className="flex">
            <button
              type="button"
              aria-expanded={open}
              aria-label={open ? undefined : t.longList.showMore(spaces.length - FIRST)}
              onClick={() => setOpen(!open)}
              className="touch-hit rounded-md border px-2 py-0.5 text-xs outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring/50"
            >
              {open ? t.longList.showLess : `+${spaces.length - FIRST}`}
            </button>
          </li>
        )}
      </Rows>
    </ScrollDown>
  )
}
