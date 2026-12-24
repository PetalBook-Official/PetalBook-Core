// Settings of one space that live in the settings dialog: where it is stored (StorageCard), the inbox folder and the way
// into the import page.

import { useState, type FormEvent } from 'react'
import { Link } from 'react-router'
import { ExternalLink, Save } from 'lucide-react'
import { toast } from 'sonner'
import { ApiError } from '@/api/client'
import { useActiveSpace, useUpdateSpace } from '@/api/hooks'
import type { SpaceInfo } from '@/api/types'
import { Field } from '@/components/auth/Field'
import { Spinner } from '@/components/common'
import { SectionSkeleton } from '@/components/skeletons'
import { Button } from '@/components/ui/button'
import { useRefusal } from '@/components/layout/useSpaceState'
import { t } from '@/i18n'
import { checkFolderPath } from '@/lib/folders'
import { can } from '@/lib/permissions'
import { inPlace } from '@/lib/place'
import { spaceUrls } from '@/lib/urls'
import { SettingsNote, SettingsSection } from './SettingsParts'
import { StorageCard } from './StorageCard'

// What a space owner sees under Sync: where the space is stored, and its attachments.
export function SyncPanel({ space }: { space: string }) {
  const { spaces, resolving } = useActiveSpace()
  const current = spaces.find((s) => s.id === space)
  if (resolving) return <SectionSkeleton />
  if (!current) return <SettingsNote>{t.editor.spaceMissing}</SettingsNote>
  if (current.disabled) return <SettingsNote>{t.spaces.disabledTitle}</SettingsNote>
  if (!can(current, 'manage')) return <SettingsNote>{t.remote.ownerOnly}</SettingsNote>
  return <StorageCard key={space} current={current} />
}

// A way into the import page; the import itself has a page of its own.
export function ImportSection({ space }: { space: string }) {
  return (
    <SettingsSection title={t.import.settingsTitle} id="import-title">
      <p className="text-sm text-muted-foreground">{t.import.settingsHelp}</p>
      <div>
        <Button variant="outline" render={<Link to={spaceUrls(space).import()} />}>
          <ExternalLink aria-hidden="true" />
          {t.import.settingsLink}
        </Button>
      </div>
    </SettingsSection>
  )
}

// Where quick notes go. Single-user mode sets it with `--inbox`, so it is only
// shown there; in accounts mode the owner can change it, and nothing is moved.
export function InboxSection({ space, readOnly = false, why }: { space: SpaceInfo; readOnly?: boolean; why?: string }) {
  const update = useUpdateSpace()
  const [value, setValue] = useState(space.inbox)
  const [error, setError] = useRefusal()

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (update.isPending) return
    const checked = checkFolderPath(value)
    if ('error' in checked)
      return setError(checked.error === t.folderRules.empty ? t.inboxSetting.invalid : checked.error)
    setError('')
    if (checked.path === space.inbox) return setValue(checked.path)
    try {
      const saved = await update.mutateAsync({ id: space.id, inbox: checked.path })
      setValue(saved.inbox)
      toast.success(t.inboxSetting.saved)
    } catch (err) {
      setError(
        err instanceof ApiError && err.code === 'invalid'
          ? err.message
          : t.fmt.labeled(t.inboxSetting.failed, err instanceof Error ? err.message : ''),
      )
    }
  }

  return (
    <SettingsSection title={t.inboxSetting.title} id="inbox-title">
      <form className="grid gap-3" onSubmit={(e) => void submit(e)} noValidate>
        <Field
          label={t.inboxSetting.label}
          help={readOnly ? (why ?? inPlace(t.inboxSetting.readOnly, t.local.inboxReadOnly)) : t.inboxSetting.help}
          value={readOnly ? space.inbox : value}
          onChange={(e) => setValue(e.target.value)}
          readOnly={readOnly}
          error={error}
          autoComplete="off"
          spellCheck={false}
        />
        {!readOnly && (
          <div>
            <Button type="submit" disabled={update.isPending || value === space.inbox}>
              {update.isPending ? <Spinner /> : <Save aria-hidden="true" />}
              {t.inboxSetting.save}
            </Button>
          </div>
        )}
      </form>
    </SettingsSection>
  )
}
