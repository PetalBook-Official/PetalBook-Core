// The five settings of AI apps and tokens, each saved at once: how much may be done, which apps, and for how long.
// What the layer above has shut cannot be chosen here.

import { useState, type ReactNode } from 'react'
import { X } from 'lucide-react'
import { usePutSetting } from '@/api/admin'
import { useAIChanged } from '@/api/ai'
import { ApiError } from '@/api/client'
import type { AccessLevel, AIAppEntry, AIAppsDoc, AIPolicySetting } from '@/api/types'
import { useFocusAfterRemoval } from '@/components/ai/Lists'
import { appName } from '@/components/ai/words'
import { ResponsiveDialog } from '@/components/people/ResponsiveDialog'
import { AddButton, FormDialog } from '@/components/people/FormDialog'
import { SettingsRow } from '@/components/settings/SettingsParts'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { ListSearch, ShowAll } from '@/components/ui/long-list'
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
const LOCAL = '@local'
// A label of a host: letters, digits, "_" and "-", the last not at either end.
const LABEL = /^(?!-)[a-z0-9_-]{1,63}(?<!-)$/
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
    // Close under its control, and apart from what comes next.
    <p className="-mt-2 mb-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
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
  // A rule of the site for one organization stands in place of its document: the answer says which mode is above.
  const siteMode = setting.limit?.mode ?? (setting.site.value as AIAppsDoc | null)?.mode
  const listed = own.mode === 'listed' || siteMode === 'listed'
  const entries = setting.entries ?? []
  const layer = tenant ? 'tenant' : 'site'
  const disabled = !may || !setting.editable || busy
  const write = (next: AIAppsDoc) => save(next, stored)
  // An organization cannot allow more than a site that allows only its list: that stands chosen, and "all" is shut.
  const siteListed = !!tenant && siteMode === 'listed'
  const mode = siteListed ? 'listed' : own.mode
  // What the two layers come to for an app: neither blocks it, and each that has a list lists it.
  const named = (list: 'allow' | 'block', by: AIAppEntry['by'], app: string) =>
    entries.some((e) => e.list === list && e.by === by && e.app === app)
  const allows = (app: string) =>
    !named('block', 'site', app) &&
    !named('block', 'tenant', app) &&
    (siteMode !== 'listed' || named('allow', 'site', app)) &&
    (!tenant || own.mode !== 'listed' || own.allow.includes(app))
  // One row for an app that both layers list.
  const rowsOf = (list: 'allow' | 'block'): AppRow[] => {
    const rows = new Map<string, AppRow>()
    for (const e of entries.filter((x) => x.list === list)) {
      const row = rows.get(e.app) ?? { app: e.app, site: false, mine: false, refused: false }
      if (e.by === 'site') row.site = true
      if (e.by === layer) row.mine = true
      row.refused = list === 'allow' && !allows(e.app)
      rows.set(e.app, row)
    }
    return [...rows.values()]
  }
  // An entry of the organization's counts only while its list does: adding one under a site's list turns it on. Its
  // mode stays as it is when entries are removed, so an empty list opens nothing again.
  const writeList = (list: 'allow' | 'block', apps: string[], adding = false) =>
    write({ ...own, ...(adding && siteListed && list === 'allow' ? { mode: 'listed' as const } : {}), [list]: apps })
  return (
    <div className="grid min-w-0 gap-2" data-slot="ai-apps">
      <div>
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
      </div>
      {(['allow', 'block'] as const)
        .filter((list) => list === 'block' || listed)
        .map((list) => (
          <AppEntries
            key={list}
            list={list}
            entries={rowsOf(list)}
            fromSite={!!tenant}
            narrows={siteListed && list === 'allow' && own.mode !== 'listed'}
            disabled={disabled}
            may={may && setting.editable}
            own={own[list]}
            onRemove={(app) =>
              void writeList(
                list,
                own[list].filter((a) => a !== app),
              )
            }
            onAdd={(app) => writeList(list, [...own[list], app], true)}
          />
        ))}
    </div>
  )
}

// An app of a list: whether the site lists it, whether the page's own layer does, and whether it is refused all the same.
interface AppRow {
  app: string
  site: boolean
  mine: boolean
  refused: boolean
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
  entries: AppRow[]
  rows: (shown: AppRow[]) => ReactNode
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
          className="grid min-w-0 auto-rows-fr grid-cols-[minmax(0,1fr)] rounded-md outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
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
  fromSite,
  narrows,
  may,
  disabled,
  onRemove,
  onAdd,
}: {
  list: 'allow' | 'block'
  entries: AppRow[]
  // What the layer of the page lists itself.
  own: string[]
  // The page is an organization's: the site's entries say whose they are.
  fromSite: boolean
  // Adding the first entry shuts the other apps the site lists: the window that adds says so.
  narrows: boolean
  may: boolean
  disabled: boolean
  onRemove: (app: string) => void
  onAdd: (app: string) => Promise<boolean>
}) {
  const [adding, setAdding] = useState(false)
  const [all, setAll] = useState(false)
  const title = list === 'allow' ? words.allowList : words.blockList
  const id = `ai-list-${list}`
  const rows = (shown: AppRow[]) =>
    shown.map((e) => {
      const name = appName(e.app)
      return (
        <li key={e.app} className="flex min-h-11 min-w-0 items-center gap-2" data-slot="ai-entry">
          <span className="min-w-0 truncate py-1 text-sm" title={name}>
            {name}
          </span>
          {e.refused && (
            <Badge variant="secondary" className="shrink-0">
              {words.notAllowed}
            </Badge>
          )}
          <span className="flex-1" />
          {fromSite && e.site && <span className="shrink-0 text-xs text-muted-foreground">{words.setBySite}</span>}
          {e.mine && may && (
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
        {/* A list that lets nothing through says so, whatever rows it has. */}
        {list === 'allow' && entries.every((e) => e.refused) && (
          <p className="text-xs text-muted-foreground">{words.noneAllowed}</p>
        )}
        {list === 'block' && entries.length === 0 && (
          <p className="text-xs text-muted-foreground">{words.noneBlocked}</p>
        )}
        {entries.length > 0 && (
          <ul aria-labelledby={id} className="grid min-w-0 auto-rows-fr grid-cols-[minmax(0,1fr)]">
            {rows(entries.slice(0, ON_PAGE))}
          </ul>
        )}
      </div>
      {entries.length > ON_PAGE && <ShowAll onClick={() => setAll(true)}>{tai.viewAll(entries.length)}</ShowAll>}
      {all && <AllApps title={title} entries={entries} rows={rows} onClose={() => setAll(false)} />}
      {adding && (
        <AddApp
          title={list === 'allow' ? words.addAllow : words.addBlock}
          description={narrows ? words.narrows : undefined}
          onAdd={(app) => (own.includes(app) ? Promise.resolve(true) : onAdd(app))}
          onClose={() => setAdding(false)}
        />
      )}
    </div>
  )
}

// The host of what was typed or pasted, by the names the server takes (NormalizeApp): a whole address gives its host,
// every name of the person's own device is "@local", and null is what names no host.
export function hostOf(typed: string): string | null {
  const text = typed.trim()
  if (text === LOCAL) return LOCAL
  if (!text || text.startsWith('@') || /\s/.test(text)) return null
  try {
    const url = new URL(text.includes('://') ? text : `https://${text}`)
    if (url.username || url.password || url.port === '0') return null
    const name = url.hostname.replace(/\.$/, '')
    if (name.startsWith('['))
      return /^\[(::1?|::ffff:7f[0-9a-f]{2}:[0-9a-f]{1,4}|::ffff:0:0)\]$/.test(name) ? LOCAL : url.host
    if (name.length > 253 || !name.split('.').every((label) => LABEL.test(label))) return null
    if (/(^|\.)localhost$/.test(name) || /^127(\.\d+){3}$/.test(name) || name === '0.0.0.0') return LOCAL
    return url.port ? `${name}:${url.port}` : name
  } catch {
    return null
  }
}

function AddApp({
  title,
  description,
  onAdd,
  onClose,
}: {
  title: string
  description?: string
  onAdd: (app: string) => Promise<boolean>
  onClose: () => void
}) {
  const [text, setText] = useState('')
  const [local, setLocal] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const submit = async () => {
    const app = local ? LOCAL : hostOf(text)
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
      description={description}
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
