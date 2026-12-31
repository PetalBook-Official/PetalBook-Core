import { useUpdateWaits } from '@/lib/appUpdate'

// The mark on a button that leads to the card while the card is out of sight. The button's own name says it too
// (tup.dot).
export function UpdateDot({ className = 'top-1 right-1' }: { className?: string }) {
  if (!useUpdateWaits()) return null
  return (
    <span
      aria-hidden="true"
      data-slot="update-dot"
      className={`pb-fade absolute size-2 rounded-full bg-brand ring-2 ring-background ${className}`}
    />
  )
}
