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
import type { DeviceStorageSpace } from '@/api/types'
import { formatBytes } from '@/lib/bytes'
import { readCopies, type Copy } from '@/lib/deviceCopies'
import { spaceSize } from '@/lib/deviceStorage'
import { ROW_ONE } from '@/lib/listRow'
import { setCopy } from '@/lib/shell'

// One kept space: what it takes, and its removal. Nothing that is only on the device is removed from here: a space with
// such changes shows them instead (docs/design/apps.md §9.5).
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
  const unsent = copy.unsent > 0 || refused
  const blocked = !removing && (unsent || gone)
  const all = spaceSize(size, false)
  const parts = (
    [
      ['pages', tds.pages, size?.bytes],
      ['attachments', tds.localAttachments, size?.attachments],
      ['onlyHere', tds.onlyHere, size?.onlyHere],
    ] as const
  ).filter(([, , n]) => n)
  const text = blocked
    ? gone
      ? tds.lastCopy
      : tds.spaceUnsent
    : removing
      ? ''
      : typeof all === 'number'
        ? tds.spaceText(formatBytes(all))
        : tds.spaceTextUnknown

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
  // What there is to show of changes: with a last copy alone, nothing.
  const view = blocked && (copy.unsent > 0 || (refused && !gone))

  return (
    <DialogContent sheet className="grid-cols-[minmax(0,1fr)]" data-slot="storage-space">
      <DialogHeader className="pr-9">
        <DialogTitle className="leading-snug break-words">
          {blocked || removing ? copy.name : tds.spaceTitle(copy.name)}
        </DialogTitle>
        {text && (
          <DialogDescription className="break-words">
            <Swap on={text}>{text}</Swap>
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
        {removing || (blocked && !view) ? (
          <Button type="button" variant="outline" onClick={onClose}>
            {tds.close}
          </Button>
        ) : blocked ? (
          <>
            <Button type="button" variant="outline" onClick={onClose}>
              {tds.close}
            </Button>
            <Button type="button" onClick={() => setChanges(true)}>
              {tds.viewChanges}
            </Button>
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
