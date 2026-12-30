import { BookOpen, Icon, LifeBuoy, Link2, MonitorSmartphone } from 'lucide-react'
import type { SiteLink } from '@/api/types'
import { PageIcon } from '@/components/icons/PageIcon'
import { keptIcon } from '@/lib/linkIcons'

const OF_KIND = { help: LifeBuoy, rules: BookOpen, apps: MonitorSmartphone, own: Link2 }

// The icon of a link of the site: the one it was given, else that of its kind. In the color of the words beside it.
export function LinkIcon({
  link,
  className = 'size-4',
}: {
  link: Pick<SiteLink, 'kind' | 'icon'>
  className?: string
}) {
  // (A kind of a newer server has the icon of a link.)
  const Usual = OF_KIND[link.kind] ?? Link2
  const kept = keptIcon(link.icon)
  if (kept) return <Icon iconNode={kept} data-icon={link.icon} aria-hidden="true" className={`shrink-0 ${className}`} />
  return (
    <PageIcon icon={link.icon} className={className} fallback={<Usual aria-hidden="true" className={className} />} />
  )
}
