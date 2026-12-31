import { useState } from 'react'
import { Eraser } from 'lucide-react'
import { toast } from 'sonner'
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
import { Rows, Swap } from '@/components/ui/motion'
import { tds } from '@/i18n/deviceStorage'
import { formatBytes } from '@/lib/bytes'
import { removeAttachments, type CacheId, type Kind } from '@/lib/deviceStorage'
import { clearPages } from '@/lib/lastAnswers'
import { SettingsSection } from '../SettingsParts'
import { KindRow } from './KindRow'

// What can be fetched again, each kind with a tick, and one button that clears the ticked ones. What is not sent stays:
// the engine and `clearPages` each see to that.
export function CacheSection({
  kinds,
  total,
  unticked,
  onTick,
  removable,
  onCleared,
}: {
  kinds: Kind[]
  total: number
  unticked: ReadonlySet<Kind['id']>
  onTick: (id: Kind['id'], on: boolean) => void
  // What clearing each would free.
  removable: Record<CacheId, number>
  onCleared: () => void
}) {
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const chosen = (Object.keys(removable) as CacheId[]).filter((id) => !unticked.has(id) && removable[id] > 0)
  const frees = chosen.reduce((n, id) => n + removable[id], 0)
  const size = frees > 0 ? formatBytes(frees) : ''
  const clear = async () => {
    setBusy(true)
    const done = await Promise.allSettled(
      chosen.map(async (id) => {
        if (id === 'attachments') await removeAttachments()
        else if ((await clearPages()) === null) throw new Error('not known')
      }),
    )
    if (done.some((d) => d.status === 'rejected')) toast.error(tds.failed)
    else toast.success(tds.cleared)
    setBusy(false)
    setOpen(false)
    onCleared()
  }
  return (
    <SettingsSection title={tds.cache}>
      <div data-slot="cache" className="flex flex-col gap-3">
        <Rows as="ul" className="flex flex-col empty:hidden">
          {kinds.map((k) =>
            // One of which nothing can go has no tick: it stays in the ring.
            removable[k.id as CacheId] > 0 ? (
              <KindRow
                key={k.id}
                kind={k}
                total={total}
                ticked={!unticked.has(k.id)}
                onTick={(on) => onTick(k.id, on)}
              />
            ) : (
              <KindRow key={k.id} kind={k} total={total} />
            ),
          )}
        </Rows>
        <Button
          className="w-full"
          disabled={frees === 0}
          aria-haspopup="dialog"
          data-slot="clear-cache"
          onClick={() => setOpen(true)}
        >
          <Eraser aria-hidden="true" />
          {tds.clearCache}
          {size && (
            <span className="font-normal tabular-nums opacity-75">
              <Swap on={size}>{size}</Swap>
            </span>
          )}
        </Button>
        <p className="text-xs text-muted-foreground">{tds.cacheHelp}</p>
      </div>
      <AlertDialog open={open} onOpenChange={(o) => !busy && setOpen(o)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{tds.clearTitle}</AlertDialogTitle>
            <AlertDialogDescription>{tds.clearText(size)}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{tds.cancel}</AlertDialogCancel>
            <AlertDialogAction variant="destructive" busy={busy && tds.clearCache} onClick={() => void clear()}>
              {tds.clearCache}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </SettingsSection>
  )
}
