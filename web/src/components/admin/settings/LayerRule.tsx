// What organizations may change of a setting whose value is typed in a form of its own (the storage rules, the budget,
// the daily text): one line for each, saved with the page. The write names the rule alone, never the value.

import { useEffect } from 'react'
import { useSiteSettings } from '@/api/admin'
import type { SettingLower, SiteSetting } from '@/api/types'
import { ErrorState } from '@/components/common'
import { SettingsSection } from '@/components/settings/SettingsParts'
import { widening } from '@/components/sharing/widening'
import { tt } from '@/i18n/tenants'
import { isSizeKey } from '@/lib/bytes'
import { useAssetsChoices } from '../assetsChoices'
import { levelLabel, OpenRowsProvider, RuleEditor, ruleWord, SettingLine } from '../SettingsPanel'
import { useDraftRow, useRowEdit } from './draft'

const ts = tt.settings

export const ruleId = (key: string) => `site:${key}:rule`

// A rule with no note and one with an empty note are the same rule.
const same = (a: SettingLower, b: SettingLower) =>
  JSON.stringify({ ...a, note: a.note || undefined }) === JSON.stringify({ ...b, note: b.note || undefined })

// `after` names the entry of the page that has to be sent first for a key: its value, where the form has that changed.
export function LayerRules({ keys, after }: { keys: readonly string[]; after?: (key: string) => string | undefined }) {
  const q = useSiteSettings()
  // The rules are not to go without a word: a read that failed says so, and can be asked for again.
  if (q.isError && !q.data)
    return <ErrorState error={q.error} message={ts.loadFailed} onRetry={() => void q.refetch()} />
  const held = keys.flatMap((key) => q.data?.settings.find((s) => s.key === key && s.layers.includes('tenant')) ?? [])
  if (held.length === 0) return null
  return (
    <SettingsSection title={ts.layerRule}>
      <OpenRowsProvider single>
        <ul className="-mx-3" data-slot="layer-rules">
          {held.map((s) => (
            <Rule key={s.key} s={s} after={after && (() => after(s.key))} />
          ))}
        </ul>
      </OpenRowsProvider>
    </SettingsSection>
  )
}

function Rule({ s, after }: { s: SiteSetting; after?: () => string | undefined }) {
  const id = ruleId(s.key)
  const { edit, update, message, clear } = useRowEdit<{ lower?: SettingLower }>(id)
  const lower = edit.lower ?? s.site.lower
  const dirty = !same(lower, s.site.lower)
  // A rule the server has come to (another administrator saved the same) is dropped.
  const serverNow = JSON.stringify(s.site.lower)
  useEffect(() => {
    if (edit.lower !== undefined && same(edit.lower, s.site.lower)) update(() => ({}))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [serverNow])
  const { saving } = useDraftRow(
    id,
    dirty,
    () => ({ key: s.key, lower }),
    after,
    () => widening(s.key, s.site, { value: s.site.value, lower }),
  )
  const name = ts.names[s.key] ?? s.key
  const choices = useAssetsChoices(s.key, s.choices, s.site.value)
  return (
    <SettingLine
      rowId={id}
      settingKey={`${s.key}:rule`}
      name={name}
      changed={dirty}
      undoDisabled={saving}
      onUndo={() => clear()}
      value={ruleWord(s.kind, lower) ?? ts.modes.allow}
      message={message}
    >
      {s.ownPeopleOnly ? (
        <p className="text-xs text-muted-foreground" data-slot="own-people-only">
          {ts.ownPeopleOnly}
        </p>
      ) : (
        <RuleEditor
          settingKey={s.key}
          kind={s.kind}
          lower={lower}
          disabled={saving}
          label={`${name}: ${levelLabel(s, false)}`}
          choices={choices}
          words={ts.choices[s.key]}
          strictness={s.strictness}
          size={isSizeKey(s.key)}
          onChange={(l) => update(() => (same(l, s.site.lower) ? {} : { lower: l }))}
        />
      )}
    </SettingLine>
  )
}
