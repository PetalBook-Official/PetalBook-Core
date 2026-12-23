import type { AnnouncementKind } from '@/api/announcements'
import { Badge } from '@/components/ui/badge'
import { tan } from '@/i18n/announcements'

const VARIANT = { general: 'secondary', important: 'outline', critical: 'destructive' } as const

export function KindBadge({ kind }: { kind: AnnouncementKind }) {
  return (
    <Badge variant={VARIANT[kind]} data-kind={kind} className="shrink-0">
      {tan.kinds[kind]}
    </Badge>
  )
}
