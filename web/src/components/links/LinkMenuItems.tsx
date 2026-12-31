import { DropdownMenuItem } from '@/components/ui/dropdown-menu'
import { LinkIcon } from './LinkIcon'
import type { LinkEntry } from './useSiteLinks'

// Links of the site as entries of a menu, each with its icon and name.
export function LinkMenuItems({ links }: { links: readonly LinkEntry[] }) {
  return links.map(({ key, link, label, href }) => (
    <DropdownMenuItem key={key} render={<a href={href} target="_blank" rel="noreferrer" />}>
      <LinkIcon link={link} />
      <span className="truncate">{label}</span>
    </DropdownMenuItem>
  ))
}
