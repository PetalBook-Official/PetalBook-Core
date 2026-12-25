import { useState } from 'react'
import { toast } from 'sonner'
import { useSetPublishingTakedown } from '@/api/admin'
import { FormNotice } from '@/components/auth/Field'
import { Spinner } from '@/components/common'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { ta } from '@/i18n/admin'
import { tp } from '@/i18n/publish'
import { actionError } from './spaceActionError'

// An administrator takes a space's public pages down, with the reason its owners are told (docs/api.md, "Public pages").
export function TakedownDialog({ space, onClose }: { space: { id: string; name: string }; onClose: () => void }) {
  const a = tp.admin
  const down = useSetPublishingTakedown()
  const [reason, setReason] = useState('')
  const [error, setError] = useState('')
  const submit = async () => {
    if (down.isPending || reason.trim() === '') return
    setError('')
    try {
      await down.mutateAsync({ id: space.id, reason: reason.trim() })
      toast.success(a.taken)
      onClose()
    } catch (e) {
      setError(actionError(e) === ta.spaces.failed ? a.failed : actionError(e))
    }
  }
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent sheet className="sm:max-w-md">
        <form
          className="grid gap-4"
          onSubmit={(e) => {
            e.preventDefault()
            void submit()
          }}
        >
          <DialogHeader>
            <DialogTitle>{a.title(space.name)}</DialogTitle>
            <DialogDescription>{a.help}</DialogDescription>
          </DialogHeader>
          <div className="grid gap-1.5">
            <Label htmlFor="takedown-reason">{a.reason}</Label>
            <Input
              id="takedown-reason"
              value={reason}
              maxLength={500}
              onChange={(e) => setReason(e.target.value)}
              aria-describedby="takedown-reason-help"
              autoComplete="off"
            />
            <p id="takedown-reason-help" className="text-xs text-muted-foreground">
              {a.reasonHelp}
            </p>
          </div>
          <FormNotice>{error}</FormNotice>
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={onClose}>
              {a.cancel}
            </Button>
            <Button type="submit" variant="destructive" disabled={down.isPending || reason.trim() === ''}>
              {down.isPending && <Spinner />}
              {a.confirm}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
