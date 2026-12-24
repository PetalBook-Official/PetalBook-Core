// The one table of how an announcement looks (docs/api.md, "Announcements", "Levels"): its icon goes by the level, its
// colors by `color`. The bar, the editor's preview and choices, the level badge, the notification row and the dialog
// with the full text all read it.
import { Info, OctagonAlert, TriangleAlert, type LucideIcon } from 'lucide-react'
import { cn } from 'cn'
import type { AnnouncementColor, AnnouncementKind } from '@/api/announcements'
import { Badge } from '@/components/ui/badge'
import { tan } from '@/i18n/announcements'

export const KINDS: AnnouncementKind[] = ['general', 'warning', 'urgent']
export const ICON: Record<AnnouncementKind, LucideIcon> = {
  general: Info,
  warning: TriangleAlert,
  urgent: OctagonAlert,
}
export const GENERAL_COLORS: AnnouncementColor[] = ['blue', 'white']
export const colorOf = (kind: AnnouncementKind): AnnouncementColor =>
  kind === 'warning' ? 'amber' : kind === 'urgent' ? 'red' : 'blue'
export const barOf = (kind: AnnouncementKind) => kind !== 'general'
export const daysOfKind = (kind: AnnouncementKind) => (kind === 'urgent' ? 30 : 7)

// What is pressed on the strong ground of the urgent one.
const ON_COLOR = {
  button:
    'border-white/50 bg-transparent text-white hover:bg-white/15 hover:text-white dark:border-white/40 dark:bg-transparent dark:hover:bg-white/15',
  close: 'text-white hover:bg-white/15 hover:text-white dark:hover:bg-white/15',
  menu: 'text-current hover:bg-white/15 hover:text-current aria-expanded:bg-white/15 aria-expanded:text-current dark:hover:bg-white/15',
  icon: '',
}
// What sets a pale bar apart from the page: a shadow too for the line, as a border would take a pixel from the row.
export const HAIR_LINE = 'shadow-[0_1px_0_var(--border),0_2px_8px_rgb(0_0_0/0.08)]'
const BLUE_TINT = 'text-blue-700 dark:text-blue-400'
// (Also for the bar that says there is no connection, components/OfflineBar.) A pale ground has dark words (light words on a deep ground in a dark theme). Its buttons take the words' color, their
// focus ring too.
export const ON_PALE = {
  button:
    'border-current/40 bg-transparent text-current hover:bg-black/10 hover:text-current focus-visible:border-current focus-visible:ring-current/70 dark:border-current/40 dark:bg-transparent dark:hover:bg-black/20',
  close: 'text-current hover:bg-black/10 hover:text-current focus-visible:ring-current/70 dark:hover:bg-black/20',
  menu: 'text-current hover:bg-black/10 hover:text-current focus-visible:ring-current/70 aria-expanded:bg-black/10 aria-expanded:text-current dark:hover:bg-black/20',
  icon: '',
}

export const LOOK: Record<
  AnnouncementColor,
  {
    // The bar's ground and words.
    bar: string
    button: string
    close: string
    menu: string
    // The icon on the bar, and on the page's own surfaces.
    icon: string
    tint: string
    badge: 'info' | 'outline' | 'warning' | 'danger'
    swatch: string
  }
> = {
  blue: {
    ...ON_PALE,
    bar: `bg-[#dce9fd] text-[#1e3f7a] dark:bg-[#16294a] dark:text-[#a9c8f8] ${HAIR_LINE}`,
    tint: BLUE_TINT,
    badge: 'info',
    swatch: 'border border-muted-foreground bg-[#dce9fd]',
  },
  white: {
    bar: `bg-background text-foreground dark:bg-card ${HAIR_LINE}`,
    button:
      'border-input bg-transparent text-foreground hover:bg-muted hover:text-foreground dark:bg-transparent dark:hover:bg-muted',
    close: 'text-foreground hover:bg-muted hover:text-foreground dark:hover:bg-muted',
    menu: 'text-current hover:bg-muted hover:text-current aria-expanded:bg-muted aria-expanded:text-current dark:hover:bg-muted',
    icon: BLUE_TINT,
    tint: BLUE_TINT,
    badge: 'outline',
    swatch: 'border border-muted-foreground bg-white',
  },
  amber: {
    ...ON_PALE,
    bar: `bg-[#fdeec8] text-[#6b4000] dark:bg-[#3d2e10] dark:text-[#f7d488] ${HAIR_LINE}`,
    // On the page's own grounds the pale bar would not be seen: an amber with 3:1 there.
    tint: 'text-[#b86e00] dark:text-amber-400',
    badge: 'warning',
    swatch: 'border border-muted-foreground bg-[#fdeec8]',
  },
  red: {
    ...ON_COLOR,
    bar: 'bg-red-700 text-white shadow-sm dark:bg-red-900',
    tint: 'text-red-700 dark:text-red-400',
    badge: 'danger',
    swatch: 'bg-red-700',
  },
}

// The level's icon where the level is named beside it or for screen readers: the picture itself says nothing to them.
export function LevelIcon({
  kind,
  color,
  className,
}: {
  kind: AnnouncementKind
  color?: AnnouncementColor
  className?: string
}) {
  const Icon = ICON[kind]
  return <Icon className={cn('size-4 shrink-0', color && LOOK[color].tint, className)} aria-hidden="true" />
}

export function LevelBadge({ kind, color = colorOf(kind) }: { kind: AnnouncementKind; color?: AnnouncementColor }) {
  const Icon = ICON[kind]
  return (
    <Badge variant={LOOK[color].badge} data-kind={kind} data-color={color} className="shrink-0">
      <Icon className={color === 'white' ? LOOK.white.tint : undefined} aria-hidden="true" />
      {tan.kinds[kind]}
    </Badge>
  )
}
