import { cn } from 'cn'
import { usePlaceholder } from '@/components/ui/arrive'

// The bar of ui/skeleton in a line of text, or around something drawn unseen to give it its size (a word, a button): it
// has the size of what it stands for. A screen reader is not told what is in it. A file of its own: only pages that are
// read when they are opened use it.
export function SkeletonInline({ className, ...props }: Omit<React.ComponentProps<'span'>, 'ref'>) {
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
