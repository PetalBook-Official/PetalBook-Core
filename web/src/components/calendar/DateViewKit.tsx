import type { ReactNode } from 'react'
import { Link } from 'react-router'
import { FileText } from 'lucide-react'
import { isNewer } from '@/api/client'
import { apiErrorText } from '@/i18n/apiErrors'
import { useUrls } from '@/api/hooks'
import type { PageSummary } from '@/api/types'
import { PageIcon } from '@/components/icons/PageIcon'
import { peekClick, useEntryPeek } from '@/components/peek/PeekProvider'
import { Button } from '@/components/ui/button'
import { usePageStyle } from '@/lib/icons/useStyles'
import { tcal } from '@/i18n/calendar'
import { Reveal } from '@/components/ui/motion'

// What the calendar and the timeline share: the link to a page (with its icon and color, as the other views show
// them, and the side peek a click opens when the person chose it), and the buttons above them.

export type StyleOf = ReturnType<typeof usePageStyle>

export function pageName(p: Pick<PageSummary, 'label' | 'title'>): string {
  return p.title || p.label || tcal.calendar.untitled
}

export function PageChip({
  page,
  style,
  className = '',
  wrapTitle = false,
  children,
}: {
  page: PageSummary
  style: StyleOf
  className?: string
  // A long title wraps instead of being cut at the end of the line.
  wrapTitle?: boolean
  // After the title: a line of small text.
  children?: ReactNode
}) {
  const urls = useUrls()
  const peek = useEntryPeek(page.id)
  const look = style(page)
  return (
    <Link
      to={urls.page(page.id)}
      data-page={page.id}
      onClick={(e) => peekClick(e, peek)}
      className={`flex min-w-0 items-center gap-1.5 rounded-md outline-none focus-visible:ring-2 focus-visible:ring-ring/50 ${className}`}
    >
      <PageIcon icon={look.icon} color={look.color} fallback={<FileText className="size-3.5" />} className="size-3.5" />
      <span className="min-w-0 flex-1">
        <span className={wrapTitle ? 'block break-words' : 'block truncate'}>{pageName(page)}</span>
        {children}
      </span>
    </Link>
  )
}

// The row of buttons above a calendar or a timeline: its title, and the ones that move it. On a phone each is 44 px.
export function Bar({ title, children, compact }: { title: ReactNode; children: ReactNode; compact: boolean }) {
  return (
    <div className={`mb-3 flex flex-wrap items-center gap-2 ${compact ? 'justify-between' : ''}`}>
      <h2 className="min-w-0 flex-1 basis-40 truncate text-base font-medium" aria-live="polite">
        {title}
      </h2>
      <div className="flex min-w-0 flex-wrap items-center gap-1.5">{children}</div>
    </div>
  )
}

export function NavButton({
  label,
  onClick,
  compact,
  children,
  pressed,
}: {
  label: string
  onClick: () => void
  compact: boolean
  children: ReactNode
  pressed?: boolean
}) {
  return (
    <Button
      variant="outline"
      size="sm"
      aria-label={label}
      title={label}
      aria-pressed={pressed}
      onClick={onClick}
      className={compact ? 'min-w-9 px-3 text-sm' : undefined}
    >
      {children}
    </Button>
  )
}

// What a window says besides its pages: that it is being read, that it could not be, that it was cut.
export function Notes({
  loading,
  error,
  capped,
  cap,
  loadingText,
  failedText,
  cappedText,
  retryText,
  onRetry,
}: {
  loading: boolean
  error: Error | null
  capped: boolean
  cap: number
  loadingText: string
  failedText: string
  cappedText: (n: number) => string
  retryText: string
  onRetry: () => void
}) {
  return (
    <>
      <Reveal open={!!error}>
        <p role="alert" className="mb-2 flex flex-wrap items-center gap-2 text-xs text-destructive">
          {isNewer(error) ? apiErrorText('newer', {}) : failedText}
          {!isNewer(error) && (
            <Button variant="outline" size="sm" onClick={onRetry}>
              {retryText}
            </Button>
          )}
        </p>
      </Reveal>
      <Reveal open={capped}>
        <p role="status" className="mb-2 text-xs text-muted-foreground">
          {cappedText(cap)}
        </p>
      </Reveal>
      {/* In the gap under the buttons, with no room of its own: coming and going, it moves nothing. A quick answer never
          shows it. */}
      {loading && !error && (
        <div className="relative h-0">
          <p
            role="status"
            aria-busy="true"
            className="absolute -top-3 left-0 text-xs leading-3 text-muted-foreground pb-late"
          >
            {loadingText}
          </p>
        </div>
      )}
    </>
  )
}
