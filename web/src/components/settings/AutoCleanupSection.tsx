import { useCallback, useId, useRef, useState, type FormEvent } from 'react'
import { Save } from 'lucide-react'
import { errorMessage, useAutoCleanup, usePutAutoCleanup, useSpacePermissions, useSpaceStorage } from '@/api/hooks'
import type { AutoCleanup, AutoCleanupInput } from '@/api/types'
import { ErrorState } from '@/components/common'
import { PanelSkeleton } from '@/components/skeletons'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Switch } from '@/components/ui/switch'
import { useRefusal } from '@/components/layout/useSpaceState'
import { useOwnToast } from '@/lib/ownToast'
import { t } from '@/i18n'
import { keptInHistory } from '@/lib/attachmentPlace'
import { SettingsRow, SettingsRows, SettingsSave, SettingsSection } from './SettingsParts'
import { Reveal } from '@/components/ui/motion'

const a = t.general.auto

// The automatic cleanup of attachments no page refers to (docs/api.md, "Automatic cleanup"): a switch and the days,
// the space's own layer of two settings. A layer above may lock a value (shown, not editable) or cap the days.
export function AutoCleanupSection() {
  const q = useAutoCleanup()
  const { manage } = useSpacePermissions()
  const inHistory = keptInHistory(useSpaceStorage())
  return (
    <SettingsSection
      title={a.title}
      id="auto-cleanup-title"
      description={inHistory ? a.description : a.descriptionGone}
    >
      {q.isPending ? (
        <PanelSkeleton />
      ) : q.isError ? (
        <ErrorState error={q.error} message={errorMessage(q.error, a.failed)} onRetry={() => void q.refetch()} />
      ) : (
        <Rows v={q.data} manage={manage} />
      )}
    </SettingsSection>
  )
}

function Rows({ v, manage }: { v: AutoCleanup; manage: boolean }) {
  const toast = useOwnToast()
  const put = usePutAutoCleanup()
  const from = String(v.days ?? v.effective.days)
  const [days, setDays] = useState(from)
  // The value changed on the server: the field follows, unless something else is typed in it.
  const [read, setRead] = useState(from)
  if (from !== read) {
    setRead(from)
    if (days === read) setDays(from)
  }
  const [error, setError] = useRefusal()
  const save = (input: AutoCleanupInput, done?: () => void) =>
    void put.mutateAsync(input).then(
      () => {
        setError('')
        toast.success(a.saved)
        done?.()
      },
      (e) => setError(errorMessage(e, a.failed)),
    )
  const n = Number(days)
  const valid = Number.isInteger(n) && n >= v.daysMin && n <= v.daysMax
  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (put.isPending) return
    if (!valid) return setError(a.invalid(v.daysMin, v.daysMax))
    const typed = days
    // As the server writes it, unless the field was changed while the save was under way.
    save({ days: n }, () => setDays((now) => (now === typed ? String(n) : now)))
  }
  const lockText = (locked: boolean, by: string) => (locked ? a.lockedBy(by) : undefined)
  // Why the switch cannot be used is how things stand: under its name. What it does is in the "?".
  const enabledWhy =
    lockText(v.enabledLocked, v.enabledBy) ?? (!manage ? a.noManage : v.enabledOnlyOff ? a.onlyOff : undefined)
  const daysWhy = lockText(v.daysLocked, v.daysBy)
  const enabledWhyId = useId()
  const daysWhyId = useId()
  const daysLocked = v.daysLocked || !manage
  // Off, there are no days to ask for, and nothing typed for them is kept.
  const on = v.effective.enabled
  const [wasOn, setWasOn] = useState(on)
  if (on !== wasOn) {
    setWasOn(on)
    if (!on) {
      setDays(from)
      setError('')
    }
  }
  const field = useRef<HTMLInputElement>(null)
  const back = useCallback(() => field.current, [])
  return (
    <SettingsRows>
      <SettingsRow inline title={a.enabled} help={enabledWhy} helpId={enabledWhyId} controlId="auto-cleanup-on">
        <div className="flex flex-wrap items-center gap-3">
          <Switch
            id="auto-cleanup-on"
            aria-describedby={enabledWhy ? enabledWhyId : undefined}
            checked={v.effective.enabled}
            disabled={!manage || v.enabledLocked || put.isPending || (v.enabledOnlyOff && !v.effective.enabled)}
            onCheckedChange={(on) => save({ enabled: on })}
          />
          {manage && !v.enabledLocked && v.enabled !== null && (
            <Button
              type="button"
              variant="ghost"
              size="sm"

              busy={put.isPending && put.variables?.enabled === null && a.useDefault}
              disabled={put.isPending}
              onClick={() => save({ enabled: null })}
            >
              {a.useDefault}
            </Button>
          )}
        </div>
      </SettingsRow>
      <Reveal open={on}>
        <form onSubmit={submit} noValidate>
          <SettingsRow
            title={a.days}
            help={daysWhy}
            helpId={daysWhyId}
            more={
              <div className="grid gap-2">
                {!daysWhy && <p>{a.daysHelp(v.daysMin, v.daysMax)}</p>}
                <p>{a.skipped}</p>
              </div>
            }
            controlId="auto-cleanup-days"
          >
            <Input
              ref={field}
              id="auto-cleanup-days"
              type="number"
              inputMode="numeric"
              min={v.daysMin}
              max={v.daysMax}
              className="w-24"
              value={days}
              disabled={daysLocked}
              aria-invalid={error !== ''}
              aria-describedby={daysWhy ? daysWhyId : undefined}
              onChange={(e) => {
                setDays(e.target.value)
                setError('')
              }}
            />
          </SettingsRow>
          <div className="flex flex-col gap-2 empty:hidden">
            <Reveal open={!!error}>
              <p role="alert" className="text-sm text-destructive">
                {error}
              </p>
            </Reveal>
            {!daysLocked && (
              <SettingsSave dirty={days !== from} back={back}>
                <Button
                  type="submit"
                  variant="outline"
                  busy={put.isPending && put.variables?.days !== undefined && a.save}
                  disabled={put.isPending}
                >
                  <Save aria-hidden="true" />
                  {a.save}
                </Button>
              </SettingsSave>
            )}
          </div>
        </form>
      </Reveal>
    </SettingsRows>
  )
}
