import { X } from 'lucide-react'
import type { AnnouncementColor, AnnouncementKind } from '@/api/announcements'
import { LevelIcon, LOOK } from '@/components/announcements/levels'
import { tan } from '@/i18n/announcements'

// The bar as people see it, not to be pressed. Its title is the one being written.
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
  const look = LOOK[color]
  const button = `flex h-8 shrink-0 items-center rounded-lg border px-3.5 text-[0.8rem] ${look.button}`
  return (
    <div
      inert
      data-slot="announcement-look"
      data-color={color}
      className={`flex min-h-13 min-w-0 items-center gap-3 px-4 text-sm transition-colors duration-base motion-reduce:transition-none md:min-h-12 ${look.bar} ${className}`}
    >
      <span key={kind} className="pb-fade -mr-1 flex shrink-0">
        <LevelIcon kind={kind} className={look.icon} />
      </span>
      <span lang={lang} className="my-2.5 line-clamp-2 min-w-0 flex-1 font-medium wrap-anywhere">
        {title || <span className="opacity-60">{tan.editor.title}</span>}
      </span>
      <span className={button}>{tan.bar.view}</span>
      {kind === 'urgent' ? (
        <span className={button}>{tan.bar.gotIt}</span>
      ) : (
        <X className="size-4 shrink-0" aria-hidden="true" />
      )}
    </div>
  )
}
