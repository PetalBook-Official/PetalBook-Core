import { useState, type RefObject } from 'react'
import { Eye } from 'lucide-react'
import { manageApi } from '@/api/manage'
import { useQueryClient } from '@tanstack/react-query'
import { keys } from '@/api/hooks'
import { FormNotice } from '@/components/auth/Field'
import { Spinner } from '@/components/common'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { tg } from '@/i18n/manage'
import { manageError } from './shared'
import { dropKept, useKept, useTold } from '@/lib/kept'
import { useInScope } from '@/lib/scopedClient'

// The reason for an audited, read-only view of a space an administrator is not a member of. The view is recorded on
// the server; the server also says whether one is open.
export function ViewForm(props: Props) {
  // A form of its own for each space: the gate stays in place while the space under it changes.
  return <Form key={props.space} {...props} />
}

interface Props {
  space: string
  name: string
  onStarted: () => void
  onCancel?: () => void
  // Set while the reason is being sent, for a dialog around the form.
  sending?: RefObject<boolean>
}

function Form({ space, name, onStarted, onCancel, sending }: Props) {
  const qc = useQueryClient()
  const inScope = useInScope()
  const form = `view:${space}:`
  const [reason, setReason] = useKept(`${form}reason`, '')
  const [busy, setBusy] = useState(false)
  useTold(sending, busy)
  const [error, setError] = useState('')
  const ok = reason.trim().length >= 1 && reason.trim().length <= 500
  const start = async () => {
    if (!ok || busy) return
    setBusy(true)
    setError('')
    try {
      await inScope(() => manageApi.startView(space, reason.trim()))
      dropKept(form)
      void qc.invalidateQueries({ queryKey: keys.viewedSpace(space) })
      onStarted()
    } catch (e) {
      setError(manageError(e, tg.view.failed))
    } finally {
      setBusy(false)
    }
  }
  return (
    <form
      className="grid gap-4"
      data-slot="view-form"
      onSubmit={(e) => {
        e.preventDefault()
        void start()
      }}
    >
      <p className="text-sm text-muted-foreground">{tg.view.help}</p>
      <div className="grid gap-1.5">
        <Label htmlFor="view-reason">{tg.view.reason}</Label>
        <Textarea
          id="view-reason"
          rows={3}
          maxLength={500}
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          aria-label={`${tg.view.title(name)}: ${tg.view.reason}`}
        />
        <p className="text-xs text-muted-foreground">{tg.view.reasonHelp}</p>
      </div>
      <FormNotice>{error}</FormNotice>
      <div className="flex justify-end gap-2">
        {onCancel && (
          <Button
            type="button"
            variant="outline"
            disabled={busy}
            onClick={() => {
              dropKept(form)
              onCancel()
            }}
          >
            {tg.cancel}
          </Button>
        )}
        <Button type="submit" disabled={!ok || busy}>
          {busy ? <Spinner /> : <Eye aria-hidden="true" />}
          {busy ? tg.view.starting : tg.view.start}
        </Button>
      </div>
    </form>
  )
}
