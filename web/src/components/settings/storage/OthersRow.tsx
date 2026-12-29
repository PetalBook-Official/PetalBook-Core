import { useEffect, useMemo, useRef, useState } from 'react'
import { toast } from 'sonner'
import { useSession } from '@/api/hooks'
import type { DeviceStorage, DeviceStorageOther } from '@/api/types'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { Button } from '@/components/ui/button'
import { deleteTexts, sizeOfTexts, unsentOfOthers, type UnsentText } from '@/editor/unsentOf'
import { tds } from '@/i18n/deviceStorage'
import { formatBytes } from '@/lib/bytes'
import { actingPersonId } from '@/lib/currentPerson'
import { othersAmount, type Amount } from '@/lib/deviceStorage'
import { deleteOther, storageHere } from '@/lib/engineStorage'
import { viewAsId } from '@/lib/viewAs'

// What other accounts left on this device: their engines' folders, and the texts they typed and did not send. One row
// with one size, and nothing that says whose (docs/design/apps.md §9.5). It can be the only copy of a text, so it goes
// only by this question, and only what was there when it was asked.

interface Asked {
  // Who was asked.
  me: string
  folders: string[]
  texts: UnsentText[]
  // '' while a size is not known.
  size: string
}

export interface OthersRow {
  /** Undefined: there is no row. */
  amount?: Amount
  note: string
  action: React.ReactNode
  dialog: React.ReactNode
}

// Whether all of them are gone. Where an answer is lost, or says no, the engine's list says what is left.
async function removeFolders(ids: string[]): Promise<boolean> {
  const unsure: string[] = []
  for (const id of ids) {
    try {
      await deleteOther(id)
    } catch {
      unsure.push(id)
    }
  }
  if (unsure.length === 0) return true
  try {
    const { others } = await storageHere()
    return !!others && !others.some((x) => unsure.includes(x.id))
  } catch {
    return false
  }
}

/** `storage`: what the engine of this place says; it has `others` where it can clear them. */
export function useOthersRow(storage: DeviceStorage | undefined, onCleared: () => void): OthersRow {
  const me = useSession().data?.user?.id ?? ''
  const folders: DeviceStorageOther[] | undefined = storage?.others
  const can = folders !== undefined && viewAsId() === null
  // Read again after a clearing, and when another window writes.
  const [read, setRead] = useState(0)
  useEffect(() => {
    const again = () => setRead((n) => n + 1)
    window.addEventListener('storage', again)
    return () => window.removeEventListener('storage', again)
  }, [])
  const texts = useMemo(() => (can && read >= 0 ? unsentOfOthers(me) : []), [can, me, read])
  const textBytes = useMemo(() => sizeOfTexts(texts), [texts])

  const amount =
    can && (folders.length > 0 || texts.length > 0) ? othersAmount(folders, textBytes, storage!) : undefined

  const [asked, setAsked] = useState<Asked | null>(null)
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const keep = useRef<HTMLButtonElement>(null)

  const ask = () => {
    // As they are now, and these alone go.
    const now = unsentOfOthers(me)
    const known = folders!.every((x) => x.bytes !== undefined)
    const bytes = folders!.reduce((n, x) => n + (x.bytes ?? 0), sizeOfTexts(now))
    setAsked({ me, folders: folders!.map((x) => x.id), texts: now, size: known ? formatBytes(bytes) : '' })
    setFailed(false)
    setOpen(true)
  }
  const clear = async ({ me, folders, texts }: Asked) => {
    // Another person than the one who was asked: what was listed may be theirs.
    if (actingPersonId() !== me) return setOpen(false)
    setBusy(true)
    // The folders first: while one stays, the texts stay with it.
    let done = await removeFolders(folders)
    if (done && actingPersonId() === me) {
      try {
        deleteTexts(texts)
      } catch {
        done = false
      }
    }
    if (done) toast.success(tds.others.done)
    setFailed(!done)
    setRead((n) => n + 1)
    setBusy(false)
    setOpen(false)
    onCleared()
  }

  return {
    amount,
    note: failed ? tds.others.partly : tds.others.note,
    action: (
      <Button variant="outline" size="sm" aria-haspopup="dialog" onClick={ask}>
        {tds.others.clear}
      </Button>
    ),
    dialog: (
      <AlertDialog open={open} busy={busy} onOpenChange={(o) => !busy && setOpen(o)}>
        <AlertDialogContent initialFocus={keep}>
          <AlertDialogHeader>
            <AlertDialogTitle>{tds.others.title}</AlertDialogTitle>
            <AlertDialogDescription>
              <span className="block">{asked && tds.others.text(asked.size)}</span>
              <span className="mt-2 block">{tds.others.yours}</span>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel ref={keep}>{tds.cancel}</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              busy={busy && tds.others.confirm}
              onClick={() => void clear(asked!)}
            >
              {tds.others.confirm}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    ),
  }
}
