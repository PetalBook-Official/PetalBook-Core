// Settings of one space that live in the settings dialog: where it is stored (StorageCard), the inbox folder and the way
// into the import page.

import { useCallback, useId, useRef, useState, type FormEvent } from 'react'
import { Link } from 'react-router'
import { ExternalLink, Save } from 'lucide-react'
import { toast } from 'sonner'
import { ApiError } from '@/api/client'
import { useActiveSpace, useUpdateSpace } from '@/api/hooks'
import type { SpaceInfo } from '@/api/types'
import { SectionSkeleton } from '@/components/skeletons'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Reveal } from '@/components/ui/motion'
import { useRefusal } from '@/components/layout/useSpaceState'
import { t } from '@/i18n'
import { checkFolderPath } from '@/lib/folders'
import { can } from '@/lib/permissions'
import { inPlace } from '@/lib/place'
import { spaceUrls } from '@/lib/urls'
import { SettingsField, SettingsNote, SettingsSave } from './SettingsParts'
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
    <SettingsField inline title={t.import.settingsTitle} id="import-title">
      <Button variant="outline" render={<Link to={spaceUrls(space).import()} />}>
        <ExternalLink aria-hidden="true" />
        {t.import.settingsLink}
      </Button>
    </SettingsField>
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
    const typed = value
    try {
      const saved = await update.mutateAsync({ id: space.id, inbox: checked.path })
      // What was typed meanwhile stays.
      setValue((now) => (now === typed ? saved.inbox : now))
      toast.success(t.inboxSetting.saved)
    } catch (err) {
      setError(
        err instanceof ApiError && err.code === 'invalid'
          ? err.message
          : t.fmt.labeled(t.inboxSetting.failed, err instanceof Error ? err.message : ''),
      )
    }
  }

  const field = useRef<HTMLInputElement>(null)
  const back = useCallback(() => field.current, [])
  const errorId = useId()
  const whyId = useId()
  return (
    <form onSubmit={(e) => void submit(e)} noValidate>
      <SettingsField
        title={t.inboxSetting.title}
        id="inbox-title"
        controlId="inbox-folder"
        helpId={whyId}
        more={readOnly ? undefined : t.inboxSetting.help}
        // Why it cannot be changed here is how things stand: it stays in view.
        help={readOnly ? (why ?? inPlace(t.inboxSetting.readOnly, t.local.inboxReadOnly)) : undefined}
        below={
          <div className="flex flex-col gap-3 empty:hidden">
            <Reveal open={!!error}>
              <p id={errorId} className="text-xs text-destructive">
                {error}
              </p>
            </Reveal>
            {!readOnly && (
              <SettingsSave dirty={value !== space.inbox} back={back}>
                <Button type="submit" busy={update.isPending && t.inboxSetting.save}>
                  <Save aria-hidden="true" />
                  {t.inboxSetting.save}
                </Button>
              </SettingsSave>
            )}
          </div>
        }
      >
        <Input
          ref={field}
          id="inbox-folder"
          className="w-full @xl:w-56"
          value={readOnly ? space.inbox : value}
          onChange={(e) => setValue(e.target.value)}
          readOnly={readOnly}
          aria-invalid={error ? true : undefined}
          aria-describedby={[readOnly && whyId, error && errorId].filter(Boolean).join(' ') || undefined}
          autoComplete="off"
          spellCheck={false}
        />
      </SettingsField>
    </form>
  )
}
