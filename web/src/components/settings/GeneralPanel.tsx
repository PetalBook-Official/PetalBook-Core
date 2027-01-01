import { useCallback, useId, useRef, useState, type FormEvent } from 'react'
import { ExternalLink, Save } from 'lucide-react'
import { Link } from 'react-router'
import { toast } from 'sonner'
import { ApiError } from '@/api/client'
import { useActiveSpace, useProblemCount, useSession, useUpdateSpace } from '@/api/hooks'
import { can } from '@/lib/permissions'
import { tu } from '@/i18n/usage'
import type { SpaceInfo } from '@/api/types'
import { Input } from '@/components/ui/input'
import { Reveal } from '@/components/ui/motion'
import { SectionSkeleton } from '@/components/skeletons'
import { Button } from '@/components/ui/button'
import { useRefusal } from '@/components/layout/useSpaceState'
import { spaceUrls } from '@/lib/urls'
import { t } from '@/i18n'
import { SettingsField, SettingsNote, SettingsSave } from './SettingsParts'
import { AutoCleanupSection } from './AutoCleanupSection'
import { InboxSection } from './SyncPanel'
import { SpaceIconSection } from './SpaceIconSection'
import { SpaceThirdPartySection } from './SpaceThirdPartySection'
import { SECTION_STACK } from '@/lib/density'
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
    <div className={`flex flex-col ${SECTION_STACK}`}>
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
    const typed = value
    try {
      const saved = await update.mutateAsync({ id: space.id, name })
      // What was typed meanwhile stays.
      setValue((now) => (now === typed ? saved.name : now))
      toast.success(t.general.nameSaved)
    } catch (err) {
      setError(
        err instanceof ApiError && (err.code === 'invalid' || err.code === 'content_refused')
          ? err.message
          : t.fmt.labeled(t.spaces.failed, err instanceof Error ? err.message : ''),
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
        title={t.spaces.nameLabel}
        id="space-name-title"
        controlId="space-name"
        helpId={whyId}
        // Why it cannot be changed here is how things stand: it stays in view.
        help={readOnly ? (why ?? inPlace(t.general.nameReadOnly, t.local.nameReadOnly)) : undefined}
        below={
          <div className="flex flex-col gap-3 empty:hidden">
            <Reveal open={!!error}>
              <p id={errorId} className="text-xs text-destructive">
                {error}
              </p>
            </Reveal>
            {!readOnly && (
              <SettingsSave dirty={value.trim() !== space.name} back={back}>
                <Button type="submit" busy={update.isPending && t.spaces.save}>
                  <Save aria-hidden="true" />
                  {t.spaces.save}
                </Button>
              </SettingsSave>
            )}
          </div>
        }
      >
        <Input
          ref={field}
          id="space-name"
          className="w-full @xl:w-56"
          value={readOnly ? space.name : value}
          onChange={(e) => setValue(e.target.value)}
          readOnly={readOnly}
          aria-invalid={error ? true : undefined}
          aria-describedby={[readOnly && whyId, error && errorId].filter(Boolean).join(' ') || undefined}
          autoComplete="off"
        />
      </SettingsField>
    </form>
  )
}

// The way to the check page of the space, for whoever can read it.
function CheckSection({ space }: { space: string }) {
  const count = useProblemCount().data
  return (
    <SettingsField
      inline
      title={t.general.checkTitle}
      id="space-check-title"
      help={
        count !== undefined && (
          <span className="pb-fade" data-testid="problem-count">
            {count === 0 ? t.general.checkNone : t.general.checkCount(count)}
          </span>
        )
      }
    >
      <Button variant="outline" render={<Link to={spaceUrls(space).check()} />}>
        <ExternalLink aria-hidden="true" />
        {t.general.checkLink}
      </Button>
    </SettingsField>
  )
}
