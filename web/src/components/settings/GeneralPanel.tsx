import { useState, type FormEvent } from 'react'
import { ExternalLink, Save } from 'lucide-react'
import { Link } from 'react-router'
import { toast } from 'sonner'
import { ApiError } from '@/api/client'
import { useActiveSpace, useProblemCount, useSession, useUpdateSpace } from '@/api/hooks'
import { can } from '@/lib/permissions'
import { tu } from '@/i18n/usage'
import type { SpaceInfo } from '@/api/types'
import { Field } from '@/components/auth/Field'
import { SectionSkeleton } from '@/components/skeletons'
import { Button } from '@/components/ui/button'
import { useRefusal } from '@/components/layout/useSpaceState'
import { spaceUrls } from '@/lib/urls'
import { t } from '@/i18n'
import { SettingsNote, SettingsSection } from './SettingsParts'
import { AutoCleanupSection } from './AutoCleanupSection'
import { InboxSection } from './SyncPanel'
import { SpaceIconSection } from './SpaceIconSection'
import { SpaceThirdPartySection } from './SpaceThirdPartySection'
import { SECTION_STACK_Y } from '@/lib/density'
import { inPlace } from '@/lib/place'

// The space's own name and its inbox folder. In single-user mode both are set
// when the server starts, so they are shown and not changed here; without the
// `manage` permission they are shown as they are.
export function GeneralPanel({ space }: { space: string }) {
  const session = useSession().data
  const { spaces, resolving } = useActiveSpace()
  const current = spaces.find((s) => s.id === space)
  if (!session || resolving) return <SectionSkeleton />
  if (!current) return <SettingsNote>{t.editor.spaceMissing}</SettingsNote>
  if (current.disabled) return <SettingsNote>{t.spaces.disabledTitle}</SettingsNote>
  const single = session.mode === 'single'
  const readOnly = single || !can(current, 'manage')
  const why = single ? undefined : t.general.noManage
  return (
    <div className={SECTION_STACK_Y}>
      {/* The name is committed into the space: not while it is read only over a quota. The inbox is a row of the server's. */}
      <NameSection
        space={current}
        readOnly={readOnly || !!current.readOnly}
        why={current.readOnly && !readOnly ? tu.readOnly.title(current.readOnly.quota, current.readOnly.scope) : why}
      />
      {/* The icon is the space's own, in single-user mode too: its one person manages it. */}
      <SpaceIconSection space={current} readOnly={!can(current, 'manage') || !!current.readOnly} />
      <InboxSection space={current} readOnly={readOnly} why={why} />
      {/* What third-party apps may do in the space is for those who manage it to say (docs/api.md, "Third-party apps and tokens"). */}
      {!single && can(current, 'manage') && <SpaceThirdPartySection key={current.id} space={current.id} />}
      <CheckSection space={current.id} />
      {/* A setting of the space's own, in the server's database or the engine's file: not committed, so also while read only. */}
      <AutoCleanupSection />
    </div>
  )
}

function NameSection({ space, readOnly, why }: { space: SpaceInfo; readOnly: boolean; why?: string }) {
  const update = useUpdateSpace()
  const [value, setValue] = useState(space.name)
  const [error, setError] = useRefusal()

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (update.isPending) return
    const name = value.trim()
    const length = Array.from(name).length
    if (length < 1 || length > 80) return setError(t.spaces.nameInvalid)
    setError('')
    if (name === space.name) return setValue(name)
    try {
      const saved = await update.mutateAsync({ id: space.id, name })
      setValue(saved.name)
      toast.success(t.general.nameSaved)
    } catch (err) {
      setError(
        err instanceof ApiError && (err.code === 'invalid' || err.code === 'content_refused')
          ? err.message
          : t.fmt.labeled(t.spaces.failed, err instanceof Error ? err.message : ''),
      )
    }
  }

  return (
    <SettingsSection title={t.general.nameTitle} id="space-name-title">
      <form className="grid gap-3" onSubmit={(e) => void submit(e)} noValidate>
        <Field
          label={t.spaces.nameLabel}
          help={readOnly ? (why ?? inPlace(t.general.nameReadOnly, t.local.nameReadOnly)) : t.spaces.nameHelp}
          value={readOnly ? space.name : value}
          onChange={(e) => setValue(e.target.value)}
          readOnly={readOnly}
          error={error}
          autoComplete="off"
        />
        {!readOnly && (
          <div>
            <Button type="submit" busy={update.isPending && t.spaces.save} disabled={value.trim() === space.name}>
              <Save aria-hidden="true" />
              {t.spaces.save}
            </Button>
          </div>
        )}
      </form>
    </SettingsSection>
  )
}

// The way to the check page of the space, for whoever can read it.
function CheckSection({ space }: { space: string }) {
  const count = useProblemCount().data
  return (
    <SettingsSection title={t.general.checkTitle} id="space-check-title" description={t.general.checkHelp}>
      <div className="flex flex-wrap items-center gap-3">
        <Button
          variant="outline"

          render={<Link to={spaceUrls(space).check()} />}
        >
          <ExternalLink aria-hidden="true" />
          {t.general.checkLink}
        </Button>
        {count !== undefined && (
          <p className="pb-fade text-sm text-muted-foreground" data-testid="problem-count">
            {count === 0 ? t.general.checkNone : t.general.checkCount(count)}
          </p>
        )}
      </div>
    </SettingsSection>
  )
}
