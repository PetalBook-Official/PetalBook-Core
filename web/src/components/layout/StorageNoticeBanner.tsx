import { useState } from 'react'
import { Cloud } from 'lucide-react'
import { useSpaceId, useSpacePermissions, useSpaces } from '@/api/hooks'
import { Notice } from '@/components/layout/Notice'
import { dayToCome } from '@/lib/time'
import { ts } from '@/i18n/storage'
import { requestOnboarding } from '@/lib/onboarding'

// The notice of a space that the storage policy asks to have a repository of its own and that has none yet (docs/api.md,
// "Server storage"): by when, or that the space is read-only now. Everyone in the space sees it. Who manages it has the
// button, which opens the guide (what is left to do is told there); the others are sent to the owner. Before the day it
// can be put away until tomorrow; after it, it stays, because it says why saving fails.
const dayKey = (space: string) => `pb.storageNotice.${space}`
const today = () => new Date().toISOString().slice(0, 10)

function readDismissed(key: string): string | null {
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}

export function StorageNoticeBanner() {
  const space = useSpaceId()
  const { manage } = useSpacePermissions()
  const spaces = useSpaces()
  const key = dayKey(space)
  const [dismissed, setDismissed] = useState(() => ({ key, day: readDismissed(key) }))
  const gone = (dismissed.key === key ? dismissed.day : readDismissed(key)) === today()
  const note = spaces.data?.spaces.find((s) => s.id === space)?.storage?.remote
  const overdue = !!note?.overdue
  const shown = !!note && (overdue || !gone)
  const dismiss = () => {
    try {
      localStorage.setItem(key, today())
    } catch {
      // Storage blocked: put away until the page is left.
    }
    setDismissed({ key, day: today() })
  }
  const n = ts.notice
  const [last, setLast] = useState(note)
  if (shown && note !== last) setLast(note)
  if (!last) return null
  const late = !!last.overdue
  const day = dayToCome(last.deadline)
  return (
    <Notice
      open={shown}
      kind="storage"
      tone={late ? 'readonly' : 'warning'}
      slot="storage-notice"
      data={{ 'data-overdue': late }}
      icon={<Cloud />}
      text={late ? (manage ? n.overdue : n.overdueAsk) : (manage ? n.grace : n.graceAsk)(day)}
      actions={manage ? [{ label: n.connect, dialog: true, onClick: () => requestOnboarding({ kind: 'repo' }) }] : []}
      close={late ? undefined : { label: n.dismiss, onClose: dismiss }}
    />
  )
}
