// What can be done with an announcement from its row and from its page: copy it, end its bar, withdraw it, and delete a
// draft. The questions are drawn by `asked`.
import { useState, type ReactNode } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { Ban, Copy, EyeOff, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { announcementKeys, announcementsApi, type AdminAnnouncement, type AnnouncementItem } from '@/api/announcements'
import { tan } from '@/i18n/announcements'
import type { MenuAction } from '../RowActionsMenu'
import { ConfirmAction } from './ConfirmAction'
import { useCreateAnnouncement } from './create'
import { dropDraft } from './draftSaver'
import { rfc3339Now } from './time'

type Any = AnnouncementItem | AdminAnnouncement
type Question = 'bar' | 'withdraw' | 'remove'

export function useAnnouncementActions(onRemoved?: (id: string) => void): {
  of: (a: Any) => MenuAction[]
  asked: ReactNode
} {
  const [asking, setAsking] = useState<{ what: Question; id: string } | null>(null)
  // When the menu was drawn: whether a bar still runs then.
  const [now] = useState(() => Date.now())
  const { copy } = useCreateAnnouncement()
  const qc = useQueryClient()
  const took = (next: AdminAnnouncement, said: string) => {
    qc.setQueryData(announcementKeys.one(next.id), next)
    void qc.invalidateQueries({ queryKey: announcementKeys.lists })
    void qc.invalidateQueries({ queryKey: ['notifications'] })
    toast.success(said)
  }
  const of = (a: Any): MenuAction[] => {
    const ask = (what: Question) => () => setAsking({ what, id: a.id })
    const live = a.state === 'live'
    return [
      { label: tan.sent.duplicate, icon: <Copy aria-hidden="true" />, onSelect: () => void copy(a.id) },
      {
        label: tan.sent.endBar,
        icon: <EyeOff aria-hidden="true" />,
        hidden: !live || a.barUntil === null || Date.parse(a.barUntil) <= now,
        onSelect: ask('bar'),
      },
      {
        label: tan.sent.withdraw,
        icon: <Ban aria-hidden="true" />,
        hidden: !live,
        danger: true,
        separated: true,
        onSelect: ask('withdraw'),
      },
      {
        label: tan.editor.remove,
        icon: <Trash2 aria-hidden="true" />,
        hidden: a.state !== 'draft',
        danger: true,
        separated: true,
        onSelect: ask('remove'),
      },
    ]
  }
  const close = () => setAsking(null)
  const asked = !asking ? null : asking.what === 'bar' ? (
    <ConfirmAction
      title={tan.sent.endBarTitle}
      text={tan.sent.endBarText}
      confirm={tan.sent.endBarConfirm}
      onClose={close}
      run={async () => took(await announcementsApi.setBar(asking.id, rfc3339Now()), tan.sent.barEndedDone)}
    />
  ) : asking.what === 'withdraw' ? (
    <ConfirmAction
      title={tan.sent.withdrawTitle}
      text={tan.sent.withdrawText}
      confirm={tan.sent.withdrawConfirm}
      onClose={close}
      run={async () => took(await announcementsApi.withdraw(asking.id), tan.sent.withdrawn_done)}
    />
  ) : (
    <ConfirmAction
      title={tan.editor.removeTitle}
      text={tan.editor.removeText}
      confirm={tan.editor.removeConfirm}
      onClose={close}
      run={async () => {
        await announcementsApi.remove(asking.id)
        dropDraft(asking.id)
        // The deleted draft itself is not asked for again.
        void qc.invalidateQueries({ queryKey: announcementKeys.lists })
        // One that was shown to its writer is gone with it.
        void qc.invalidateQueries({ queryKey: ['notifications'] })
        toast.success(tan.editor.removed)
        onRemoved?.(asking.id)
      }}
    />
  )
  return { of, asked }
}
