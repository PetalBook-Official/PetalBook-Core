import { useState } from 'react'
import { CopyCheck, TriangleAlert } from 'lucide-react'
import { toast } from 'sonner'
import { useOpenSettings } from '@/components/settings/useSettings'
import type { SpaceInfo } from '@/api/types'
import { Notice } from '@/components/layout/Notice'
import type { NoticeAction } from '@/lib/notices'
import { useCopies } from '@/hooks/use-copies'
import { t } from '@/i18n'
import { tk } from '@/i18n/kept'
import { currentPersonId } from '@/lib/currentPerson'
import { ASIDE_DAYS, toldOfAside } from '@/lib/deviceCopies'
import { exportCopy, exportsCopies } from '@/lib/shell'
import { DeviceChanges } from './DeviceChanges'
import { copyTrouble, keptTwice, reasonOf } from './reasons'

// The notice of a space an app keeps on this device: something in it was not sent and will not go by itself,
// and why; the copy itself could not be made or is not up to date; texts are kept beside it, for a time once the person
// knows; or both versions of a page were kept. The last two can be put away, until there is another.
const seenKey = (space: string) => `pb.device-conflicts.${currentPersonId() ?? ''}/${space}`
function readSeen(space: string): string {
  try {
    return localStorage.getItem(seenKey(space)) ?? ''
  } catch {
    return ''
  }
}

type Kind = 'held' | 'copy' | 'aside' | 'conflicts'

export function DeviceNotice({ space }: { space: SpaceInfo }) {
  const { copies, changes, stays } = useCopies()
  const [seen, setSeen] = useState(() => readSeen(space.id))
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const copy = copies.find((c) => c.space === space.id)
  const list = changes.get(space.id)
  const reason = copy ? reasonOf(copy, list?.items ?? [], stays.get(space.id)) : ''
  const trouble = copy ? copyTrouble(copy, space.name) : ''
  // Being told starts the time until they are deleted, so only where they can be saved.
  const aside = (exportsCopies() && copy?.aside) || 0
  const conflicts = keptTwice(list?.conflicts)
  const these = conflicts.map((c) => c.copyPage ?? c.copyPath ?? '').join(' ')
  const now: { kind: Kind; text: string } = reason
    ? { kind: 'held', text: tk.notice.notSent(space.name, reason) }
    : trouble
      ? { kind: 'copy', text: trouble }
      : aside > 0
        ? { kind: 'aside', text: tk.notice.aside(aside, space.name, ASIDE_DAYS) }
        : {
            kind: 'conflicts',
            text: conflicts.length > 0 && these !== seen ? tk.notice.conflicts(conflicts.length) : '',
          }
  const { text } = now
  // It keeps its words while it goes.
  const [last, setLast] = useState(now)
  if (text && (text !== last.text || now.kind !== last.kind)) setLast(now)
  const during = async (work: Promise<unknown>) => {
    setBusy(true)
    // (Not answered: it stays, and can be pressed again.)
    await work.catch(() => undefined)
    setBusy(false)
  }
  const save = async () => {
    const done = await exportCopy(space.id)
    if (done === 'failed') toast.error(tk.notice.saveFailed)
    // An export alone does not count as told: the app may not have got it to a place of the person's.
    if (done === 'done') await toldOfAside(space.id, aside)
  }
  const dismiss = () => {
    if (last.kind === 'aside') return void during(toldOfAside(space.id, aside))
    try {
      localStorage.setItem(seenKey(space.id), these)
    } catch {
      // Put away until the space is left.
    }
    setSeen(these)
  }
  const openSettings = useOpenSettings()
  const full = copy?.reason === 'disk_full' && (last.kind === 'held' || last.kind === 'copy')
  const Icon = last.kind === 'conflicts' ? CopyCheck : TriangleAlert
  // One button: the way to the storage's settings only where there is no other.
  const action: NoticeAction | null =
    last.kind === 'aside'
      ? { label: tk.signOut.export, disabled: busy, onClick: () => void during(save()) }
      : last.kind !== 'copy'
        ? { label: tk.notice.view, dialog: true, disabled: busy, onClick: () => setOpen(true) }
        : full
          ? { label: t.settingsUi.sections.storage, dialog: true, onClick: () => openSettings('storage') }
          : null
  return (
    <>
      {last.text && (
        <Notice
          open={text !== ''}
          kind="device"
          tone="warning"
          slot="device-notice"
          data={{ 'data-kind': last.kind }}
          icon={<Icon />}
          on={last.text}
          text={last.text}
          actions={action ? [action] : []}
          close={
            last.kind === 'aside' || last.kind === 'conflicts'
              ? { label: tk.notice.dismiss, disabled: busy, onClose: dismiss }
              : undefined
          }
        />
      )}
      <DeviceChanges space={space.id} open={open} onOpenChange={setOpen} />
    </>
  )
}
