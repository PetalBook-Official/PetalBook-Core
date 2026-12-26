import { useState } from 'react'
import { toast } from 'sonner'
import { useRenameTypeField } from '@/api/hooks'
import type { PageType } from '@/api/types'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { tp } from '@/i18n/props'
import { Reveal } from '@/components/ui/motion'

// The key of a property is the type's, not a page's: renaming it is one action for the type and every page that uses it,
// made in one commit. Only for those who manage the space.
export function RenameFieldDialog({
  type,
  field,
  onClose,
  onRenamed,
}: {
  type: PageType
  field: string
  onClose: () => void
  // Told the keys once the server has renamed them (the open page takes its new header).
  onRenamed?: (from: string, to: string) => void
}) {
  const rename = useRenameTypeField()
  const [key, setKey] = useState(field)
  const [error, setError] = useState('')
  const submit = async () => {
    setError('')
    try {
      const to = key.trim()
      const r = await rename.mutateAsync({ name: type.name, baseRev: type.rev, from: field, to })
      onRenamed?.(field, to)
      toast.success(tp.panel.renameDone(r.pages))
      onClose()
    } catch (e) {
      setError(e instanceof Error && e.message ? e.message : tp.panel.renameFailed)
    }
  }
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent sheet>
        <DialogHeader>
          <DialogTitle>{tp.panel.renameTitle}</DialogTitle>
          <DialogDescription>{tp.panel.renameHelp(field, type.title || type.name)}</DialogDescription>
        </DialogHeader>
        <form
          className="flex flex-col gap-3"
          onSubmit={(e) => {
            e.preventDefault()
            void submit()
          }}
        >
          <label className="grid gap-1 text-sm">
            {tp.panel.renameNew}
            <input
              autoFocus
              value={key}
              onChange={(e) => setKey(e.target.value)}
              className="h-10 min-w-0 rounded-lg border bg-transparent px-3 font-mono outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
            />
          </label>
          <Reveal open={!!error}>
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          </Reveal>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              {tp.panel.cancel}
            </Button>
            <Button
              type="submit"
              busy={rename.isPending && tp.panel.renameConfirm}
              disabled={key.trim() === '' || key.trim() === field}
            >
              {tp.panel.renameConfirm}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
