import type { ReactNode } from 'react'
import { Rows } from '@/components/ui/motion'
import { iconLinks } from './iconLinks'
import { useSiteLinks } from './useSiteLinks'

// The links of the site at the foot of the sidebar, beside the appearance button: two as icons, and of more only one, so
// that the name of the account keeps its room. They stand in one row with what is already there (`lead`, `end`), which
// moves over for one that comes.
type Around = { lead?: ReactNode; end?: ReactNode; className?: string }

export function SidebarLinks({ lead, end, className }: Around = {}) {
  return (
    <Rows as="div" className={className}>
      {lead}
      {iconLinks(useSiteLinks('sidebar'), 1)}
      {end}
    </Rows>
  )
}
