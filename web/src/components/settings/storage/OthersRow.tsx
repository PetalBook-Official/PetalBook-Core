import { useEffect, useMemo, useRef, useState } from 'react'
import { Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { signedInMark } from '@/api/client'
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
import { Swap } from '@/components/ui/motion'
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
  button: React.ReactNode
  dialog: React.ReactNode
}

// Whether `me` is still who this device is signed in as. Another window may have signed somebody else in, and this one
// learns of it later: the mark in the storage says so at once.
function isStill(me: string): boolean {
  if (actingPersonId() !== me) return false
  const mark = signedInMark()
  return typeof mark !== 'string' || mark === me
}

// Whether all of them are gone. Where an answer is lost, or says no, the engine's list says what is left.
async function removeFolders(ids: string[], me: string): Promise<boolean> {
  const unsure: string[] = []
  for (const id of ids) {
    if (!isStill(me)) return false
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

  const size = typeof amount?.size === 'number' && !amount.partial ? formatBytes(amount.size) : ''

  const [asked, setAsked] = useState<Asked | null>(null)
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const keep = useRef<HTMLButtonElement>(null)

  const ask = () => {
    if (!isStill(me)) return onCleared()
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
    if (!isStill(me)) return setOpen(false)
    setBusy(true)
    // The folders first: while one stays, the texts stay with it.
    let done = await removeFolders(folders, me)
    // Somebody else came meanwhile: nothing more goes, and nothing is said to them.
    const still = isStill(me)
    if (done && still) {
      try {
        deleteTexts(texts)
        // One that changed since stays.
        done = unsentOfOthers(me).length === 0
      } catch {
        done = false
      }
    }
    if (done && still) toast.success(tds.others.done)
    setFailed(!done && still)
    setRead((n) => n + 1)
    setBusy(false)
    setOpen(false)
    onCleared()
  }

  return {
    amount,
    note: failed ? tds.others.partly : tds.others.note,
    button: (
      <Button variant="outline" className="w-full" aria-haspopup="dialog" data-slot="clear-others" onClick={ask}>
        <Trash2 aria-hidden="true" />
        {tds.others.clear}
        {size && (
          <span className="font-normal tabular-nums opacity-75">
            <Swap on={size}>{size}</Swap>
          </span>
        )}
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
