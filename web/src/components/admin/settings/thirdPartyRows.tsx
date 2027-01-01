// The controls of the four lines that say how far third-party apps and API tokens may go, and for how long (their lists
// of apps and of what is connected are on the page of that name), and which of them there is nothing to choose in.

import type { TenantSetting, ThirdPartyPolicyKey } from '@/api/types'
import { Input } from '@/components/ui/input'
import { NativeSelect } from '@/components/ui/native-select'
import { Segmented } from '@/components/ui/segmented'
import { ttp } from '@/i18n/thirdParty'
import { tt } from '@/i18n/tenants'
import { hasChoice, isLocked } from '@/lib/siteLimit'
import type { RowExtra } from '../SettingsPanel'
import { DAYS, LEVELS, openDays, openLevels } from '../thirdParty/held'

const LABELS: Partial<Record<string, string>> = {
  'thirdParty.access': ttp.admin.level,
  'thirdParty.maxDays': ttp.admin.duration,
  'tokens.access': ttp.tokens.level,
  'tokens.maxDays': ttp.tokens.age,
}
// The level each number of days goes with.
const LEVEL_OF: Partial<Record<string, string>> = {
  'thirdParty.maxDays': 'thirdParty.access',
  'tokens.maxDays': 'tokens.access',
}

// What an organization's setting is to the functions of what is open (thirdParty/held.ts).
const held = (s: TenantSetting) => ({ ...s, key: s.key as ThirdPartyPolicyKey, editable: true })

// `organization`: the setting as the organization's list has it; none for the site's own line, which nothing holds.
export function thirdPartyRow(
  key: string,
  { organization, leaveOut = false }: { organization?: TenantSetting; leaveOut?: boolean } = {},
): RowExtra | undefined {
  const label = LABELS[key]
  if (!label) return undefined
  const s = organization && held(organization)
  if (!LEVEL_OF[key]) {
    const open = !s || isLocked(s) ? LEVELS : openLevels(s, undefined)
    return {
      words: (value) => ttp.levels[value as keyof typeof ttp.levels] ?? String(value),
      editor: (value, write, disabled) => (
        <Segmented
          label={label}
          value={value as string}
          disabled={disabled}
          onChange={write}
          options={(s && leaveOut ? open : LEVELS).map((l) => ({
            value: l,
            label: ttp.levels[l],
            disabled: !open.includes(l),
          }))}
          className="sm:min-w-72"
        />
      ),
    }
  }
  return {
    editor: (value, write, disabled) => {
      const now = typeof value === 'number' ? value : null
      const rule = s?.reason
      const max = rule?.mode === 'tighten' && typeof rule.floor === 'number' ? rule.floor : (rule?.max ?? null)
      const all = [...new Set([...DAYS, ...(now === null ? [] : [now]), ...(max === null ? [] : [max])])].sort(
        (a, b) => a - b,
      )
      const open: (number | null)[] = !s || isLocked(s) ? [null, ...all] : openDays(s, s.key)
      const left = !!s && leaveOut
      const choices = left ? open.filter((n): n is number => n !== null) : all
      return (
        <div className="flex flex-wrap items-center gap-2">
          <NativeSelect
            aria-label={label}
            value={now === null ? '' : String(now)}
            disabled={disabled}
            onChange={(e) => write(e.target.value === '' ? null : Number(e.target.value))}
          >
            {(!left || open.includes(null)) && (
              <option value="" disabled={!open.includes(null)}>
                {ttp.admin.noLimit}
              </option>
            )}
            {choices.map((n) => (
              <option key={n} value={n} disabled={!open.includes(n)}>
                {ttp.admin.days(n)}
              </option>
            ))}
          </NativeSelect>
          {/* Any other number of days. */}
          <Input
            type="number"
            inputMode="numeric"
            min={1}
            {...(max === null ? {} : { max })}
            className="h-10 w-28 lg:h-8"
            aria-label={`${label}: ${tt.settings.values.otherDays}`}
            disabled={disabled}
            value={now === null ? '' : String(now)}
            onChange={(e) => write(e.target.value === '' ? null : Number(e.target.value))}
          />
        </div>
      )
    },
  }
}

// For who is not told what the site holds: a level with one choice left is no line, nor are the days with one, nor while
// their level can only be off.
export function thirdPartyNothing(s: TenantSetting, all: readonly TenantSetting[]): boolean {
  if (!LABELS[s.key]) return false
  const level = LEVEL_OF[s.key]
  if (!level) return !hasChoice(openLevels(held(s), undefined))
  const of = all.find((x) => x.key === level)
  const off = !!of && !openLevels(held(of), undefined).some((l) => l !== 'off')
  return off || !hasChoice(openDays(held(s), s.key))
}
