import { useState } from 'react'
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { Button } from '@/components/ui/button'
import { tan } from '@/i18n/announcements'
import { toast } from 'sonner'

// One question before something that takes a thing away. A failure is told, and the question stays.
export function ConfirmAction({
  title,
  text,
  confirm,
  run,
  onClose,
}: {
  title: string
  text: string
  confirm: string
  run: () => Promise<unknown>
  onClose: () => void
}) {
  const [busy, setBusy] = useState(false)
  const [open, setOpen] = useState(true)
  const go = async () => {
    setBusy(true)
    try {
      await run()
      setOpen(false)
    } catch (e) {
      toast.error(e instanceof Error ? e.message : tan.sent.failed)
      setBusy(false)
    }
  }
  return (
    <AlertDialog
      open={open}
      onOpenChange={(o) => !o && !busy && setOpen(false)}
      onOpenChangeComplete={(o) => !o && onClose()}
    >
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{title}</AlertDialogTitle>
          <AlertDialogDescription>{text}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={busy}>{tan.editor.cancel}</AlertDialogCancel>
          <Button type="button" variant="destructive" busy={busy} onClick={() => void go()}>
            {confirm}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
