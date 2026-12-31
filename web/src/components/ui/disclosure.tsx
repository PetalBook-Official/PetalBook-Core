import { useState, type ComponentProps, type ReactNode } from 'react'
import { ChevronRight } from 'lucide-react'
import { cn } from 'cn'
import { Reveal } from '@/components/ui/motion'

// A line that opens what is folded away under it, and closes it again. In place of the browser's own element, which does both in one
// frame. What is folded away is not in the page.
export function Disclosure({
  label,
  buttonClassName,
  mark = true,
  children,
  ...rest
}: {
  label: ReactNode
  buttonClassName?: string
  // The arrow before the line, which turns.
  mark?: boolean
  children: ReactNode
} & Omit<ComponentProps<'div'>, 'children'>) {
  const [open, setOpen] = useState(false)
  return (
    <div {...rest}>
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        className={cn(
          'flex cursor-pointer touch-hit-y items-center gap-1 rounded-lg text-left outline-none focus-visible:ring-2 focus-visible:ring-ring/50',
          buttonClassName,
        )}
      >
        {mark && (
          <ChevronRight
            className={cn('size-3.5 shrink-0 transition-transform duration-base ease-move', open && 'rotate-90')}
            aria-hidden
          />
        )}
        {label}
      </button>
      <Reveal open={open}>{children}</Reveal>
    </div>
  )
}
