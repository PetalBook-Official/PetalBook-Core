// The daily text's two settings whose values are not a switch or a number: the languages, a line that opens their
// picker, and the server's default, a line that opens its editor. Both are lines of the site's daily text tab.

import { useEffect, type ReactNode } from 'react'
import { useAdminDaily, useAdminSpaces, usePutSetting } from '@/api/admin'
import type { DailyDefault, SettingLower, SiteSetting } from '@/api/types'
import { ErrorState } from '@/components/common'
import { SectionSkeleton } from '@/components/skeletons'
import { t } from '@/i18n'
import { tt } from '@/i18n/tenants'
import { chunk } from '@/lib/chunk'
import { draftsFrom } from '@/lib/dailySettings'
import { buildDefault, sameDefault, stateOfDefault, type DefaultState } from '../daily/defaultState'
import { d } from '../daily/words'
import { levelLabel, Part, RuleEditor, SettingLine, type RowExtra } from '../SettingsPanel'
import { settingError, useDraftBlock, useRowEdit, useSettingsDraft } from './draft'

const ts = tt.settings

const DailyLanguages = chunk<{ value: string[]; disabled: boolean; onChange: (v: string[]) => void }>(() =>
  import('../daily/DailyLanguages').then((m) => ({ default: m.DailyLanguages })),
)
const DefaultEditor = chunk<Parameters<typeof import('../daily/DefaultEditor').DefaultEditor>[0]>(() =>
  import('../daily/DefaultEditor').then((m) => ({ default: m.DefaultEditor })),
)

const LANGUAGES = 'daily.languages'
const list = (v: unknown): string[] => (Array.isArray(v) ? (v as string[]) : [])

// A default in the words of its kind (the site's line and an organization's).
export const dailyDefaultWords = (v: unknown): string =>
  d.defaultKinds[stateOfDefault((v ?? null) as DailyDefault).kind]

// What the languages' line adds to a plain one.
export function dailyLanguagesRow(key: string): RowExtra | undefined {
  if (key !== LANGUAGES) return undefined
  return {
    help: d.languagesHelp,
    words: (v) => (list(v).length === 0 ? d.allLanguages : list(v).join(t.files.types.sep)),
    editor: (v, write, disabled) => <DailyLanguages value={list(v)} disabled={disabled} onChange={write} />,
  }
}

// The default holds more than its value while it is edited (the choices of every kind), so its line is its own.
export function DailyDefaultLine({ s }: { s: SiteSetting }) {
  const id = `site:${s.key}`
  const { edit, update, message, clear } = useRowEdit<{ def?: DefaultState; lower?: SettingLower }>(id)
  const languagesEdit = useRowEdit<{ value?: unknown }>(`site:${LANGUAGES}`).edit
  const draft = useSettingsDraft()
  const daily = useAdminDaily()
  const spaces = useAdminSpaces('')
  const stored = (s.site.value ?? null) as DailyDefault
  const initial = stateOfDefault(stored)
  const def = edit.def ?? initial
  const lower = edit.lower ?? s.site.lower
  // The default is changed when what it comes to is not what the server has (what is held and not sent is no change).
  const defChanged = edit.def !== undefined && !sameDefault(def, initial)
  const lowerChanged = JSON.stringify(lower) !== JSON.stringify(s.site.lower)
  const dirty = defChanged || lowerChanged
  const serverNow = JSON.stringify(s.site)
  useEffect(() => {
    update((e) => {
      const next = { ...e }
      if (next.def && JSON.stringify(buildDefault(next.def)) === JSON.stringify(buildDefault(initial))) delete next.def
      if (next.lower && JSON.stringify(next.lower) === JSON.stringify(s.site.lower)) delete next.lower
      return next
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [serverNow])
  const put = usePutSetting()
  const { saving } = useDraftBlock(
    dirty ? [id] : [],
    () => {
      // What is sent is what is typed now; the default is sent only when it is complete.
      const built = defChanged ? buildDefault(def) : null
      const change = {
        key: s.key,
        ...(built && 'value' in built ? { value: built.value } : {}),
        ...(lowerChanged ? { lower } : {}),
      }
      return async () => {
        if ('value' in change || 'lower' in change) {
          try {
            await put.mutateAsync(change)
          } catch (e) {
            draft?.store.setMessage(id, { tone: 'error', text: settingError(e, s.key) })
            return false
          }
          update(({ def }) => (built && 'error' in built ? { def } : {}))
        }
        if (built && 'error' in built) {
          draft?.store.setMessage(id, { tone: 'error', text: built.error })
          return false
        }
        draft?.store.setMessage(id, { tone: 'info', text: ts.saved })
        return true
      }
    },
    () => clear(),
  )
  const name = ts.names[s.key] ?? s.key
  let editor: ReactNode
  if (daily.isPending) editor = <SectionSkeleton />
  else if (daily.isError)
    editor = (
      <ErrorState
        error={daily.error}
        message={t.fmt.labeled(d.loadFailed, daily.error.message)}
        onRetry={() => void daily.refetch()}
      />
    )
  else {
    const data = daily.data
    editor = (
      <div className="grid min-w-0 gap-3" data-edits="daily.default">
        <DefaultEditor
          waiting={<SectionSkeleton />}
          state={def}
          onChange={(patch) => update((e) => ({ ...e, def: { ...(e.def ?? initial), ...patch } }))}
          apis={data.apis}
          providers={data.providers}
          languages={list(languagesEdit.value ?? data.languages)}
          spaces={spaces.data?.pages.flatMap((p) => p.items) ?? []}
          known={data.knownLanguages}
          extraTabs={stored?.kind === 'space' ? Object.keys(draftsFrom(stored.source)) : []}
          disabled={saving}
        />
      </div>
    )
  }
  return (
    <SettingLine
      soft
      rowId={id}
      settingKey={s.key}
      name={name}
      changed={dirty}
      undoDisabled={saving}
      onUndo={() => clear()}
      value={d.defaultKinds[def.kind]}
      help={d.defaultHelp}
      message={message}
    >
      <Part>{editor}</Part>
      <Part label={levelLabel(s, false)}>
        <RuleEditor
          settingKey={s.key}
          kind={s.kind}
          lower={lower}
          disabled={saving}
          label={`${name}: ${levelLabel(s, false)}`}
          strictness={s.strictness}
          onChange={(l) => update((e) => ({ ...e, lower: l }))}
        />
      </Part>
    </SettingLine>
  )
}
