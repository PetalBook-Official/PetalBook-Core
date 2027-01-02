// The settings of third-party apps and tokens that this page itself shows, each saved at once: which apps, and, for who
// has no settings tab, how much may be done and for how long (else those are lines of the settings,
// settings/thirdPartyRows.tsx). What the layer above has shut cannot be chosen here.

import { useState, type ReactNode } from 'react'
import { X } from 'lucide-react'
import { usePutSetting } from '@/api/admin'
import { useThirdPartyChanged } from '@/api/thirdParty'
import { ApiError } from '@/api/client'
import type { AccessLevel, ThirdPartyAppEntry, ThirdPartyAppsDoc, ThirdPartyPolicySetting } from '@/api/types'
import { useFocusAfterRemoval } from '@/components/thirdParty/Lists'
import { appName } from '@/components/thirdParty/words'
import { ResponsiveDialog } from '@/components/people/ResponsiveDialog'
import { AddButton, FormDialog } from '@/components/people/FormDialog'
import { SettingsRow, SettingsUnder } from '@/components/settings/SettingsParts'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { ListSearch, ShowAll } from '@/components/ui/long-list'
import { NativeSelect } from '@/components/ui/native-select'
import { Segmented } from '@/components/ui/segmented'
import { ttp } from '@/i18n/thirdParty'
import { t } from '@/i18n'
import { isLocked, useLeavesOutHeld } from '@/lib/siteLimit'
import { HOME_TENANT } from '@/lib/currentTenant'
import { failureText } from '@/lib/failure'
import { fold } from '@/lib/spaceList'
import { useOwnToast } from '@/lib/ownToast'
import { CHECK_LABEL, CHECK_LINE } from '@/lib/listRow'
import { DAYS, LEVELS, openDays, openLevels } from './held'

const words = ttp.admin
const LIST_MAX = 200
const LOCAL = '@local'
// A label of a host: letters, digits, "_" and "-", the last not at either end.
const LABEL = /^(?!-)[a-z0-9_-]{1,63}(?<!-)$/
const NO_APPS: ThirdPartyAppsDoc = { mode: 'any', allow: [], block: [] }

export interface PolicyProps {
  setting: ThirdPartyPolicySetting
  // The organization the page is of; undefined across the site.
  tenant: string | undefined
  may: boolean
}

// What the layer of the page says itself; null where an organization follows the site.
const ownValue = (s: ThirdPartyPolicySetting, tenant: string | undefined) =>
  tenant ? (s.tenant?.value ?? null) : s.site.value

function useSave({ setting, tenant }: PolicyProps) {
  const put = usePutSetting()
  const changed = useThirdPartyChanged()
  const own = useOwnToast()
  return {
    busy: put.isPending,
    // `refused` takes the answer for an app that may not be listed, in place of a note.
    save: async (value: unknown, base?: unknown, refused?: () => void) => {
      try {
        await put.mutateAsync({ tenant, key: setting.key, value, ...(base !== undefined ? { base } : {}) })
        own.success(words.saved)
        return true
      } catch (e) {
        if (refused && e instanceof ApiError && e.code === 'app_not_allowed') {
          refused()
          return false
        }
        const stale = e instanceof ApiError && e.status === 409 && e.code === 'conflict'
        own.error(stale ? words.changedElsewhere : t.fmt.labeled(ttp.failed, failureText(e)))
        return false
      } finally {
        await changed()
      }
    },
  }
}

// What the layer above says of this one, to who is told of it (lib/siteLimit), with the way back to its value.
function Under({ props, limited }: { props: PolicyProps; limited: boolean }) {
  const { setting, tenant, may } = props
  const { save, busy } = useSave(props)
  const leaveOut = useLeavesOutHeld()
  const note =
    !tenant || leaveOut ? '' : setting.reason?.mode === 'lock' ? words.setBySite : limited ? words.limitedBySite : ''
  const own = ownValue(setting, tenant)
  const back = !!tenant && may && setting.editable && own !== null
  if (!note && !back) return null
  return (
    <SettingsUnder>
      {note}
      {back && (
        <button
          type="button"
          disabled={busy}
          className="underline underline-offset-4 touch-hit outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
          onClick={() => void save(null, setting.key === 'thirdParty.apps' ? own : undefined)}
        >
          {words.followSite}
        </button>
      )}
    </SettingsUnder>
  )
}

// How much may be done, and for how long, each saved at once: for whoever has no settings tab to see these lines on
// (the page itself: AccessPanel).
export function LevelRow({ title, ...props }: PolicyProps & { title: string }) {
  const { setting, tenant, may } = props
  const { save, busy } = useSave(props)
  const leaveOut = useLeavesOutHeld()
  const value = setting.effective as AccessLevel
  // A lock says itself by shutting the whole control.
  const open = isLocked(setting) ? LEVELS : openLevels(setting, undefined)
  return (
    <div data-slot={setting.key === 'thirdParty.access' ? 'third-party-level' : 'token-level'}>
      <SettingsRow title={title}>
        <Segmented
          label={title}
          value={value}
          disabled={!may || !setting.editable || busy}
          onChange={(v) => v !== value && void save(v)}
          options={(leaveOut ? openLevels(setting, tenant) : LEVELS).map((l) => ({
            value: l,
            label: ttp.levels[l],
            disabled: !open.includes(l),
          }))}
          className="sm:min-w-72"
        />
      </SettingsRow>
      <Under props={props} limited={open.length < LEVELS.length} />
    </div>
  )
}

export function DaysRow({ title, ...props }: PolicyProps & { title: string }) {
  const { setting, tenant, may } = props
  const { save, busy } = useSave(props)
  const leaveOut = useLeavesOutHeld()
  const value = (setting.effective ?? null) as number | null
  const rule = setting.reason
  const max = rule?.mode === 'tighten' && typeof rule.floor === 'number' ? rule.floor : (rule?.max ?? null)
  const all = [...new Set([...DAYS, ...(value === null ? [] : [value]), ...(max === null ? [] : [max])])].sort(
    (a, b) => a - b,
  )
  // Under a lock the whole control is shut; the default organization has no layer of its own.
  const open = isLocked(setting) || tenant === HOME_TENANT ? [null, ...all] : openDays(setting, tenant)
  const choices = leaveOut ? openDays(setting, tenant).filter((n): n is number => n !== null) : all
  return (
    <div>
      <SettingsRow title={title}>
        <NativeSelect
          aria-label={title}
          value={value === null ? '' : String(value)}
          disabled={!may || !setting.editable || busy}
          onChange={(e) => void save(e.target.value === '' ? null : Number(e.target.value))}
        >
          {(!leaveOut || openDays(setting, tenant).includes(null)) && (
            <option value="" disabled={!open.includes(null)}>
              {words.noLimit}
            </option>
          )}
          {choices.map((n) => (
            <option key={n} value={n} disabled={!open.includes(n)}>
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
  const leaveOut = useLeavesOutHeld()
  const stored = ownValue(setting, tenant) as ThirdPartyAppsDoc | null
  const own = stored ?? NO_APPS
  // Listed where either layer says so: an app has to pass both.
  // A rule of the site for one organization stands in place of its document: the answer says which mode is above.
  const siteMode = setting.limit?.mode ?? (setting.site.value as ThirdPartyAppsDoc | null)?.mode
  const listed = own.mode === 'listed' || siteMode === 'listed'
  const entries = setting.entries ?? []
  const layer = tenant ? 'tenant' : 'site'
  const disabled = !may || !setting.editable || busy
  const write = (next: ThirdPartyAppsDoc, refused?: () => void) => save(next, stored, refused)
  // An organization cannot allow more than a site that allows only its list: that stands chosen, and "all" is shut.
  const siteListed = !!tenant && siteMode === 'listed'
  const mode = siteListed ? 'listed' : own.mode
  // Under a site's list, an allow list of an organization that is not "only listed" counts for nothing: it reads as
  // empty, and the first app added takes its place.
  const ownList = (list: 'allow' | 'block') =>
    list === 'allow' && siteListed && own.mode !== 'listed' ? [] : own[list]
  // What the two layers come to for an app: neither blocks it, and each that has a list lists it.
  const named = (list: 'allow' | 'block', by: ThirdPartyAppEntry['by'], app: string) =>
    entries.some((e) => e.list === list && e.by === by && e.app === app)
  const allows = (app: string) =>
    !named('block', 'site', app) &&
    !named('block', 'tenant', app) &&
    (siteMode !== 'listed' || named('allow', 'site', app)) &&
    (!tenant || own.mode !== 'listed' || own.allow.includes(app))
  // Whether the site lets the app be connected at all.
  const siteLets = (app: string) =>
    !named('block', 'site', app) && (siteMode !== 'listed' || named('allow', 'site', app))
  // One row for an app that both layers list.
  const rowsOf = (list: 'allow' | 'block'): AppRow[] => {
    const rows = new Map<string, AppRow>()
    for (const e of entries.filter((x) => x.list === list)) {
      // Where what the site holds is left out, so are the apps it does not allow, and a list of its own that is not in
      // force.
      if (leaveOut && (!siteLets(e.app) || (e.by === 'site' && list === 'allow' && siteMode !== 'listed'))) continue
      const row = rows.get(e.app) ?? { app: e.app, site: false, mine: false, refused: false }
      if (e.by === 'site') row.site = true
      if (e.by === layer) row.mine = ownList(list).includes(e.app)
      row.refused = list === 'allow' && !allows(e.app)
      rows.set(e.app, row)
    }
    return [...rows.values()]
  }
  // An entry of the organization's counts only while its list does: adding one under a site's list turns it on. Its
  // mode stays as it is when entries are removed, so an empty list opens nothing again.
  const writeList = (list: 'allow' | 'block', apps: string[], adding = false, refused?: () => void) =>
    write(
      { ...own, ...(adding && siteListed && list === 'allow' ? { mode: 'listed' as const } : {}), [list]: apps },
      refused,
    )
  return (
    <div className="grid min-w-0 gap-2" data-slot="third-party-apps">
      <div>
        {/* Under a site that allows only its list there is one mode: no choice to show. */}
        {!(leaveOut && siteListed) && (
          <SettingsRow title={words.allowed}>
            <Segmented
              label={words.allowed}
              value={mode}
              disabled={disabled}
              onChange={(next) => next !== mode && void write({ ...own, mode: next as ThirdPartyAppsDoc['mode'] })}
              options={[
                { value: 'any', label: words.modeAll, disabled: siteListed },
                { value: 'listed', label: words.modeListed },
              ]}
              className="sm:min-w-56"
            />
          </SettingsRow>
        )}
        <Under props={props} limited={siteListed} />
      </div>
      {(['allow', 'block'] as const)
        .filter((list) => list === 'block' || listed)
        .map((list) => (
          <AppEntries
            key={list}
            list={list}
            title={list === 'block' ? words.blockList : leaveOut && siteListed ? words.allowed : words.allowList}
            entries={rowsOf(list)}
            fromSite={!!tenant && !leaveOut}
            refuses={(app) => leaveOut && !siteLets(app)}
            narrows={siteListed && list === 'allow' && own.mode !== 'listed'}
            disabled={disabled}
            may={may && setting.editable}
            own={ownList(list)}
            onRemove={(app) =>
              void writeList(
                list,
                ownList(list).filter((a) => a !== app),
              )
            }
            onAdd={(app, refused) => writeList(list, [...ownList(list), app], true, refused)}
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
      <div className="flex min-w-0 flex-col gap-3 py-1" data-slot="third-party-window">
        <ListSearch value={q} onChange={setQ} label={words.searchApps} />
        {shown.length === 0 && <p className="pb-fade text-sm text-muted-foreground">{ttp.noMatch}</p>}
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
  title,
  refuses,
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
  title: string
  // An app that cannot be listed at all: the window that adds says so.
  refuses: (app: string) => boolean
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
  onAdd: (app: string, refused: () => void) => Promise<boolean>
}) {
  const [adding, setAdding] = useState(false)
  const [all, setAll] = useState(false)
  const id = `third-party-list-${list}`
  const rows = (shown: AppRow[]) =>
    shown.map((e) => {
      const name = appName(e.app)
      return (
        <li key={e.app} className="flex min-h-11 min-w-0 items-center gap-2" data-slot="third-party-entry">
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
      <div className="grid min-w-0 gap-1.5 rounded-lg border px-3 py-2" data-slot={`third-party-${list}`}>
        <div className="flex items-center justify-between gap-2">
          <h4 id={id} className="min-w-0 text-sm font-medium">
            {title}
          </h4>
          {may && (
            <AddButton size="sm" disabled={disabled || own.length >= LIST_MAX} onClick={() => setAdding(true)}>
              {narrows ? words.narrow : words.add}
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
      {entries.length > ON_PAGE && <ShowAll onClick={() => setAll(true)}>{ttp.viewAll(entries.length)}</ShowAll>}
      {all && <AllApps title={title} entries={entries} rows={rows} onClose={() => setAll(false)} />}
      {adding && (
        <AddApp
          title={list === 'allow' ? words.addAllow : words.addBlock}
          description={narrows ? words.narrows : undefined}
          refuses={refuses}
          onAdd={(app, refused) => (own.includes(app) ? Promise.resolve(true) : onAdd(app, refused))}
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
  refuses,
  onAdd,
  onClose,
}: {
  title: string
  description?: string
  refuses: (app: string) => boolean
  onAdd: (app: string, refused: () => void) => Promise<boolean>
  onClose: () => void
}) {
  const [text, setText] = useState('')
  const [local, setLocal] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const submit = async () => {
    const app = local ? LOCAL : hostOf(text)
    if (app === null) return setError(words.badAddress)
    if (refuses(app)) return setError(words.appRefused)
    setBusy(true)
    const done = await onAdd(app, () => setError(words.appRefused))
    setBusy(false)
    if (done) onClose()
  }
  return (
    <FormDialog
      open
      onOpenChange={(open) => !open && onClose()}
      title={title}
      description={description}
      cancel={ttp.cancel}
      submit={words.add}
      busy={busy}
      disabled={!local && text.trim() === ''}
      onSubmit={() => void submit()}
      error={error}
      slot="third-party-add"
    >
      <div className="grid gap-1.5">
        <Label htmlFor="third-party-add-address">{words.address}</Label>
        <Input
          id="third-party-add-address"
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
