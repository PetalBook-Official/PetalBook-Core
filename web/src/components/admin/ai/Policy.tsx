// The five settings of AI apps and tokens, each saved at once: how much may be done, which apps, and for how long.
// What the layer above has shut cannot be chosen here.

import { useState, type ReactNode } from 'react'
import { X } from 'lucide-react'
import { usePutSetting } from '@/api/admin'
import { useAIChanged } from '@/api/ai'
import { ApiError } from '@/api/client'
import type { AccessLevel, AIAppEntry, AIAppsDoc, AIPolicySetting } from '@/api/types'
import { useFocusAfterRemoval, ViewAll } from '@/components/ai/Lists'
import { appName } from '@/components/ai/words'
import { ResponsiveDialog } from '@/components/people/ResponsiveDialog'
import { AddButton, FormDialog } from '@/components/people/FormDialog'
import { SettingsRow } from '@/components/settings/SettingsParts'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { ListSearch } from '@/components/ui/long-list'
import { NativeSelect } from '@/components/ui/native-select'
import { Segmented } from '@/components/ui/segmented'
import { tai } from '@/i18n/aiApps'
import { t } from '@/i18n'
import { failureText } from '@/lib/failure'
import { fold } from '@/lib/spaceList'
import { useOwnToast } from '@/lib/ownToast'
import { CHECK_LABEL, CHECK_LINE } from '@/lib/listRow'

const words = tai.admin
const LEVELS: AccessLevel[] = ['off', 'read', 'write']
const DAYS = [30, 90, 180, 365]
const LIST_MAX = 200
const NO_APPS: AIAppsDoc = { mode: 'any', allow: [], block: [] }

export interface PolicyProps {
  setting: AIPolicySetting
  // The organization the page is of; undefined across the site.
  tenant: string | undefined
  may: boolean
}

// What the layer of the page says itself; null where an organization follows the site.
const ownValue = (s: AIPolicySetting, tenant: string | undefined) => (tenant ? (s.tenant?.value ?? null) : s.site.value)

function useSave({ setting, tenant }: PolicyProps) {
  const put = usePutSetting()
  const changed = useAIChanged()
  const own = useOwnToast()
  return {
    busy: put.isPending,
    save: async (value: unknown, base?: unknown) => {
      try {
        await put.mutateAsync({ tenant, key: setting.key, value, ...(base !== undefined ? { base } : {}) })
        own.success(words.saved)
        return true
      } catch (e) {
        const stale = e instanceof ApiError && e.status === 409 && e.code === 'conflict'
        own.error(stale ? words.changedElsewhere : t.fmt.labeled(tai.failed, failureText(e)))
        return false
      } finally {
        await changed()
      }
    },
  }
}

// What the layer above says of this one, with the way back to its value.
function Under({ props, limited }: { props: PolicyProps; limited: boolean }) {
  const { setting, tenant, may } = props
  const { save, busy } = useSave(props)
  const note = !tenant ? '' : setting.reason?.mode === 'lock' ? words.setBySite : limited ? words.limitedBySite : ''
  const own = ownValue(setting, tenant)
  const back = !!tenant && may && setting.editable && own !== null
  if (!note && !back) return null
  return (
    <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
      {note}
      {back && (
        <button
          type="button"
          disabled={busy}
          className="underline underline-offset-4 touch-hit outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
          onClick={() => void save(null, setting.key === 'ai.apps' ? own : undefined)}
        >
          {words.followSite}
        </button>
      )}
    </p>
  )
}

export function LevelRow({ title, ...props }: PolicyProps & { title: string }) {
  const { setting, may } = props
  const { save, busy } = useSave(props)
  const value = setting.effective as AccessLevel
  const rule = setting.reason
  const max = rule?.mode === 'tighten' && rule.floor !== undefined ? (rule.floor as AccessLevel) : 'write'
  const open = (l: AccessLevel) =>
    LEVELS.indexOf(l) <= LEVELS.indexOf(max) && (!rule?.options || rule.options.includes(l))
  return (
    <div data-slot={setting.key === 'ai.access' ? 'ai-level' : 'token-level'}>
      <SettingsRow title={title}>
        <Segmented
          label={title}
          value={value}
          disabled={!may || !setting.editable || busy}
          onChange={(v) => v !== value && void save(v)}
          options={LEVELS.map((l) => ({ value: l, label: tai.levels[l], disabled: !open(l) }))}
          className="sm:min-w-72"
        />
      </SettingsRow>
      <Under props={props} limited={!LEVELS.every(open)} />
    </div>
  )
}

export function DaysRow({ title, ...props }: PolicyProps & { title: string }) {
  const { setting, may } = props
  const { save, busy } = useSave(props)
  const value = (setting.effective ?? null) as number | null
  const rule = setting.reason
  const max = rule?.mode === 'tighten' && typeof rule.floor === 'number' ? rule.floor : null
  const choices = [...new Set([...DAYS, ...(value === null ? [] : [value]), ...(max === null ? [] : [max])])].sort(
    (a, b) => a - b,
  )
  return (
    <div>
      <SettingsRow title={title}>
        <NativeSelect
          aria-label={title}
          value={value === null ? '' : String(value)}
          disabled={!may || !setting.editable || busy}
          onChange={(e) => void save(e.target.value === '' ? null : Number(e.target.value))}
        >
          <option value="" disabled={max !== null}>
            {words.noLimit}
          </option>
          {choices.map((n) => (
            <option key={n} value={n} disabled={max !== null && n > max}>
              {words.days(n)}
            </option>
          ))}
        </NativeSelect>
      </SettingsRow>
      {/* An organization's own empty value follows the site's: the way back is only for a value it set. */}
      <Under props={props} limited={max !== null} />
    </div>
  )
}

export function AppsRows(props: PolicyProps) {
  const { setting, tenant, may } = props
  const { save, busy } = useSave(props)
  const stored = ownValue(setting, tenant) as AIAppsDoc | null
  const own = stored ?? NO_APPS
  // Listed where either layer says so: an app has to pass both.
  const siteMode = (setting.site.value as AIAppsDoc | null)?.mode
  const listed = own.mode === 'listed' || siteMode === 'listed'
  const entries = setting.entries ?? []
  const layer = tenant ? 'tenant' : 'site'
  const disabled = !may || !setting.editable || busy
  const write = (next: AIAppsDoc) => save(next, stored)
  // Under a site that allows only its list, an organization's own list counts while it has entries: the two are read
  // together, so its mode goes with the list.
  const writeList = (list: 'allow' | 'block', apps: string[]) =>
    write({
      ...own,
      ...(siteListed && list === 'allow' ? { mode: apps.length > 0 ? 'listed' : 'any' } : {}),
      [list]: apps,
    })
  // An organization cannot allow more than a site that allows only its list: that stands chosen, and "all" is shut.
  const siteListed = !!tenant && siteMode === 'listed'
  const mode = siteListed ? 'listed' : own.mode
  return (
    <div className="grid min-w-0 gap-2" data-slot="ai-apps">
      <SettingsRow title={words.allowed}>
        <Segmented
          label={words.allowed}
          value={mode}
          disabled={disabled}
          onChange={(next) => next !== mode && void write({ ...own, mode: next as AIAppsDoc['mode'] })}
          options={[
            { value: 'any', label: words.modeAll, disabled: siteListed },
            { value: 'listed', label: words.modeListed },
          ]}
          className="sm:min-w-56"
        />
      </SettingsRow>
      <Under props={props} limited={siteListed} />
      {(['allow', 'block'] as const)
        .filter((list) => list === 'block' || listed)
        .map((list) => (
          <AppEntries
            key={list}
            list={list}
            entries={entries.filter((e) => e.list === list)}
            layer={layer}
            disabled={disabled}
            may={may && setting.editable}
            own={own[list]}
            onRemove={(app) =>
              void writeList(
                list,
                own[list].filter((a) => a !== app),
              )
            }
            onAdd={(app) => writeList(list, [...own[list], app])}
          />
        ))}
    </div>
  )
}

// How many of a list's apps stand on the page.
const ON_PAGE = 3

// The whole list, with the search. It comes in one answer with the setting.
function AllApps({
  title,
  entries,
  rows,
  onClose,
}: {
  title: string
  entries: AIAppEntry[]
  rows: (shown: AIAppEntry[]) => ReactNode
  onClose: () => void
}) {
  const [q, setQ] = useState('')
  const found = fold(q.trim())
  const shown = entries.filter((e) => [appName(e.app), e.app].some((x) => fold(x).includes(found)))
  const { box, atRef } = useFocusAfterRemoval(entries.length)
  return (
    <ResponsiveDialog open onOpenChange={(open) => !open && onClose()} title={title}>
      <div className="flex min-w-0 flex-col gap-3 py-1" data-slot="ai-window">
        <ListSearch value={q} onChange={setQ} label={words.searchApps} />
        {shown.length === 0 && <p className="pb-fade text-sm text-muted-foreground">{tai.noMatch}</p>}
        <ul
          ref={box}
          tabIndex={-1}
          aria-label={title}
          className="min-w-0 divide-y divide-border/60 rounded-md outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
          onFocus={(e) => {
            const row = (e.target as HTMLElement).closest('li')
            if (row) atRef.current = [...e.currentTarget.children].indexOf(row)
          }}
        >
          {rows(shown)}
        </ul>
      </div>
    </ResponsiveDialog>
  )
}

function AppEntries({
  list,
  entries,
  own,
  layer,
  may,
  disabled,
  onRemove,
  onAdd,
}: {
  list: 'allow' | 'block'
  entries: AIAppEntry[]
  // What the layer of the page lists itself.
  own: string[]
  layer: 'site' | 'tenant'
  may: boolean
  disabled: boolean
  onRemove: (app: string) => void
  onAdd: (app: string) => Promise<boolean>
}) {
  const [adding, setAdding] = useState(false)
  const [all, setAll] = useState(false)
  const title = list === 'allow' ? words.allowList : words.blockList
  const id = `ai-list-${list}`
  const rows = (shown: AIAppEntry[]) =>
    shown.map((e) => {
      const name = appName(e.app)
      const mine = e.by === layer
      return (
        <li key={`${e.by}:${e.app}`} className="flex min-h-11 min-w-0 items-center gap-2" data-slot="ai-entry">
          <span className="min-w-0 flex-1 py-1 text-sm break-words">{name}</span>
          {!mine && <span className="shrink-0 text-xs text-muted-foreground">{words.setBySite}</span>}
          {mine && may && (
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              className="touch-hit"
              disabled={disabled}
              aria-label={words.remove(name)}
              onClick={() => onRemove(e.app)}
            >
              <X aria-hidden="true" />
            </Button>
          )}
        </li>
      )
    })
  return (
    <div className="grid min-w-0 gap-2">
      <div className="grid min-w-0 gap-1.5 rounded-lg border px-3 py-2" data-slot={`ai-${list}`}>
        <div className="flex items-center justify-between gap-2">
          <h4 id={id} className="min-w-0 text-sm font-medium">
            {title}
          </h4>
          {may && (
            <AddButton size="sm" disabled={disabled || own.length >= LIST_MAX} onClick={() => setAdding(true)}>
              {words.add}
            </AddButton>
          )}
        </div>
        {entries.length === 0 ? (
          <p className="text-xs text-muted-foreground">{list === 'allow' ? words.noneAllowed : words.noneBlocked}</p>
        ) : (
          <ul aria-labelledby={id} className="min-w-0">
            {rows(entries.slice(0, ON_PAGE))}
          </ul>
        )}
      </div>
      {entries.length > ON_PAGE && <ViewAll total={entries.length} onClick={() => setAll(true)} />}
      {all && <AllApps title={title} entries={entries} rows={rows} onClose={() => setAll(false)} />}
      {adding && (
        <AddApp
          title={list === 'allow' ? words.addAllow : words.addBlock}
          onAdd={(app) => (own.includes(app) ? Promise.resolve(true) : onAdd(app))}
          onClose={() => setAdding(false)}
        />
      )}
    </div>
  )
}

// The host of what was typed or pasted, as the list keeps it; null for what is no address.
export function hostOf(typed: string): string | null {
  const text = typed.trim()
  if (!text || /\s/.test(text)) return null
  try {
    const url = new URL(text.includes('://') ? text : `https://${text}`)
    if (url.username || url.password || !/^(\[[0-9a-f:]+\]|[a-z0-9-]+(\.[a-z0-9-]+)+)$/.test(url.hostname)) return null
    return url.host
  } catch {
    return null
  }
}

function AddApp({
  title,
  onAdd,
  onClose,
}: {
  title: string
  onAdd: (app: string) => Promise<boolean>
  onClose: () => void
}) {
  const [text, setText] = useState('')
  const [local, setLocal] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const submit = async () => {
    const app = local ? '@local' : hostOf(text)
    if (app === null) return setError(words.badAddress)
    setBusy(true)
    const done = await onAdd(app)
    setBusy(false)
    if (done) onClose()
  }
  return (
    <FormDialog
      open
      onOpenChange={(open) => !open && onClose()}
      title={title}
      cancel={tai.cancel}
      submit={words.add}
      busy={busy}
      disabled={!local && text.trim() === ''}
      onSubmit={() => void submit()}
      error={error}
      slot="ai-add"
    >
      <div className="grid gap-1.5">
        <Label htmlFor="ai-add-address">{words.address}</Label>
        <Input
          id="ai-add-address"
          type="text"
          inputMode="url"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          autoFocus
          disabled={local}
          value={local ? '' : text}
          onChange={(e) => {
            setText(e.target.value)
            setError('')
          }}
        />
        <p className="text-xs text-muted-foreground">{words.addressExample}</p>
      </div>
      <label className={`${CHECK_LABEL} gap-2 text-sm`}>
        <Checkbox
          className={CHECK_LINE}
          checked={local}
          onChange={(e) => {
            setLocal(e.target.checked)
            setError('')
          }}
        />
        <span className="min-w-0">{words.local}</span>
      </label>
    </FormDialog>
  )
}
