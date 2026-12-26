import type { ComponentProps, ReactNode, Ref } from 'react'
import { ChevronRight } from 'lucide-react'
import { Spinner } from '@/components/common'
import { cn } from '@/lib/utils'
import { ROW_FACE, ROW_ICON, ROW_LIST, ROW_LIST_OUT, ROW_ONE } from '@/lib/listRow'

export function ChoiceRows({ className, ...props }: ComponentProps<'ul'>) {
  return <ul className={cn(ROW_LIST, ROW_LIST_OUT, className)} {...props} />
}

// One of several things to choose from, such as the ways to sign in: the whole row is the button. The note says more of
// it, or why it cannot be chosen. `label` is said to screen readers where the name alone does not tell what happens.
export function ChoiceRow({
  ref,
  icon,
  name,
  label,
  note,
  busy,
  disabled,
  onClick,
}: {
  ref?: Ref<HTMLButtonElement>
  icon: ReactNode
  name: string
  label?: string
  note?: string
  busy?: boolean
  disabled: boolean
  onClick: () => void
}) {
  return (
    <li>
      <button
        ref={ref}
        type="button"
        // (The one that is busy keeps the focus, for what it opens to give it back to.)
        disabled={disabled && !busy}
        aria-disabled={busy || undefined}
        aria-label={label}
        aria-busy={busy || undefined}
        className={`flex w-full items-center gap-2.5 px-2 py-1.5 text-left outline-none focus-visible:ring-3 focus-visible:ring-ring/50 disabled:pointer-events-none ${busy ? 'pointer-events-none' : 'disabled:opacity-50'} ${ROW_ONE} ${ROW_FACE}`}
        onClick={busy ? undefined : onClick}
      >
        <span className={ROW_ICON}>{icon}</span>
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-medium [overflow-wrap:anywhere]">{name}</span>
          {note && <span className="block text-xs text-muted-foreground">{note}</span>}
        </span>
        {busy ? (
          <Spinner className="size-4 shrink-0" />
        ) : (
          <ChevronRight aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
        )}
      </button>
    </li>
  )
}
