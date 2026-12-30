import { useState, type FormEvent } from 'react'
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
import { SettingsRow, SettingsRows, SettingsSection } from './SettingsParts'
import { Reveal } from '@/components/ui/motion'

const a = t.general.auto

// The automatic cleanup of attachments no page refers to (docs/api.md, "Automatic cleanup"): a switch and the days,
// the space's own layer of two settings. A layer above may lock a value (shown, not editable) or cap the days.
export function AutoCleanupSection() {
  const q = useAutoCleanup()
  const { manage } = useSpacePermissions()
  const inHistory = keptInHistory(useSpaceStorage()?.assets)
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
        <Rows key={`${q.data.days}`} v={q.data} manage={manage} />
      )}
    </SettingsSection>
  )
}

function Rows({ v, manage }: { v: AutoCleanup; manage: boolean }) {
  const toast = useOwnToast()
  const put = usePutAutoCleanup()
  const [days, setDays] = useState(String(v.days ?? v.effective.days))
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
    save({ days: n })
  }
  const lockText = (locked: boolean, by: string) => (locked ? a.lockedBy(by) : undefined)
  const enabledHelp =
    lockText(v.enabledLocked, v.enabledBy) ?? (!manage ? a.noManage : v.enabledOnlyOff ? a.onlyOff : a.enabledHelp)
  const daysLocked = v.daysLocked || !manage
  return (
    <SettingsRows>
      <SettingsRow inline title={a.enabled} help={enabledHelp} controlId="auto-cleanup-on">
        <div className="flex flex-wrap items-center gap-3">
          <Switch
            id="auto-cleanup-on"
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
      <SettingsRow
        title={a.days}
        help={lockText(v.daysLocked, v.daysBy) ?? a.daysHelp(v.daysMin, v.daysMax)}
        controlId="auto-cleanup-days"
      >
        <form className="flex flex-wrap items-center gap-2" onSubmit={submit} noValidate>
          <Input
            id="auto-cleanup-days"
            type="number"
            inputMode="numeric"
            min={v.daysMin}
            max={v.daysMax}
            className="w-24"
            value={days}
            disabled={daysLocked}
            aria-invalid={error !== ''}
            onChange={(e) => {
              setDays(e.target.value)
              setError('')
            }}
          />
          {!daysLocked && (
            <Button
              type="submit"
              variant="outline"

              busy={put.isPending && put.variables?.days !== undefined && a.save}
              disabled={put.isPending || n === v.effective.days}
            >
              <Save aria-hidden="true" />
              {a.save}
            </Button>
          )}
          <Reveal open={!!error} className="w-full">
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          </Reveal>
        </form>
      </SettingsRow>
    </SettingsRows>
  )
}
