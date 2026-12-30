import { BookOpen, LifeBuoy, Link2 } from 'lucide-react'
import type { SiteLink } from '@/api/types'
import { PageIcon } from '@/components/icons/PageIcon'

const OF_KIND = { help: LifeBuoy, rules: BookOpen, own: Link2 }

// The icon of a link of the site: the one it was given, else that of its kind. In the color of the words beside it.
export function LinkIcon({
  link,
  className = 'size-4',
}: {
  link: Pick<SiteLink, 'kind' | 'icon'>
  className?: string
}) {
  const Usual = OF_KIND[link.kind]
  return (
    <PageIcon icon={link.icon} className={className} fallback={<Usual aria-hidden="true" className={className} />} />
  )
}
