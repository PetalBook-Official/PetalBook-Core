import { useEffect } from 'react'
import type { TenantSetting } from '@/api/types'
import { FormMessage } from '@/components/auth/Field'
import { SettingsSection } from '@/components/settings/SettingsParts'
import { Switch } from '@/components/ui/switch'
import { ChangedMark } from './Changed'
import { useDraftRow, useRowEdit } from './draft'
import { CHECK_LABEL } from '@/lib/listRow'

// The words a switch for borrowing the site's feature is shown with.
export interface UseSiteWords {
  title: string
  label: string
  help: string
  lockedOn: string
  lockedOff: string
  onlyOff: string
}

// A tenant's switch for borrowing the site's mail or daily interfaces (`mail.useSite`, `daily.useSiteApis`), as the
// organization is allowed to change it: a lock forces the site's value, and a restriction lets it be turned off and not on
// again (a boolean has nothing else to restrict). The site's note is shown with the rule. It is a setting of the tenant's
// layer like the rows of the Settings page, so the page's Save writes it.
export function UseSite({
  tenant,
  setting,
  words,
  slot,
  dependsOn,
}: {
  tenant: string
  setting: TenantSetting
  words: UseSiteWords
  slot: string
  // The id of the form of the page that has to be saved first when this is turned off (the own server it makes up for).
  dependsOn?: string
}) {
  const id = `tenant:${tenant}:${setting.key}`
  const { edit, update, message } = useRowEdit<{ value?: boolean }>(id)
  const server = setting.effective !== false
  const on = edit.value ?? server
  const dirty = edit.value !== undefined && edit.value !== server
  // A change the server has come to is dropped, so that it does not come back once the server moves on.
  useEffect(() => {
    if (edit.value !== undefined && edit.value === server) update(() => ({}))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [edit.value, server])
  const { saving } = useDraftRow(id, dirty, () => ({ tenant, key: setting.key, value: on }), on ? undefined : dependsOn)
  const rule = setting.reason
  const locked = rule?.mode === 'lock'
  const onlyOff = rule?.mode === 'restrict'
  const why = locked ? (on ? words.lockedOn : words.lockedOff) : onlyOff ? words.onlyOff : ''
  return (
    <SettingsSection title={words.title} id={`${slot}-${tenant}`}>
      <div
        className="grid gap-2"
        data-slot={slot}
        data-setting-id={id}
        data-changed={dirty ? '' : undefined}
        tabIndex={-1}
      >
        <label className={`${CHECK_LABEL} gap-x-3 text-sm`}>
          <Switch
            checked={on}
            onCheckedChange={(next) => update(() => (next === server ? {} : { value: next }))}
            disabled={saving || locked || (onlyOff && !server)}
            aria-label={words.label}
            className="mt-0.5"
          />
          <span>
            {words.label}
            <span className="block text-xs text-muted-foreground">{words.help}</span>
          </span>
        </label>
        {dirty && <ChangedMark />}
        {why && (
          <p className="text-xs text-muted-foreground" data-slot={`${slot}-rule`}>
            {why}
            {rule?.note ? ` ${rule.note}` : ''}
          </p>
        )}
        <FormMessage tone={message?.tone}>{message?.text}</FormMessage>
      </div>
    </SettingsSection>
  )
}
