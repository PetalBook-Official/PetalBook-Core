import { Globe } from 'lucide-react'
import { tp } from '@/i18n/publish'

// The mark of a page that is public (docs/api.md, "Public pages"): the state, not a button (the page's menu changes it).
export function PublicMark({ className = '' }: { className?: string }) {
  return (
    <span
      data-slot="public-mark"
      role="img"
      aria-label={tp.mark}
      title={tp.mark}
      className={`inline-flex shrink-0 ${className}`}
    >
      <Globe aria-hidden="true" className="size-3.5 text-muted-foreground" />
    </span>
  )
}
