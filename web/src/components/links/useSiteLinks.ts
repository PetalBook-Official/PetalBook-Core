import { useTenant } from '@/components/layout/TenantProvider'
import { useMenuLinks } from '@/lib/features'
import type { SiteLink, SiteLinkPlace } from '@/api/types'
import { linkHref, linkName } from '@/lib/siteLinks'

export interface LinkEntry {
  key: string
  link: SiteLink
  label: string
  href: string
}

// The links of the signed-in app that are in one of `shown`, each once, in the order the administrators gave them, with
// their words and where they lead.
export function useSiteLinks(...shown: SiteLinkPlace[]): LinkEntry[] {
  const links = useMenuLinks().filter((l) => shown.some((p) => l.places[p]))
  const { places, current } = useTenant()
  const slug = places.find((p) => p.id === current)?.slug
  return links.map((link) => ({ key: link.id, link, label: linkName(link), href: linkHref(link, slug) }))
}
