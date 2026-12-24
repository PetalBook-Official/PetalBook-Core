import { cn } from 'cn'
import { usePlaceholder } from '@/components/ui/arrive'

// A bar where something will be. On its own it is a placeholder like any other (ui/arrive): it shows late, and what
// takes its place fades in. In a shape that is one, it is only a bar.
function Skeleton({ className, ...props }: Omit<React.ComponentProps<'div'>, 'ref'>) {
  return (
    <div
      data-slot="skeleton"
      className={cn('animate-pulse rounded-md bg-muted', className)}
      {...props}
      {...usePlaceholder()}
    />
  )
}

// The same bar in a line of text, or around something drawn unseen to give it its size (a word, a button): it has the
// size of what it stands for. A screen reader is not told what is in it.
function SkeletonInline({ className, ...props }: Omit<React.ComponentProps<'span'>, 'ref'>) {
  return (
    <span
      aria-hidden="true"
      data-slot="skeleton"
      className={cn('animate-pulse rounded-md bg-muted text-transparent select-none', className)}
      {...props}
      {...usePlaceholder()}
    />
  )
}

export { Skeleton, SkeletonInline }
