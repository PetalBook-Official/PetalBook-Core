import { useState } from 'react'
import { useSavePressureSettings } from '@/api/admin'
import { ApiError } from '@/api/client'
import type { AttachmentCacheMode, StorageAdvancedDoc, StoragePressure } from '@/api/types'
import { SettingsRow, SettingsRows, SettingsSection } from '@/components/settings/SettingsParts'
import { Input } from '@/components/ui/input'
import { Reveal } from '@/components/ui/motion'
import { NativeSelect } from '@/components/ui/native-select'
import { tp } from '@/i18n/pressure'
import { formatBytes } from '@/lib/bytes'
import {
  CACHE_DAYS,
  CACHE_MODES,
  CACHE_SIZES,
  cachePatch,
  cacheRuleOf,
  keptUpTo,
  MIN_CACHE,
  type CacheRule,
} from '@/lib/storagePressure'
import { BlockError, BlockPart } from './settings/Changed'
import { useDraftBlock, useFormValues, useSettingsDraft } from './settings/draft'
import { SizeInput } from '@/components/ui/size-input'

const PART = 'budget:cache'
const tc = tp.cache

// The form's values: the rule, with the days as they are typed and sizes that may be no size (undefined).
interface Values {
  mode: AttachmentCacheMode
  maxFile: number | null | undefined
  days: string
  cap: number | null | undefined
}

// What is wrong with the values, or the rule they make. What a mode does not use is not looked at.
function ruleOf(v: Values, saved: CacheRule, custom: boolean): CacheRule | keyof typeof tc.invalid {
  const days = /^\d{1,3}$/.test(v.days.trim()) ? Number(v.days) : 0
  const daysOk = days >= CACHE_DAYS.min && days <= CACHE_DAYS.max
  if (v.mode === 'small' && typeof v.maxFile !== 'number') return 'maxFile'
  if (v.mode !== 'none' && !daysOk) return 'days'
  if (v.cap === undefined || (custom && v.cap === null) || (v.cap !== null && v.cap < MIN_CACHE)) return 'cap'
  return {
    mode: v.mode,
    maxFile: typeof v.maxFile === 'number' ? v.maxFile : saved.maxFile,
    days: daysOk ? days : saved.days,
    cap: v.cap,
  }
}

// The cache of attachments that live in a repository or a bucket (docs/api.md, "The attachment cache"): what is kept, up
// to which size, for how long, and how much room it has. One sentence says what the choice does.
export function AttachmentCache({ p, doc }: { p: StoragePressure; doc: StorageAdvancedDoc }) {
  const save = useSavePressureSettings()
  const store = useSettingsDraft()?.store
  const saved = cacheRuleOf(doc)
  const initial: Values = { ...saved, days: String(saved.days) }
  const form = useFormValues<Values>(initial)
  const v = form.values
  // "Custom" was chosen; a capacity that is none of the choices is one by itself.
  const [asked, setAsked] = useState(false)
  const custom = asked || (v.cap !== null && !CACHE_SIZES.includes(v.cap ?? -1))
  const discard = () => {
    form.reset()
    setAsked(false)
  }

  const { saving } = useDraftBlock(
    form.changed.length > 0 ? [PART] : [],
    () => {
      const rule = ruleOf(v, saved, custom)
      return async () => {
        store?.setMessage(PART, null)
        if (typeof rule === 'string') {
          store?.setMessage(PART, { tone: 'error', text: tc.invalid[rule] })
          return false
        }
        try {
          await save.mutateAsync({ advanced: cachePatch(saved, rule) })
        } catch (err) {
          store?.setMessage(PART, { tone: 'error', text: (err instanceof ApiError && err.message) || tp.failed })
          return false
        }
        discard()
        return true
      }
    },
    discard,
  )

  // The automatic capacity: what the server works out while it is in force, a tenth of the budget before that.
  const auto = saved.cap === null ? p.attachmentCacheCapBytes : Math.max(MIN_CACHE, Math.floor(p.budget.bytes / 10))
  const cap = v.cap ?? auto
  const maxFile = v.maxFile ?? saved.maxFile
  const kept = keptUpTo(maxFile, cap)
  const does =
    v.mode === 'none'
      ? tc.does.none
      : v.mode === 'all'
        ? tc.does.all(formatBytes(cap))
        : (kept < maxFile ? tc.does.smallByCap : tc.does.small)(formatBytes(kept))
  const changed = (k: keyof Values) => form.changed.includes(k)
  const control = 'w-full @xl:w-56'

  return (
    <SettingsSection title={tc.title} description={tc.help}>
      <BlockPart id={PART}>
        <div className="grid min-w-0" data-slot="attachment-cache">
          <SettingsRows>
            <SettingsRow title={tc.mode} help={does} changed={changed('mode')}>
              <NativeSelect
                aria-label={tc.mode}
                disabled={saving}
                value={v.mode}
                onChange={(e) => form.set({ mode: e.target.value as AttachmentCacheMode })}
                wrapperClassName={control}
              >
                {CACHE_MODES.map((m) => (
                  <option key={m} value={m}>
                    {tc.modes[m]}
                  </option>
                ))}
              </NativeSelect>
            </SettingsRow>
            <Reveal open={v.mode === 'small'}>
              {v.mode === 'small' && (
                <SettingsRow title={tc.maxFile} help={tc.maxFileHelp} changed={changed('maxFile')}>
                  <SizeInput
                    label={tc.maxFile}
                    unitLabel={tc.unitOf(tc.maxFile)}
                    disabled={saving}
                    invalid={v.maxFile === null}
                    value={v.maxFile}
                    onChange={(n) => form.set({ maxFile: n })}
                    className="@xl:w-56"
                  />
                </SettingsRow>
              )}
            </Reveal>
            <Reveal open={v.mode !== 'none'}>
              {v.mode !== 'none' && (
                <SettingsRow title={tc.days} help={tc.daysHelp} changed={changed('days')}>
                  <Input
                    aria-label={tc.days}
                    inputMode="numeric"
                    autoComplete="off"
                    disabled={saving}
                    value={v.days}
                    onChange={(e) => form.set({ days: e.target.value })}
                    className={control}
                  />
                </SettingsRow>
              )}
            </Reveal>
            <Reveal open={v.mode !== 'none'}>
              {v.mode !== 'none' && (
                <SettingsRow title={tc.cap} help={tc.capHelp} changed={changed('cap')}>
                  <div className="grid gap-2">
                    <NativeSelect
                      aria-label={tc.cap}
                      disabled={saving}
                      value={custom ? 'custom' : v.cap === null ? 'auto' : String(v.cap)}
                      onChange={(e) => {
                        const to = e.target.value
                        setAsked(to === 'custom')
                        if (to === 'custom') form.set({ cap })
                        else form.set({ cap: to === 'auto' ? null : Number(to) })
                      }}
                      wrapperClassName={control}
                    >
                      <option value="auto">{tc.auto(formatBytes(auto))}</option>
                      {CACHE_SIZES.map((n) => (
                        <option key={n} value={n}>
                          {formatBytes(n)}
                        </option>
                      ))}
                      <option value="custom">{tc.custom}</option>
                    </NativeSelect>
                    <Reveal open={custom}>
                      {custom && (
                        <SizeInput
                          label={tc.customSize}
                          unitLabel={tc.unitOf(tc.customSize)}
                          disabled={saving}
                          invalid={v.cap === null || (v.cap !== undefined && v.cap < MIN_CACHE)}
                          value={v.cap}
                          onChange={(n) => form.set({ cap: n })}
                          className="@xl:w-56"
                        />
                      )}
                    </Reveal>
                  </div>
                </SettingsRow>
              )}
            </Reveal>
          </SettingsRows>
          <BlockError id={PART} />
        </div>
      </BlockPart>
    </SettingsSection>
  )
}
