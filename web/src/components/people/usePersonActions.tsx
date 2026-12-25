// "Block…" and "Report…" about one person, for the menu of whatever reached the person from them: an invitation, a
// notice. The dialogs they open are drawn where `dialogs` stands.

import { useState } from 'react'
import { Ban, Flag } from 'lucide-react'
import { useSession } from '@/api/hooks'
import { ReportDialog } from '@/components/moderation/ReportDialog'
import { useReportAvailable } from '@/components/moderation/useReportAvailable'
import { tbl } from '@/i18n/blocking'
import { tmo } from '@/i18n/moderation'
import { BlockDialog, type Blockee } from './BlockDialog'
import type { RowAction } from './RowMenu'

export function usePersonActions() {
  // A person with an account, in their own name.
  const acting = useReportAvailable()
  const me = useSession().data?.user?.id
  const [open, setOpen] = useState<{ what: 'block' | 'report'; who: Blockee } | null>(null)
  // Nothing about oneself, or about an account that is gone ('').
  const actions = (who: Partial<Blockee> | undefined): RowAction[] => {
    if (!acting || !who?.id || who.id === me) return []
    const person = { id: who.id, name: who.name ?? '' }
    return [
      { label: tbl.menu.block, icon: <Ban />, onSelect: () => setOpen({ what: 'block', who: person }) },
      { label: tmo.report.person, icon: <Flag />, onSelect: () => setOpen({ what: 'report', who: person }) },
    ]
  }
  const close = () => setOpen(null)
  const dialogs =
    open === null ? null : open.what === 'block' ? (
      <BlockDialog person={open.who} onClose={close} />
    ) : (
      <ReportDialog target={{ kind: 'person', user: open.who.id }} subject={open.who.name} onClose={close} />
    )
  return { actions, dialogs }
}
