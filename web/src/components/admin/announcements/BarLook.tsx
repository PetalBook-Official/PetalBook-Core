import type { AnnouncementColor, AnnouncementKind } from '@/api/announcements'
import { LevelIcon } from '@/components/announcements/levels'
import { NoticeCard } from '@/components/layout/Notice'
import { tan } from '@/i18n/announcements'
import type { NoticeTone } from '@/lib/notices'

const TONE: Record<AnnouncementColor, NoticeTone> = { blue: 'general', white: 'white', amber: 'warning', red: 'urgent' }

// The notice as people see it, not to be pressed. Its title is the one being written.
export function BarLook({
  kind,
  color,
  title,
  lang,
  className = '',
}: {
  kind: AnnouncementKind
  color: AnnouncementColor
  title: string
  lang: string
  className?: string
}) {
  return (
    <div inert data-slot="announcement-look" data-color={color} className={`p-2 ${className}`}>
      <NoticeCard
        notice={{
          id: 'look',
          kind: 'announcement',
          tone: TONE[color],
          role: 'region',
          slot: 'announcement-bar-look',
          lang,
          on: kind,
          icon: <LevelIcon kind={kind} />,
          text: title || <span className="opacity-60">{tan.editor.title}</span>,
          actions: [{ label: tan.bar.view }],
          close: { label: tan.bar.close, onClose: () => undefined },
        }}
      />
    </div>
  )
}
