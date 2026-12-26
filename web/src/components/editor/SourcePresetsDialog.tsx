import { useState } from 'react'
import { toast } from 'sonner'
import { useSetSourcePresets, useSpaceId } from '@/api/hooks'
import { useTenant } from '@/components/layout/TenantProvider'
import { MultiLine, multiLineRoom } from '@/components/ui/multi-line'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { dropKept, useKept } from '@/lib/kept'
import { DEFAULT_SOURCES } from '@/lib/sources'
import { t } from '@/i18n'
import { Reveal } from '@/components/ui/motion'

// The presets the input suggests (after the sources pages already use): one to a line, kept in the space's space.yml.
// Emptied, the space goes back to the defaults of the language.
export function SourcePresetsDialog({
  presets,
  chosen,
  onClose,
}: {
  presets: string[]
  chosen: boolean
  onClose: () => void
}) {
  const save = useSetSourcePresets()
  const form = `source-presets:${useTenant().current}:${useSpaceId()}:`
  const [text, setText] = useKept(`${form}text`, presets.join('\n'))
  const cancel = () => {
    dropKept(form)
    onClose()
  }
  const [error, setError] = useState('')
  const submit = async (list: string[] | null) => {
    setError('')
    try {
      await save.mutateAsync(list)
      dropKept(form)
      toast.success(t.sources.saved)
      onClose()
    } catch (e) {
      setError(e instanceof Error && e.message ? e.message : t.sources.failed)
    }
  }
  // Not while it saves: opened again it would offer the same list to be saved a second time.
  return (
    <Dialog open asks={() => save.isPending} onOpenChange={(o) => !o && !save.isPending && onClose()}>
      <DialogContent sheet className="flex flex-col">
        <DialogHeader>
          <DialogTitle>{t.sources.presetsTitle}</DialogTitle>
          <DialogDescription>{t.sources.presetsHelp}</DialogDescription>
        </DialogHeader>
        <MultiLine>
          <textarea
            value={text}
            onChange={(e) => setText(e.target.value)}
            rows={8}
            aria-label={t.sources.presetsTitle}
            className={`${multiLineRoom} block w-full rounded-lg border bg-transparent p-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring/50`}
          />
        </MultiLine>
        <Reveal open={!!error}>
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        </Reveal>
        <DialogFooter className="sm:justify-between">
          <Button
            type="button"
            variant="ghost"
            busy={save.isPending && save.variables === null && t.sources.useDefaults}
            disabled={!chosen || save.isPending}
            onClick={() => void submit(null)}
            title={DEFAULT_SOURCES.join(' · ')}
          >
            {t.sources.useDefaults}
          </Button>
          <div className="flex gap-2">
            <Button type="button" variant="outline" disabled={save.isPending} onClick={cancel}>
              {t.icons.cancel}
            </Button>
            <Button
              type="button"
              busy={save.isPending && save.variables !== null && t.icons.save}
              disabled={save.isPending}
              onClick={() =>
                void submit(
                  text
                    .split('\n')
                    .map((l) => l.trim())
                    .filter(Boolean),
                )
              }
            >
              {t.icons.save}
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
