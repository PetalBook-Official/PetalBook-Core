import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { useNavigate } from 'react-router'
import { announcementKeys, announcementsApi, type AnnouncementKind } from '@/api/announcements'
import { FormDialog } from '@/components/people/FormDialog'
import { colorOf, KINDS, LevelIcon } from '@/components/announcements/levels'
import { Radio } from '@/components/ui/radio'
import { CHECK_LABEL, CHECK_LINE } from '@/lib/listRow'
import { tan } from '@/i18n/announcements'
import { useAdminPaths } from '../TenantScope'

// A new draft: its kind, which decides the rest. Writing is on the page it opens.
export function NewAnnouncementDialog({ onClose }: { onClose: () => void }) {
  const [kind, setKind] = useState<AnnouncementKind>('general')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const qc = useQueryClient()
  const navigate = useNavigate()
  const { path } = useAdminPaths()
  const create = async () => {
    setBusy(true)
    setError('')
    try {
      const made = await announcementsApi.create({ kind })
      qc.setQueryData(announcementKeys.one(made.id), made)
      void qc.invalidateQueries({ queryKey: announcementKeys.all, refetchType: 'none' })
      void navigate(path('announcements', made.id))
    } catch (e) {
      setError(e instanceof Error ? e.message : tan.editor.saveFailed)
      setBusy(false)
    }
  }
  return (
    <FormDialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={tan.create.title}
      cancel={tan.create.cancel}
      submit={tan.create.submit}
      busy={busy}
      onSubmit={() => void create()}
      error={error}
      slot="announcement-create"
    >
      <fieldset className="grid gap-2">
        <legend className="mb-2 text-sm font-medium">{tan.create.kind}</legend>
        {KINDS.map((k) => (
          <label
            key={k}
            className={`${CHECK_LABEL} min-w-0 cursor-pointer gap-x-3 rounded-lg border p-3 transition-colors duration-fast has-checked:border-brand has-checked:bg-brand/5 motion-reduce:transition-none`}
          >
            <Radio
              name="announcement-kind"
              value={k}
              checked={kind === k}
              onChange={() => setKind(k)}
              className={CHECK_LINE}
            />
            <span className="grid min-w-0 gap-0.5">
              <span className="flex items-center gap-1.5 text-sm font-medium">
                <LevelIcon kind={k} color={colorOf(k)} />
                {tan.kinds[k]}
              </span>
              <span className="text-xs text-muted-foreground">{tan.kindHelp[k]}</span>
            </span>
          </label>
        ))}
      </fieldset>
    </FormDialog>
  )
}
