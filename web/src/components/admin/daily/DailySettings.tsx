import { useMemo } from 'react'
import { X } from 'lucide-react'
import { failedKey, useAdminDaily, useAdminSpaces, useWriteSettings } from '@/api/admin'
import { dailyWrites } from '@/api/settingsFold'
import type { AdminDaily } from '@/api/types'
import { ErrorState } from '@/components/common'
import { SectionSkeleton } from '@/components/skeletons'
import { SettingsRow, SettingsRows, SettingsSection } from '@/components/settings/SettingsParts'
import { HelpPopover } from '@/components/ui/list-toolbar'
import { Label } from '@/components/ui/label'
import { RequiredMark } from '@/components/ui/field-mark'
import { Switch } from '@/components/ui/switch'
import { t } from '@/i18n'
import { draftsFrom } from '@/lib/dailySettings'
import { BlockError, BlockPart, Changed } from '../settings/Changed'
import { LayerRules } from '../settings/LayerRule'
import { SettingsDraft, useDraftBlock, useFormValues, useSettingsDraft } from '../settings/draft'
import { buildDefault, sameDefault, stateOfDefault, type DefaultState } from './defaultState'
import { DefaultEditor } from './DefaultEditor'
import { LanguagePicker } from './LanguagePicker'
import { d, message } from './words'

// What administrators decide about the daily text of every space: what spaces may do, the languages, and the server
// default. They are settings of the site's layer, written one by one with the page's Save: only what changed is sent.
// The sources the text comes from are the other tab.
export function DailySettings() {
  const q = useAdminDaily()
  if (q.isPending) return <SectionSkeleton />
  if (q.isError)
    return (
      <ErrorState
        error={q.error}
        message={t.fmt.labeled(d.loadFailed, q.error.message)}
        onRetry={() => void q.refetch()}
      />
    )
  return (
    <SettingsDraft className="min-w-0 space-y-10" slot="admin-daily-settings">
      <Form data={q.data} />
    </SettingsDraft>
  )
}

interface DailyForm {
  own: boolean
  api: boolean
  languages: string[]
  def: DefaultState
}
type Part = 'allow' | 'languages' | 'default'
const PARTS: readonly Part[] = ['allow', 'languages', 'default']
const partId = (p: Part) => `daily:${p}`
// The part a setting key belongs to.
const partOfKey = (key: string | undefined): Part =>
  key === 'daily.languages' ? 'languages' : key === 'daily.default' ? 'default' : 'allow'

function Form({ data }: { data: AdminDaily }) {
  const write = useWriteSettings()
  const store = useSettingsDraft()?.store
  const spaces = useAdminSpaces('')
  const initial = useMemo<DailyForm>(
    () => ({ own: data.allow.own, api: data.allow.api, languages: data.languages, def: stateOfDefault(data.default) }),
    [data],
  )
  const form = useFormValues<DailyForm>(initial)
  const v = form.values
  const def = data.default
  const saved = def?.kind === 'space' ? Object.keys(draftsFrom(def.source)) : []
  // The default is changed when what it comes to is not what the server has (what is held and not sent is no change).
  const defChanged = !sameDefault(v.def, initial.def)
  const changedFields = [...form.changed.filter((k) => k !== 'def'), ...(defChanged ? (['def'] as const) : [])]
  const parts = new Set<Part>(
    changedFields.map((k) => (k === 'own' || k === 'api' ? 'allow' : k === 'languages' ? 'languages' : 'default')),
  )

  const { saving } = useDraftBlock(
    PARTS.filter((p) => parts.has(p)).map(partId),
    () => {
      // What is sent is what is typed now; the default is sent only when it is complete.
      const built = defChanged ? buildDefault(v.def) : null
      const steps = dailyWrites({
        ...(built && 'value' in built ? { default: built.value } : {}),
        ...(changedFields.includes('languages') ? { languages: v.languages } : {}),
        allow: {
          ...(changedFields.includes('own') ? { own: v.own } : {}),
          ...(changedFields.includes('api') ? { api: v.api } : {}),
        },
      })
      const fieldsOf = (ss: typeof steps) =>
        ss.map((s) =>
          'key' in s
            ? s.key === 'daily.languages'
              ? 'languages'
              : s.key === 'daily.default'
                ? 'def'
                : s.key === 'daily.own'
                  ? 'own'
                  : 'api'
            : 'api',
        ) as (keyof DailyForm)[]
      return async () => {
        for (const p of PARTS) store?.setMessage(partId(p), null)
        try {
          if (steps.length > 0) await write.mutateAsync(steps)
        } catch (e) {
          // The steps before the refused one were written: they are the server's now; the others are kept as typed.
          const at = steps.findIndex((s) => 'key' in s && s.key === failedKey(e))
          form.drop(fieldsOf(steps.slice(0, Math.max(at, 0))))
          store?.setMessage(partId(partOfKey(failedKey(e))), { tone: 'error', text: message(e) })
          return false
        }
        form.drop(fieldsOf(steps))
        if (built && 'error' in built) {
          store?.setMessage(partId('default'), { tone: 'error', text: built.error })
          return false
        }
        return true
      }
    },
    form.reset,
  )
  const items = spaces.data?.pages.flatMap((p) => p.items) ?? []

  return (
    <div className="min-w-0 space-y-10" data-slot="daily-settings-form">
      <div className="-mb-6 flex justify-end">
        <HelpPopover>{d.help}</HelpPopover>
      </div>
      <BlockPart id={partId('allow')}>
        <SettingsSection title={d.allowTitle}>
          <BlockError id={partId('allow')} />
          <div data-edits="daily.own daily.api">
            <SettingsRows>
              <SettingsRow
                inline
                title={d.allowOwn}
                help={d.allowOwnHelp}
                controlId="daily-allow-own"
                changed={changedFields.includes('own')}
              >
                <Switch
                  id="daily-allow-own"
                  checked={v.own}
                  disabled={saving}
                  onCheckedChange={(on) => form.set({ own: on })}
                />
              </SettingsRow>
              <SettingsRow
                inline
                title={d.allowApi}
                help={d.allowApiHelp}
                controlId="daily-allow-api"
                changed={changedFields.includes('api')}
              >
                <Switch
                  id="daily-allow-api"
                  checked={v.api}
                  disabled={saving}
                  onCheckedChange={(on) => form.set({ api: on })}
                />
              </SettingsRow>
            </SettingsRows>
          </div>
        </SettingsSection>
      </BlockPart>

      <BlockPart id={partId('languages')}>
        <SettingsSection title={d.languagesTitle} description={d.languagesHelp}>
          <Changed on={changedFields.includes('languages')}>
            <div className="grid gap-3 min-w-0" data-edits="daily.languages">
              <ul className="flex flex-wrap items-center gap-1.5" aria-label={d.languagesTitle}>
                <li className="rounded-full border px-2.5 py-0.5 text-sm text-muted-foreground">{d.allLanguages}</li>
                {v.languages.map((l) => (
                  <li key={l} className="flex items-center gap-1 rounded-full border py-0.5 pr-1 pl-2.5 text-sm">
                    {l}
                    <button
                      type="button"
                      aria-label={d.removeLanguage(l)}
                      title={d.removeLanguage(l)}
                      disabled={saving}
                      onClick={() => form.set({ languages: v.languages.filter((x) => x !== l) })}
                      className="inline-flex size-7 items-center justify-center rounded-full hover:bg-muted sm:size-5"
                    >
                      <X className="size-3" />
                    </button>
                  </li>
                ))}
              </ul>
              <div className="grid gap-1.5">
                <Label htmlFor="daily-lang">
                  {d.languageCode}
                  <RequiredMark />
                </Label>
                <LanguagePicker
                  id="daily-lang"
                  required
                  known={data.knownLanguages}
                  taken={v.languages}
                  disabled={saving}
                  onPick={(tag) => form.set({ languages: [...v.languages, tag] })}
                />
              </div>
            </div>
          </Changed>
          <BlockError id={partId('languages')} />
        </SettingsSection>
      </BlockPart>

      <BlockPart id={partId('default')}>
        <SettingsSection title={d.defaultTitle} description={d.defaultHelp}>
          <Changed on={defChanged}>
            <div className="grid gap-3 min-w-0" data-edits="daily.default">
              <DefaultEditor
                state={v.def}
                onChange={(patch) => form.set({ def: { ...v.def, ...patch } })}
                apis={data.apis}
                providers={data.providers}
                languages={v.languages}
                spaces={items}
                known={data.knownLanguages}
                extraTabs={saved}
                disabled={saving}
              />
            </div>
          </Changed>
          <BlockError id={partId('default')} />
        </SettingsSection>
      </BlockPart>

      {/* The values go first: what an organization may do is said of them. */}
      <LayerRules
        keys={['daily.own', 'daily.api', 'daily.default']}
        after={(key) => {
          const part = partOfKey(key)
          return parts.has(part) ? partId(part) : undefined
        }}
      />
    </div>
  )
}
