import { useState } from 'react'
import { toast } from 'sonner'
import { DeviceChanges } from '@/components/device/DeviceChanges'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Reveal, Rows, Swap } from '@/components/ui/motion'
import { useCopies } from '@/hooks/use-copies'
import { tds } from '@/i18n/deviceStorage'
import { tk } from '@/i18n/kept'
import type { DeviceStorageSpace } from '@/api/types'
import { formatBytes } from '@/lib/bytes'
import { readCopies, type Copy } from '@/lib/deviceCopies'
import { spaceSize } from '@/lib/deviceStorage'
import { ROW_ONE } from '@/lib/listRow'
import { exportCopy, exportsCopies, setCopy } from '@/lib/shell'
import { shortDate } from '@/lib/time'

// One kept space: what it takes, and its removal. Nothing that is only on the device is removed from here: a space with
// such changes shows them instead, and one that the server does not give any more says until when it stays
// (docs/design/apps.md §9.5).
export function SpaceDialog({
  space,
  sizes,
  onClose,
  onRemoved,
}: {
  // Its id while the dialog is there; the words stay while it goes.
  space: string | null
  sizes: ReadonlyMap<string, DeviceStorageSpace>
  onClose: () => void
  onRemoved: () => void
}) {
  const { copies } = useCopies()
  const now = copies.find((c) => c.space === space)
  const [last, setLast] = useState(now)
  if (now && now !== last) setLast(now)
  return (
    <Dialog open={!!now} onOpenChange={(open) => !open && onClose()}>
      {last && (
        <Body key={last.space} copy={last} size={sizes.get(last.space)} onClose={onClose} onRemoved={onRemoved} />
      )}
    </Dialog>
  )
}

function Body({
  copy,
  size,
  onClose,
  onRemoved,
}: {
  copy: Copy
  size: DeviceStorageSpace | undefined
  onClose: () => void
  onRemoved: () => void
}) {
  // The engine said that there is something only here, written since the list was read.
  const [refused, setRefused] = useState(false)
  const [busy, setBusy] = useState(false)
  const [changes, setChanges] = useState(false)
  const removing = copy.state === 'removing'
  const gone = copy.reason === 'gone'
  // Not the last copy, but this person cannot fetch it again. What was written here is not sent any more.
  const unshared = copy.reason === 'unshared'
  // The engine cannot ask then, so it may be one that this person cannot fetch again.
  const signedOut = copy.reason === 'signed_out'
  const unsent = copy.unsent > 0 || refused
  // These do not go by themselves, however long one waits.
  const items = useCopies().changes.get(copy.space)?.items
  const has = (kind: string) => !!items?.some((x) => x.kind === kind)
  const blocked = !removing && (unsent || gone || unshared || signedOut)
  const saves = !removing && unshared && (unsent || !!copy.aside) && exportsCopies()
  const all = spaceSize(size, false)
  const parts = (
    [
      ['pages', tds.pages, size?.bytes],
      ['attachments', tds.localAttachments, size?.attachments],
      ['onlyHere', tds.onlyHere, size?.onlyHere],
    ] as const
  ).filter(([, , n]) => n)
  const text = () => {
    if (removing) return ''
    if (gone) return tds.lastCopy
    if (unshared) {
      if (unsent || copy.aside) return tds.unsharedUnsent
      return copy.keptUntil ? tds.unshared(shortDate(new Date(copy.keptUntil))) : tds.unsharedGoes
    }
    if (signedOut) return tds.signedOut
    // (An update alone does not help where both are there.)
    if (unsent && has('unreadable')) return tds.spaceUnreadable
    if (unsent) return has('newer') ? tds.spaceNewer : tds.spaceUnsent
    return typeof all === 'number' ? tds.spaceText(formatBytes(all)) : tds.spaceTextUnknown
  }
  const says = text()

  const remove = async () => {
    setBusy(true)
    // Never `sure`: what may be the last copy is removed only by the question in the space's own menu.
    const done = await setCopy(copy.space, false)
    if (done === 'unsent') setRefused(true)
    else if (done !== 'done') toast.error(tds.failed)
    await readCopies()
    setBusy(false)
    if (done === 'done') onRemoved()
  }
  const save = async () => {
    setBusy(true)
    if ((await exportCopy(copy.space)) === 'failed') toast.error(tk.notice.saveFailed)
    setBusy(false)
  }
  // What there is to show of changes: with a last copy alone, nothing.
  const view = blocked && (copy.unsent > 0 || (refused && !gone))

  return (
    <DialogContent sheet className="grid-cols-[minmax(0,1fr)]" data-slot="storage-space">
      <DialogHeader className="pr-9">
        <DialogTitle className="leading-snug break-words">
          {blocked || removing ? copy.name : tds.spaceTitle(copy.name)}
        </DialogTitle>
        {says && (
          <DialogDescription className="break-words">
            <Swap on={says}>{says}</Swap>
          </DialogDescription>
        )}
      </DialogHeader>
      <Reveal open={parts.length > 0}>
        <Rows as="ul" className="flex flex-col">
          {parts.map(([id, label, n]) => (
            <li key={id} data-part={id} className={`flex items-center gap-3 py-1 ${ROW_ONE}`}>
              <span className="min-w-0 flex-1">{label}</span>
              <span className="shrink-0 tabular-nums">{formatBytes(n!)}</span>
            </li>
          ))}
        </Rows>
      </Reveal>
      <DialogFooter>
        {removing || (blocked && !view && !saves) ? (
          <Button type="button" variant="outline" onClick={onClose}>
            {tds.close}
          </Button>
        ) : blocked ? (
          <>
            {!(view && saves) && (
              <Button type="button" variant="outline" onClick={onClose}>
                {tds.close}
              </Button>
            )}
            {view && (
              <Button type="button" variant={saves ? 'outline' : undefined} onClick={() => setChanges(true)}>
                {tds.viewChanges}
              </Button>
            )}
            {saves && (
              <Button type="button" busy={busy && tk.signOut.export} onClick={() => void save()}>
                {tk.signOut.export}
              </Button>
            )}
          </>
        ) : (
          <>
            <Button type="button" variant="outline" onClick={onClose}>
              {tds.cancel}
            </Button>
            <Button type="button" variant="destructive" busy={busy && tds.remove} onClick={() => void remove()}>
              {tds.remove}
            </Button>
          </>
        )}
      </DialogFooter>
      <DeviceChanges space={copy.space} open={changes} onOpenChange={setChanges} />
    </DialogContent>
  )
}
