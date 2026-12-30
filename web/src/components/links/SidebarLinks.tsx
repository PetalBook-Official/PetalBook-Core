import { iconLinks } from './iconLinks'
import { useSiteLinks } from './useSiteLinks'

// The links of the site at the foot of the sidebar, beside the appearance button: two as icons, and of more only one, so
// that the name of the account keeps its room.
export function SidebarLinks() {
  return iconLinks(useSiteLinks('sidebar'), 1)
}
