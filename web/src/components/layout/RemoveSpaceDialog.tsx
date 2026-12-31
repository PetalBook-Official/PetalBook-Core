import { useState, type FormEvent } from 'react'
import { ApiError } from '@/api/client'
import { useRemoveSpace, useSession } from '@/api/hooks'
import type { SpaceInfo } from '@/api/types'
import { Field } from '@/components/auth/Field'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { useToldByToast } from './useSpaceState'
import { hasFolders, isEngineManaged } from '@/lib/localSpaces'
import { t } from '@/i18n'
import { Checkbox } from '@/components/ui/checkbox'
import { CHECK_LABEL, CHECK_LINE } from '@/lib/listRow'
import { Reveal } from '@/components/ui/motion'

// Takes a space out of PetalBook (the engine of several spaces). The files stay where they are; only a space the
// engine made in its own folder may have them deleted too, and then only after its name is typed. Where a space cannot
// be a folder of the person's (a phone), there is no folder to find them in: they are always deleted.
export function RemoveSpaceDialog({
  space,
  onOpenChange,
  onRemoved,
}: {
  // The space to remove; null while the dialog is closed.
  space: SpaceInfo | null
  onOpenChange: (open: boolean) => void
  onRemoved: (space: SpaceInfo) => void
}) {
  return (
    <Dialog open={space !== null} onOpenChange={onOpenChange}>
      {space && <RemoveForm key={space.id} space={space} onClose={() => onOpenChange(false)} onRemoved={onRemoved} />}
    </Dialog>
  )
}

function RemoveForm({
  space,
  onClose,
  onRemoved,
}: {
  space: SpaceInfo
  onClose: () => void
  onRemoved: (space: SpaceInfo) => void
}) {
  const remove = useRemoveSpace()
  const { told } = useToldByToast()
  const folders = hasFolders(useSession().data)
  const managed = isEngineManaged(space)
  const [chosen, setDeleteFiles] = useState(false)
  const deleteFiles = !folders || chosen
  // Without folders the space and its pages are gone for good, and the dialog says so.
  const title = folders ? t.spaces.removeTitle(space.name) : t.spaces.deleteTitle(space.name)
  const action = folders ? t.spaces.remove : t.spaces.delete
  const [typed, setTyped] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  // Deleting is armed by the name, as written.
  const armed = !deleteFiles || typed === space.name

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (busy || !armed) return
    setBusy(true)
    setError('')
    try {
      await remove.mutateAsync({ id: space.id, deleteFiles: managed && deleteFiles })
      onRemoved(space)
      onClose()
    } catch (err) {
      if (told(err, title)) return
      setBusy(false)
      setError(err instanceof ApiError ? err.message : t.spaces.failed)
    }
  }

  return (
    <DialogContent sheet className="grid-cols-[minmax(0,1fr)]">
      <form className="flex min-w-0 flex-col gap-4" onSubmit={(e) => void submit(e)} noValidate>
        <DialogHeader>
          <DialogTitle className="leading-snug break-words">{title}</DialogTitle>
          <DialogDescription className="break-words">
            {!folders ? (
              t.spaces.removeDeletes(space.name)
            ) : space.path ? (
              <>
                {t.spaces.removeKeeps}
                <span className="block font-mono text-xs break-all" title={space.path} data-slot="space-path">
                  {space.path}
                </span>
              </>
            ) : (
              t.spaces.removeKeepsHere
            )}
            {folders && ` ${t.spaces.removeForgets}`}
          </DialogDescription>
        </DialogHeader>
        {managed && (
          <>
            {folders && (
              <label className={`${CHECK_LABEL} min-h-10 cursor-pointer gap-x-2 text-sm pointer-coarse:min-h-11`}>
                <Checkbox
                  className={CHECK_LINE}
                  checked={deleteFiles}
                  onChange={(e) => {
                    setDeleteFiles(e.target.checked)
                    setTyped('')
                  }}
                />
                <span className="min-w-0">
                  <span className="block font-medium">{t.spaces.deleteFiles}</span>
                  <span className="block text-xs text-muted-foreground">{t.spaces.deleteFilesHelp}</span>
                </span>
              </label>
            )}
            <Reveal open={deleteFiles}>
              <Field
                label={t.spaces.typeToConfirm(space.name)}
                value={typed}
                onChange={(e) => setTyped(e.target.value)}
                autoComplete="off"
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
              />
            </Reveal>
          </>
        )}
        <Reveal open={!!error}>
          <p role="alert" className="text-sm break-words text-destructive">
            {error}
          </p>
        </Reveal>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose}>
            {t.spaces.cancel}
          </Button>
          <Button type="submit" variant="destructive" busy={busy && action} disabled={!armed}>
            {action}
          </Button>
        </DialogFooter>
      </form>
    </DialogContent>
  )
}
