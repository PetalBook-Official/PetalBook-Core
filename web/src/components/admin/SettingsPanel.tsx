import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { Link, useSearchParams } from 'react-router'
import { Lock, PencilLine, RotateCcw, Save, ShieldAlert, ShieldCheck } from 'lucide-react'
import { useSession } from '@/api/hooks'
import { useAcrossSite, useScope } from './TenantScope'
import { useAssetsChoices } from './assetsChoices'
import {
  usePutSetting,
  useSiteSettings,
  useTenancy,
  useTenant,
  useTenants,
  useTenantSettings,
  useTermsCounts,
  type TermsLayerAsk,
} from '@/api/admin'
import type { SettingKind, SettingLower, SiteSetting, Strictness, TenantSetting } from '@/api/types'
import { FormMessage } from '@/components/auth/Field'
import { ErrorState, PageFallback } from '@/components/common'
import { SettingsSection } from '@/components/settings/SettingsParts'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { HelpPopover } from '@/components/ui/list-toolbar'
import { NativeSelect } from '@/components/ui/native-select'
import { Segmented } from '@/components/ui/segmented'
import { Switch } from '@/components/ui/switch'
import { Textarea } from '@/components/ui/textarea'
import { tt } from '@/i18n/tenants'
import { TenantLogo } from './TenantLogo'
import { SecretsSection } from './SecretsSection'
import { needsCapabilityConfirm, useCapabilityConfirm } from './CapabilityConfirm'
import { isLooser } from '@/api/strictness'
import { CAPTCHA_TENANT_FORMS, CaptchaContextsEditor } from './CaptchaContextsEditor'
import {
  settingError,
  SettingsDraft,
  useDraftRow,
  useRowEdit,
  useSettingsDraft,
  type RowMessage,
  type RowResult,
} from './settings/draft'
import { ownTenantOf } from '@/lib/access'
import { categoryOf, categoryRank } from './settings/categories'
import { REVEAL } from './settings/reveal'

const ts = tt.settings

export { settingError }

// A switch is 20px tall; on a phone or tablet its touch area is stretched to 40px without moving anything.
const HIT = "after:absolute after:inset-x-0 after:-inset-y-2.5 after:content-[''] lg:after:hidden"

const nameOf = (key: string) => ts.names[key] ?? key

// A list that holds some of a few fixed entries is a row of boxes, not a text area.
const LIST_ENTRIES: Record<string, string[]> = { 'signin.passkeyRoles': ['admin', 'member', 'viewer'] }
// A document with an editor of its own on this page (the others are edited where they belong).
const DOC_EDITORS = new Set(['captcha.contexts'])

// What a tenant's own layer writes of a value: for the captcha, only the forms an organisation may ask (the invitation
// and the setup are the site's, and the server refuses them).
function forTenant(key: string, value: unknown): unknown {
  if (key !== 'captcha.contexts' || !value || typeof value !== 'object') return value
  const doc = value as Record<string, unknown>
  return Object.fromEntries(CAPTCHA_TENANT_FORMS.filter((f) => doc[f] !== undefined).map((f) => [f, doc[f]]))
}

// Settings with a page of their own (the welcome pages' space is picked there, not typed as an id).
const OWN_PAGE = new Set(['welcome.space'])

// The most characters of a rule's note.
export const NOTE_MAX = 200

// What a lock or a restriction of the layer above says, as a sentence with its icon (never the colour alone). A lock
// names the value it holds when the key has one; a minimum and a restriction say what they ask.
function AboveRule({ lower, kind, what }: { lower: SettingLower; kind: string; what?: string }) {
  if (lower.mode === 'allow') return null
  let Icon = ShieldAlert
  let text: string
  if (lower.mode === 'lock') {
    Icon = Lock
    text = what === undefined || what === '' ? ts.lockedBy.site : ts.lockedValue(what)
  } else if (lower.mode === 'tighten') {
    Icon = ShieldCheck
    text = ts.tightenedBy
  } else {
    const limit =
      kind === 'limit' && lower.max !== undefined
        ? ts.atMost(lower.max)
        : kind === 'boolean'
          ? ts.onlyOff
          : (lower.options ?? []).join(', ')
    text = ts.restrictedBy(limit)
  }
  return (
    <p
      className="flex items-start gap-1.5 text-xs font-medium text-info-text"
      data-slot="above-rule"
      data-mode={lower.mode}
    >
      <Icon className="mt-px size-3.5 shrink-0" aria-hidden="true" />
      <span className="min-w-0 [overflow-wrap:anywhere]">{text}</span>
    </p>
  )
}

// The longest terms version the server takes.
const VERSION_MAX = 40
const TERMS_VERSION = 'legal.version'
// The numbers a limit takes where the contract states a range (docs/api.md, "Administrators' views of people").
const RANGES: Record<string, [number, number]> = { 'audit.retentionDays': [0, 3650] }

// Beside the terms version: who has agreed to the version in force at this layer, and, when the value is being changed
// to a new one, whether to tell everyone by email (sent as `notify` with the change). `ask` says which layer's.
function TermsExtras({
  ask,
  changing,
  notify,
  disabled,
  onNotify,
}: {
  ask: TermsLayerAsk
  changing: boolean
  notify: boolean
  disabled: boolean
  onNotify: (v: boolean) => void
}) {
  const counts = useTermsCounts(ask)
  const id = useId()
  return (
    <div className="grid gap-2">
      {changing && (
        <div className="grid gap-1" data-slot="terms-notify">
          <label className="flex min-h-6 items-center gap-2 text-sm pointer-coarse:min-h-11" htmlFor={id}>
            <input
              id={id}
              type="checkbox"
              className="size-4 shrink-0 accent-[var(--color-primary)]"
              checked={notify}
              disabled={disabled}
              onChange={(e) => onNotify(e.target.checked)}
            />
            {ts.termsNotify}
          </label>
          <p className="text-xs text-muted-foreground">{ts.termsNotifyHelp}</p>
        </div>
      )}
      {counts.data && counts.data.version !== '' && (
        <p className="text-xs text-muted-foreground" data-slot="terms-counts">
          {ts.termsCounts(counts.data.version, counts.data.accepted, counts.data.pending)}
        </p>
      )}
    </div>
  )
}

// The value of one layer. `null` is "follows the layer above" (tenant layer only).
function ValueEditor({
  kind,
  value,
  disabled,
  label,
  choices,
  words,
  entries,
  looser,
  floor,
  strictness,
  maxLength,
  range,
  onChange,
}: {
  kind: string
  value: unknown
  disabled: boolean
  label: string
  choices?: string[]
  words?: Record<string, string>
  // The entries a list may hold, when it is one of a few.
  entries?: string[]
  // Under a minimum from the site (tighten): whether a value would be looser than it, so that the control can grey
  // out what the server would refuse; floor and strictness bound a number.
  looser?: (v: unknown) => boolean
  floor?: unknown
  strictness?: Strictness
  // The most characters a text takes.
  maxLength?: number
  // The least and the most a number takes, for the keys whose range the contract states.
  range?: [number, number]
  onChange: (v: unknown) => void
}) {
  switch (kind) {
    case 'choice':
      return (
        <NativeSelect
          className="h-10 w-full lg:h-8"
          aria-label={label}
          disabled={disabled}
          value={typeof value === 'string' ? value : ''}
          onChange={(e) => onChange(e.target.value)}
        >
          {(choices ?? []).map((c) => (
            <option
              key={c}
              value={c}
              disabled={looser?.(c) === true}
              title={looser?.(c) ? ts.looserBlocked : undefined}
            >
              {words?.[c] ?? c}
            </option>
          ))}
        </NativeSelect>
      )
    case 'boolean':
      return (
        <Switch
          className={HIT}
          checked={value === true}
          // The control moves to the other value: greyed out when that one is looser than the minimum.
          disabled={disabled || looser?.(value !== true) === true}
          aria-label={label}
          onCheckedChange={onChange}
        />
      )
    case 'limit':
      return (
        <Input
          type="number"
          inputMode="numeric"
          className="h-10 w-full lg:h-8"
          aria-label={label}
          disabled={disabled}
          {...(range ? { min: range[0], max: range[1] } : {})}
          {...(typeof floor === 'number' && strictness === 'lower' ? { max: floor } : {})}
          {...(typeof floor === 'number' && strictness === 'higher'
            ? { min: Math.max(floor, range?.[0] ?? floor) }
            : {})}
          aria-invalid={looser?.(value) ? true : undefined}
          value={typeof value === 'number' ? String(value) : ''}
          onChange={(e) => onChange(e.target.value === '' ? null : Number(e.target.value))}
        />
      )
    case 'doc':
      return (
        <CaptchaContextsEditor value={value} disabled={disabled} label={label} looser={looser} onChange={onChange} />
      )
    case 'list':
      if (entries) {
        const held = Array.isArray(value) ? (value as string[]) : []
        return (
          <div className="flex flex-wrap gap-x-4 gap-y-1" role="group" aria-label={label}>
            {entries.map((e) => (
              <label key={e} className="flex min-h-10 items-center gap-2 text-sm lg:min-h-0">
                <input
                  type="checkbox"
                  className="size-4"
                  // An entry the minimum holds cannot be dropped.
                  disabled={disabled || (held.includes(e) && looser?.(held.filter((x) => x !== e)) === true)}
                  checked={held.includes(e)}
                  onChange={(ev) => onChange(entries.filter((x) => (x === e ? ev.target.checked : held.includes(x))))}
                />
                {words?.[e] ?? e}
              </label>
            ))}
          </div>
        )
      }
      return (
        <Textarea
          rows={3}
          className="w-full"
          aria-label={label}
          placeholder={ts.listHint}
          disabled={disabled}
          value={Array.isArray(value) ? (value as string[]).join('\n') : ''}
          onChange={(e) =>
            onChange(
              e.target.value
                .split('\n')
                .map((x) => x.trim())
                .filter(Boolean),
            )
          }
        />
      )
    case 'text':
      return (
        <Input
          className="h-10 w-full lg:h-8"
          aria-label={label}
          disabled={disabled}
          maxLength={maxLength}
          value={typeof value === 'string' ? value : ''}
          onChange={(e) => onChange(e.target.value)}
        />
      )
    default:
      return null
  }
}

// What a layer lets the layers below it do: one of a few modes as a segmented control, then the details of the mode
// (a maximum, the values allowed) and its note.
export function RuleEditor({
  kind,
  lower,
  disabled,
  label,
  choices,
  words,
  strictness,
  noteLabel = ts.noteLabel,
  notePlaceholder = ts.notePlaceholder,
  onChange,
}: {
  kind: string
  lower: SettingLower
  disabled: boolean
  label: string
  choices?: string[]
  words?: Record<string, string>
  // What stricter means for the key: with it the rule may be a minimum (tighten).
  strictness?: Strictness
  // The words of the note field, where the caller has its own.
  noteLabel?: string
  notePlaceholder?: string
  onChange: (l: SettingLower) => void
}) {
  const canRestrict = kind === 'boolean' || kind === 'limit' || kind === 'choice'
  // The rule each mode had last, so that moving past a mode (the arrow keys go through every one) loses nothing: the
  // details of a restriction and the note come back with it. The mode it started in starts with the rule it had, so
  // going back to it is the rule as it was.
  const last = useRef<Partial<Record<SettingLower['mode'], SettingLower>>>({ [lower.mode]: lower })
  const set = (to: string) => {
    const mode = to as SettingLower['mode']
    if (mode === lower.mode) return
    last.current[lower.mode] = lower
    const before = last.current[mode]
    // The note goes with the rule through a change of mode; allowing everything has none, so the note comes back from
    // the mode's last rule.
    const note = lower.mode === 'allow' ? before?.note : lower.note
    const keep = note !== undefined ? { note } : {}
    if (mode === 'restrict')
      onChange(
        kind === 'boolean'
          ? { mode: 'restrict', options: [false], ...keep }
          : kind === 'limit'
            ? { mode: 'restrict', max: before?.max ?? lower.max ?? 1, ...keep }
            : {
                mode: 'restrict',
                options: before?.options?.length
                  ? before.options
                  : lower.options?.length
                    ? lower.options
                    : (choices ?? []).slice(0, 1),
                ...keep,
              },
      )
    else onChange({ mode, ...(mode === 'allow' ? {} : keep) })
  }
  const keep = lower.note !== undefined ? { note: lower.note } : {}
  // Without a note the field starts empty; emptying it sends "" so that a stored note is cleared.
  const withNote = (n: string) => onChange({ ...lower, note: n })
  const modes = [
    { value: 'allow', label: ts.modes.allow },
    ...(strictness ? [{ value: 'tighten', label: ts.modes.tighten }] : []),
    ...(canRestrict ? [{ value: 'restrict', label: ts.modes.restrict }] : []),
    { value: 'lock', label: ts.modes.lock },
  ]
  return (
    <div className="grid gap-2">
      <Segmented label={label} value={lower.mode} options={modes} disabled={disabled} onChange={set} />
      {lower.mode === 'restrict' && kind === 'limit' && (
        <div className="flex items-center gap-2">
          <Label className="shrink-0 text-xs text-muted-foreground">{ts.maxLabel}</Label>
          <Input
            type="number"
            className="h-10 w-full lg:h-8"
            aria-label={`${label}: ${ts.maxLabel}`}
            disabled={disabled}
            value={lower.max ?? ''}
            onChange={(e) => onChange({ mode: 'restrict', max: Number(e.target.value), ...keep })}
          />
        </div>
      )}
      {lower.mode === 'restrict' && kind === 'choice' && (
        <div className="grid gap-1" role="group" aria-label={`${label}: ${ts.optionsLabel}`}>
          {(choices ?? []).map((c) => (
            <label key={c} className="flex min-h-10 items-center gap-2 text-xs text-muted-foreground lg:min-h-0">
              <input
                type="checkbox"
                className="size-4"
                disabled={disabled}
                checked={(lower.options ?? []).includes(c)}
                onChange={(e) => {
                  const on = e.target.checked
                  const next = (choices ?? []).filter((x) => (x === c ? on : (lower.options ?? []).includes(x)))
                  if (next.length > 0) onChange({ mode: 'restrict', options: next, ...keep })
                }}
              />
              {words?.[c] ?? c}
            </label>
          ))}
        </div>
      )}
      {lower.mode === 'restrict' && kind === 'boolean' && (
        <span className="text-xs text-muted-foreground">{ts.onlyOff}</span>
      )}
      {lower.mode === 'tighten' && <span className="text-xs text-muted-foreground">{ts.tightenHelp}</span>}
      {lower.mode !== 'allow' && (
        <Input
          className="h-10 w-full lg:h-8"
          aria-label={`${label}: ${noteLabel}`}
          placeholder={notePlaceholder}
          maxLength={NOTE_MAX}
          disabled={disabled}
          value={lower.note ?? ''}
          onChange={(e) => withNote(e.target.value)}
        />
      )}
    </div>
  )
}

// One setting is a row: the name and its words on the left; on the right the value and the rule for the layers below, in
// columns of fixed widths so they line up from row to row. A row narrower than its room puts the right side below the
// left. A changed row has a bar at its left edge and says so in words.
const ROW =
  'relative grid scroll-mt-32 gap-4 px-4 py-4 outline-none transition-colors before:absolute before:inset-y-0 before:left-0 before:w-1 before:bg-transparent hover:bg-muted/30 focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:ring-inset data-[changed]:bg-muted/30 data-[changed]:before:bg-primary @min-[48rem]:grid-cols-[minmax(0,1fr)_34rem] @min-[48rem]:gap-8 lg:scroll-mt-24'
const CONTROLS = 'grid min-w-0 content-start items-start gap-4 @min-[30rem]:grid-cols-[12rem_minmax(0,1fr)]'

function Cell({ label, wide, children }: { label: string; wide?: boolean; children?: ReactNode }) {
  return (
    <div className={`grid min-w-0 content-start gap-1.5 ${wide ? '@min-[30rem]:col-span-2' : ''}`}>
      {label && <span className="text-xs text-muted-foreground">{label}</span>}
      {children}
    </div>
  )
}

// The width of a help that stays as the line under the name (a Chinese character is as wide as two letters); a longer
// one is behind the "?".
const ONE_LINE = 90
export const isLongHelp = (text: string) =>
  [...text].reduce((w, c) => w + (c.charCodeAt(0) >= 0x2e80 ? 2 : 1), 0) > ONE_LINE

// A row's name, its changed marker with the way to undo it, and its help: one short line, or a "?" for a long one.
function RowTitle({
  id,
  name,
  help,
  changed,
  undoDisabled = false,
  onUndo,
  children,
}: {
  id?: string
  name: string
  help?: string
  changed: boolean
  // While the page saves, a row is not undone: its request may already be on its way.
  undoDisabled?: boolean
  onUndo: () => void
  children?: ReactNode
}) {
  const long = help !== undefined && isLongHelp(help)
  return (
    <>
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <span id={id} className="text-sm font-medium">
          {name}
        </span>
        {children}
        {long && (
          <HelpPopover label={ts.helpOf(name)}>
            <p>{help}</p>
          </HelpPopover>
        )}
        {changed && (
          <>
            <span data-slot="changed-mark" className="inline-flex items-center gap-1 text-xs font-medium">
              <PencilLine className="size-3.5" aria-hidden="true" />
              {ts.changed}
            </span>
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              className="size-8 pointer-coarse:size-10"
              aria-label={ts.undo(name)}
              data-slot="undo-row"
              disabled={undoDisabled}
              onClick={onUndo}
            >
              <RotateCcw aria-hidden="true" />
            </Button>
          </>
        )}
      </div>
      {help && !long && <p className="text-xs text-muted-foreground">{help}</p>}
    </>
  )
}

// Where a row stands alone (a page of its own with one setting), it keeps a Save button of its own.
function OwnSave({ busy, dirty, onSave }: { busy: boolean; dirty: boolean; onSave: () => void }) {
  return (
    <div className="flex justify-end @min-[30rem]:col-span-2">
      <Button
        type="button"
        size="sm"
        className="h-10 w-full sm:w-auto lg:h-8"
        disabled={busy || !dirty}
        onClick={onSave}
      >
        <Save aria-hidden="true" />
        {busy ? ts.saving : ts.save}
      </Button>
    </div>
  )
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)
// A rule with no note and one with an empty note are the same rule.
const sameRule = (a: SettingLower | null, b: SettingLower | null) =>
  same(a && { ...a, note: a.note || undefined }, b && { ...b, note: b.note || undefined })

// What a row that stands on its own does when its change is sent: one request, its outcome shown in the row. A refusal
// for want of the confirmation of a feature switched off is not shown: the row asks for it.
function makeSender(put: ReturnType<typeof usePutSetting>, setMessage: (m: RowMessage | null) => void) {
  return async (change: Parameters<typeof put.mutateAsync>[0]): Promise<RowResult> => {
    setMessage(null)
    try {
      const r = await put.mutateAsync(change)
      setMessage({ tone: 'info', text: r.affected ? ts.affected(r.affected) : ts.saved })
      return { status: 'saved', affected: r.affected }
    } catch (e) {
      if (needsCapabilityConfirm(e)) return { status: 'confirm' }
      setMessage({ tone: 'error', text: settingError(e) })
      return { status: 'failed' }
    }
  }
}

// One setting at the site layer: its value and the rule for everything below. Another page may show one with its own
// words (title, help, the label of the value); with lockWhenOff, switching a feature off makes the rule a lock (off for
// every organization) until the administrator picks another rule. Under a SettingsDraft the page saves the row; alone it
// has a Save button.
export function SiteRow({
  s,
  title,
  help,
  label,
  lockWhenOff = false,
}: {
  s: SiteSetting
  title?: string
  help?: string
  label?: string
  lockWhenOff?: boolean
}) {
  const put = usePutSetting()
  const rowId = `site:${s.key}`
  // What is typed, as far as it differs from the server's: the value, the rule, autoLock (the lock is the one switching
  // off proposed), ruleChosen (the administrator picked the rule themselves) and whether to tell a new terms version.
  const { edit, update, message, setMessage, clear } = useRowEdit<{
    value?: unknown
    lower?: SettingLower
    autoLock?: boolean
    ruleChosen?: boolean
    notify?: boolean
  }>(rowId)
  const value = 'value' in edit ? edit.value : s.site.value
  const lower = edit.lower ?? s.site.lower
  const autoLock = edit.autoLock === true
  const ruleChosen = edit.ruleChosen === true
  const notify = edit.notify === true
  // A value or a rule that is the server's again is not kept: the row then follows the server.
  const write = (patch: Partial<typeof edit>) =>
    update((e) => {
      const next = { ...e, ...patch }
      if ('value' in next && same(next.value, s.site.value)) delete next.value
      if (next.lower === undefined || sameRule(next.lower, s.site.lower)) delete next.lower
      return next
    })
  // A change the server has come to (another administrator saved the same) is dropped: kept, it would come back as a
  // change once the server moves on, and Save would put it back over the newer value.
  const serverNow = JSON.stringify([s.site.value, s.site.lower])
  useEffect(() => {
    write({})
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [serverNow])
  const id = useId()
  const name = title ?? nameOf(s.key)
  const choices = useAssetsChoices(s.key, s.choices, s.site.value)
  const changeValue = (v: unknown) => {
    if (!lockWhenOff || s.kind !== 'boolean' || ruleChosen) write({ value: v })
    else if (v === false && lower.mode === 'allow') write({ value: v, lower: { mode: 'lock' }, autoLock: true })
    else if (v === true && autoLock) write({ value: v, lower: undefined, autoLock: false })
    else write({ value: v })
  }
  const changeLower = (l: SettingLower) => write({ lower: l, autoLock: false, ruleChosen: true })
  const doc = s.kind === 'doc'
  const dirtyValue = !doc && !s.site.fromFlag && !same(value, s.site.value)
  const dirtyLower = !sameRule(lower, s.site.lower)
  const dirty = dirtyValue || dirtyLower
  // A new terms version can be told to everyone by email.
  const tellable = s.key === TERMS_VERSION && dirtyValue && typeof value === 'string' && value !== ''
  const change = {
    key: s.key,
    ...(dirtyValue ? { value } : {}),
    ...(dirtyLower ? { lower } : {}),
    ...(tellable && notify ? { notify: true } : {}),
  }
  const { managed, saving } = useDraftRow(rowId, dirty, () => change)
  // Alone, the row sends its change itself, and asks itself for the confirmation of a feature in use (on the page, the
  // page does both).
  const capability = useCapabilityConfirm(() => {
    clear(false)
    setMessage({ tone: 'info', text: ts.saved })
  })
  const send = makeSender(put, setMessage)
  const busy = put.isPending || saving
  const saveAlone = async () => {
    const r = await send(change)
    if (r.status === 'saved') clear(false)
    else if (r.status === 'confirm')
      capability.ask({ key: change.key, send: (c) => put.mutateAsync({ ...change, confirm: c }) })
  }
  return (
    <li
      className={ROW}
      data-slot="setting-row"
      data-key={s.key}
      data-setting-id={rowId}
      data-changed={managed && dirty ? '' : undefined}
      tabIndex={-1}
    >
      <div className="min-w-0 space-y-1">
        <RowTitle
          id={id}
          name={name}
          help={help ?? ts.helps[s.key]}
          changed={managed && dirty}
          undoDisabled={saving}
          onUndo={() => clear()}
        >
          {s.site.fromFlag && <Badge variant="secondary">{ts.fromFlag}</Badge>}
        </RowTitle>
        <FormMessage tone={message?.tone}>{message?.text}</FormMessage>
        {!managed && capability.dialog}
      </div>
      <div className={CONTROLS}>
        <Cell label={doc ? '' : ts.value}>
          {!doc && (
            <ValueEditor
              kind={s.kind}
              value={value}
              disabled={!!s.site.fromFlag || busy}
              label={label ?? name}
              choices={choices}
              words={ts.choices[s.key]}
              entries={LIST_ENTRIES[s.key]}
              maxLength={s.key === TERMS_VERSION ? VERSION_MAX : undefined}
              range={RANGES[s.key]}
              onChange={changeValue}
            />
          )}
          {s.key === TERMS_VERSION && (
            <TermsExtras
              ask={{ site: true }}
              changing={tellable}
              notify={notify}
              disabled={busy}
              onNotify={(v) => write({ notify: v })}
            />
          )}
        </Cell>
        <Cell label={ts.rule}>
          {s.ownPeopleOnly ? (
            <p className="text-xs text-muted-foreground" data-slot="own-people-only">
              {ts.ownPeopleOnly}
            </p>
          ) : (
            <RuleEditor
              kind={s.kind}
              lower={lower}
              disabled={busy}
              label={`${name}: ${ts.rule}`}
              choices={choices}
              words={ts.choices[s.key]}
              strictness={s.layers.includes('tenant') ? s.strictness : undefined}
              onChange={changeLower}
            />
          )}
        </Cell>
        {!managed && <OwnSave busy={busy} dirty={dirty} onSave={() => void saveAlone()} />}
      </div>
    </li>
  )
}

// A value in words, for "at least as strict as …".
function floorText(s: { key: string; kind: SettingKind }, v: unknown): string {
  if (v === null || v === undefined) return ts.none
  if (typeof v === 'boolean') return v ? ts.on : ts.off
  if (Array.isArray(v)) return v.join(', ')
  return ts.choices[s.key]?.[String(v)] ?? String(v)
}

// One setting at a tenant's layer, with what the site above says about it.
function TenantRow({ tenant, s, isSite }: { tenant: string; s: TenantSetting; isSite: boolean }) {
  const put = usePutSetting()
  const mine = s.tenant
  // A value the site locked for this tenant lives in the site's rule for it; the tenant's own is kept beside it.
  const rule = mine?.rules?.find((r) => r.inEffect) ?? mine?.rules?.find((r) => r.source === 'manual')
  const shown = mine?.siteLocked ? (rule?.value ?? null) : (mine?.value ?? null)
  // A stored value a rule above beats is kept, not in effect: the editor starts from what the tenant gets.
  const inEffect = mine?.siteLocked ? rule?.inEffect !== false : mine?.inEffect !== false
  const start = shown != null && !inEffect ? s.effective : shown
  // What the row starts from: the server's.
  const base = {
    follow: start == null,
    value: start ?? s.site.value,
    lower: mine?.lower ?? ({ mode: 'allow' } as SettingLower),
    siteLock: mine?.siteLocked === true,
  }
  const rowId = `tenant:${tenant}:${s.key}`
  // What is typed, as far as it differs from that.
  const { edit, update, message, setMessage, clear } = useRowEdit<{
    follow?: boolean
    value?: unknown
    lower?: SettingLower
    siteLock?: boolean
    notify?: boolean
  }>(rowId)
  const follow = edit.follow ?? base.follow
  const value = 'value' in edit ? edit.value : base.value
  const lower = edit.lower ?? base.lower
  const siteLock = edit.siteLock ?? base.siteLock
  const notify = edit.notify === true
  const write = (patch: Partial<typeof edit>) =>
    update((e) => {
      const next = { ...e, ...patch }
      if (next.follow === base.follow) delete next.follow
      if ('value' in next && same(next.value, base.value)) delete next.value
      if (next.lower !== undefined && sameRule(next.lower, base.lower)) delete next.lower
      if (next.siteLock === base.siteLock) delete next.siteLock
      return next
    })
  // As on the site's row: a change the server has come to is dropped.
  const serverNow = JSON.stringify(base)
  useEffect(() => {
    write({})
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [serverNow])
  const name = nameOf(s.key)
  const choices = useAssetsChoices(s.key, s.choices, mine?.value)
  const doc = s.kind === 'doc' && !DOC_EDITORS.has(s.key)
  // The site's lock over everyone, or its lock for this tenant when the person is the tenant's own administrator.
  const forcedForTenant = mine?.siteLocked === true
  const locked = s.reason?.mode === 'lock' && !(isSite && forcedForTenant)
  const frozen = forcedForTenant && !isSite
  const canForce = isSite && !doc
  const dirtySiteLock = canForce && siteLock !== forcedForTenant
  const dirtyValue = !doc && !same(follow ? null : forTenant(s.key, value), forTenant(s.key, start))
  const dirtyLower = !sameRule(lower, base.lower)
  const dirty = !frozen && (dirtyValue || dirtyLower || dirtySiteLock)
  // A lock always names a value: following, while forced, forces the value in effect, never null.
  const forcing = canForce && siteLock
  const sent = follow ? (forcing ? s.effective : null) : forTenant(s.key, value)
  // A new terms version can be told to the organisation's people by email.
  const tellable = s.key === TERMS_VERSION && dirtyValue && !follow && typeof value === 'string' && value !== ''
  const change = {
    tenant,
    key: s.key,
    // Forcing always names the value it forces (what the row shows), so a lock never changes what the tenant gets.
    ...(dirtyValue || (forcing && dirtySiteLock) ? { value: sent } : {}),
    ...(dirtyLower ? { lower } : {}),
    // While locked for the tenant, a new value is the locked one: it goes with siteLock.
    ...(dirtySiteLock || (forcing && dirtyValue) ? { siteLock } : {}),
    ...(tellable && notify ? { notify: true } : {}),
  }
  const { managed, saving } = useDraftRow(rowId, dirty, () => change)
  const capability = useCapabilityConfirm(() => {
    clear(false)
    setMessage({ tone: 'info', text: ts.saved })
  })
  const send = makeSender(put, setMessage)
  const busy = put.isPending || saving
  const saveAlone = async () => {
    const r = await send(change)
    if (r.status === 'saved') clear(false)
    else if (r.status === 'confirm')
      capability.ask({
        key: change.key,
        tenant: change.tenant,
        send: (c) => put.mutateAsync({ ...change, confirm: c }),
      })
  }
  const kept = mine && mine.value != null && !mine.inEffect
  // What the layer above says: its rule for this tenant, with its note ("why can I not change this").
  const reason = s.reason
  const tightened = reason?.mode === 'tighten'
  const floor = s.reason?.floor
  const looser = tightened ? (v: unknown) => isLooser(s.strictness, s.kind, s.choices, v, floor) : undefined
  // Where the site fixes the value, the controls are not there to be tried: a line says what it is and who holds it.
  const fixed = locked || frozen
  const lockLine = fixed ? (
    <AboveRule lower={{ mode: 'lock' }} kind={s.kind} what={s.kind === 'doc' ? undefined : floorText(s, s.effective)} />
  ) : null
  return (
    <li
      className={ROW}
      data-slot="setting-row"
      data-key={s.key}
      data-setting-id={rowId}
      data-changed={managed && dirty ? '' : undefined}
      tabIndex={-1}
    >
      <div className="min-w-0 space-y-1">
        <RowTitle
          name={name}
          help={ts.helps[s.key]}
          changed={managed && dirty}
          undoDisabled={saving}
          onUndo={() => clear()}
        >
          {forcedForTenant && <Badge variant="secondary">{ts.siteLockedByYou}</Badge>}
          {kept && (
            <Badge variant="outline" data-slot="not-in-effect" title={ts.keptHint}>
              {ts.notInEffect}
            </Badge>
          )}
        </RowTitle>
        {reason && !(fixed && reason.mode === 'lock') && <AboveRule lower={reason} kind={s.kind} />}
        {kept && <p className="text-xs text-muted-foreground">{tightened ? ts.overriddenBySite : ts.keptHint}</p>}
        {!managed && capability.dialog}
        {canForce && (
          <div className="pt-1">
            <label className="flex min-h-10 items-center gap-2 text-sm lg:min-h-0">
              <Switch
                className={HIT}
                checked={siteLock}
                disabled={busy || (follow && !siteLock)}
                aria-label={`${name}: ${ts.siteLock}`}
                onCheckedChange={(v) => write({ siteLock: v })}
              />
              {ts.siteLock}
            </label>
            <p className="text-xs text-muted-foreground">{ts.siteLockHelp}</p>
          </div>
        )}
        <FormMessage tone={message?.tone}>{message?.text}</FormMessage>
      </div>
      <div className={CONTROLS}>
        <Cell label={doc ? '' : ts.value} wide={frozen}>
          {doc && lockLine}
          {!doc && (
            <div className="grid gap-2">
              {fixed ? (
                lockLine
              ) : (
                <>
                  <label className="flex items-center gap-2 text-xs text-muted-foreground">
                    <Switch
                      className={HIT}
                      checked={follow}
                      disabled={busy}
                      aria-label={`${name}: ${ts.follow}`}
                      onCheckedChange={(v) => write({ follow: v })}
                    />
                    {ts.follow}
                  </label>
                  {!follow && (
                    <ValueEditor
                      kind={s.kind}
                      value={value}
                      disabled={busy}
                      label={name}
                      choices={choices}
                      words={ts.choices[s.key]}
                      entries={LIST_ENTRIES[s.key]}
                      looser={looser}
                      floor={floor}
                      strictness={s.strictness}
                      maxLength={s.key === TERMS_VERSION ? VERSION_MAX : undefined}
                      range={RANGES[s.key]}
                      onChange={(v) => write({ value: v })}
                    />
                  )}
                </>
              )}
              {s.key === TERMS_VERSION && (
                <TermsExtras
                  ask={{ tenant: isSite ? tenant : undefined }}
                  changing={tellable}
                  notify={notify}
                  disabled={busy}
                  onNotify={(v) => write({ notify: v })}
                />
              )}
              {tightened &&
                floor !== undefined &&
                s.kind !== 'doc' &&
                !(Array.isArray(floor) && floor.length === 0) && (
                  <p className="text-xs text-muted-foreground" data-slot="rule-floor">
                    {ts.stricterThan(floorText(s, floor))}
                  </p>
                )}
              {reason?.note && (
                <p className="text-xs text-muted-foreground [overflow-wrap:anywhere]" data-slot="rule-note">
                  {ts.noteOf(reason.note)}
                </p>
              )}
            </div>
          )}
        </Cell>
        {!frozen && (
          <Cell label={ts.rule}>
            <RuleEditor
              kind={s.kind}
              lower={lower}
              disabled={busy}
              label={`${name}: ${ts.rule}`}
              choices={choices}
              words={ts.choices[s.key]}
              strictness={s.strictness}
              onChange={(l) => write({ lower: l })}
            />
          </Cell>
        )}
        {!managed && !frozen && <OwnSave busy={busy} dirty={dirty} onSave={() => void saveAlone()} />}
      </div>
    </li>
  )
}

interface GroupInfo {
  id: string
  label: string
  count: number
  // How many of its rows are changed and not saved.
  changed: number
}

// The categories of a layer, to choose the one to show. Beside the rows (from `lg`) it is a column that stays in view,
// naming each category with its settings and changes, and marking the one on show; below that it is one select that stays
// under the top bar. Each entry is a link to the category's address, so it can be shared and the back button undoes it.
function Directory({
  groups,
  active,
  hrefOf,
  onPick,
}: {
  groups: GroupInfo[]
  active: string
  hrefOf: (g: string) => string
  onPick: (g: string) => void
}) {
  return (
    <>
      <nav
        aria-label={ts.groupsLabel}
        data-slot="setting-groups"
        className="sticky top-[calc(var(--banner-h)+4.5rem)] hidden max-h-[calc(100dvh-var(--banner-h)-6rem)] self-start overflow-y-auto pr-3 [scrollbar-gutter:stable] lg:block"
      >
        <ul className="grid grid-cols-[minmax(0,1fr)] gap-0.5">
          {groups.map((g) => (
            <li key={g.id}>
              <Link
                to={hrefOf(g.id)}
                preventScrollReset
                data-group={g.id}
                aria-current={active === g.id ? 'true' : undefined}
                className={`flex w-full items-center gap-2 rounded-md border-l-2 px-2.5 py-1.5 text-left text-sm outline-none transition-colors hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring/50 ${active === g.id ? 'border-primary bg-muted font-medium' : 'border-transparent text-muted-foreground hover:text-foreground'}`}
              >
                <span className="min-w-0 flex-1 truncate">{g.label}</span>
                {g.changed > 0 && (
                  <span
                    data-slot="group-changed"
                    className="inline-flex shrink-0 items-center gap-1 text-xs font-medium text-foreground"
                  >
                    <span className="size-1.5 rounded-full bg-primary" aria-hidden="true" />
                    {g.changed}
                    <span className="sr-only">{ts.groupChanged(g.changed)}</span>
                  </span>
                )}
                <span className="shrink-0 text-xs text-muted-foreground tabular-nums">{g.count}</span>
              </Link>
            </li>
          ))}
        </ul>
      </nav>
      <div
        data-slot="setting-jump"
        className="sticky top-(--topbar-h) z-10 -mx-1 bg-background/95 px-1 py-2 backdrop-blur md:top-[calc(var(--banner-h)+3rem)] lg:hidden"
      >
        <NativeSelect className="h-10" aria-label={ts.jumpTo} value={active} onChange={(e) => onPick(e.target.value)}>
          {groups.map((g) => (
            <option key={g.id} value={g.id}>
              {g.changed > 0 ? `${g.label} (${ts.groupChanged(g.changed)})` : g.label}
            </option>
          ))}
        </NativeSelect>
      </div>
    </>
  )
}

// Settings gathered by the first word of their key: the categories to choose from beside (or above) the rows, and the rows
// of the one chosen. The choice is in the address (`param`), so a link opens the category and back goes to the one before.
// Every category stays drawn (the others hidden): a row holds its change, and counts in the page's draft, where it is, so
// changes in several categories are saved together. `rowId` is the id the rows give the draft, to count a category's changes.
function Grouped<T extends { key: string }>({
  items,
  idPrefix,
  param,
  rowId,
  render,
}: {
  items: T[]
  idPrefix: string
  // The query parameter that holds the category on show in this layer.
  param: string
  rowId: (item: T) => string
  render: (item: T) => ReactNode
}) {
  const draft = useSettingsDraft()
  const [search, setSearch] = useSearchParams()
  const groups = new Map<string, T[]>()
  for (const it of items) groups.set(categoryOf(it.key), [...(groups.get(categoryOf(it.key)) ?? []), it])
  const order = [...groups.keys()].sort((a, b) => categoryRank(a) - categoryRank(b) || a.localeCompare(b))
  const label = (g: string) => ts.groups[g] ?? g
  const info: GroupInfo[] = order.map((g) => ({
    id: g,
    label: label(g),
    count: groups.get(g)!.length,
    changed: groups.get(g)!.filter((it) => draft?.changed.has(rowId(it))).length,
  }))
  const asked = search.get(param) ?? ''
  const active = order.includes(asked) ? asked : (order[0] ?? '')
  const hrefOf = (g: string) => {
    const next = new URLSearchParams(search)
    next.set(param, g)
    return `?${next.toString()}`
  }
  const pick = (g: string) => {
    const next = new URLSearchParams(search)
    next.set(param, g)
    setSearch(next)
  }
  const root = useRef<HTMLDivElement>(null)
  // A switch of category from the middle of a long one starts the new one at its top.
  const first = useRef(true)
  useEffect(() => {
    if (first.current) {
      first.current = false
      return
    }
    const el = root.current
    if (el && el.getBoundingClientRect().top < 0) el.scrollIntoView({ block: 'start' })
  }, [active])
  // A row the server refused in a category out of sight: the page asks for that category to be shown.
  useEffect(() => {
    const el = root.current
    if (!el) return
    const reveal = (e: Event) => {
      const g = (e.target as HTMLElement).closest<HTMLElement>('[data-slot="setting-group"]')?.dataset.group
      if (g && g !== active) pick(g)
    }
    el.addEventListener(REVEAL, reveal)
    return () => el.removeEventListener(REVEAL, reveal)
  })
  return (
    <div
      data-slot="setting-layer"
      className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-x-8 gap-y-2 lg:grid-cols-[11rem_minmax(0,1fr)]"
    >
      <Directory groups={info} active={active} hrefOf={hrefOf} onPick={pick} />
      <div ref={root} className="@container grid min-w-0 scroll-mt-24 gap-6">
        {info.map((g) => (
          <section
            key={g.id}
            id={`${idPrefix}-${g.id}`}
            aria-labelledby={`${idPrefix}-${g.id}-h`}
            data-slot="setting-group"
            data-group={g.id}
            hidden={g.id !== active}
            className="grid min-w-0 animate-in gap-2 duration-150 fade-in-0 slide-in-from-bottom-1 motion-reduce:animate-none"
          >
            <div className="flex items-baseline gap-2">
              <h3 id={`${idPrefix}-${g.id}-h`} className="text-sm font-semibold">
                {g.label}
              </h3>
              <span className="text-xs text-muted-foreground">{ts.groupCount(g.count)}</span>
              {g.changed > 0 && (
                <span className="text-xs font-medium" data-slot="group-changed-note">
                  {ts.groupChanged(g.changed)}
                </span>
              )}
            </div>
            <ul className="divide-y overflow-hidden rounded-lg border">{groups.get(g.id)!.map(render)}</ul>
          </section>
        ))}
      </div>
    </div>
  )
}

function SiteLayer() {
  const q = useSiteSettings()
  if (q.isPending) return <PageFallback />
  if (q.isError) return <ErrorState message={ts.loadFailed} onRetry={() => void q.refetch()} />
  return (
    <SettingsSection title={ts.siteLayer} id="settings-site-heading" description={ts.siteHelp} help={<p>{ts.help}</p>}>
      <Grouped
        items={q.data.settings.filter((s) => !OWN_PAGE.has(s.key))}
        idPrefix="site"
        param="category"
        rowId={(s) => `site:${s.key}`}
        render={(s) => <SiteRow key={`${s.key}:${JSON.stringify(s.site)}`} s={s} />}
      />
    </SettingsSection>
  )
}

export function TenantLayer({ tenant, name, isSite }: { tenant: string; name: string; isSite: boolean }) {
  const q = useTenantSettings(tenant)
  if (q.isPending) return <PageFallback />
  if (q.isError) return <ErrorState message={ts.loadFailed} onRetry={() => void q.refetch()} />
  return (
    <SettingsSection
      title={ts.tenantLayer(name)}
      id="settings-tenant-heading"
      description={ts.tenantLead}
      help={
        <div className="grid gap-2">
          {!isSite && <p>{ts.help}</p>}
          <p>{ts.tenantHelp}</p>
        </div>
      }
    >
      {/* A site-only setting the site may set for one tenant is in the list too; its own editor comes later. */}
      <Grouped
        items={q.data.settings.filter((s) => s.layers.includes('tenant') && !OWN_PAGE.has(s.key))}
        idPrefix="tenant"
        param={isSite ? 'tenantCategory' : 'category'}
        rowId={(s) => `tenant:${tenant}:${s.key}`}
        render={(s) => (
          <TenantRow
            key={`${tenant}:${s.key}:${JSON.stringify([s.site, s.tenant])}`}
            tenant={tenant}
            s={s}
            isSite={isSite}
          />
        )}
      />
    </SettingsSection>
  )
}

// The tenant to look at, with the leave check: changes in the layer shown are lost when another tenant is picked.
function TenantPick({
  list,
  value,
  onPick,
}: {
  list: { id: string; name: string }[]
  value: string
  onPick: (id: string) => void
}) {
  const draft = useSettingsDraft()
  return (
    <div className="flex items-center gap-2">
      <Label htmlFor="settings-tenant-pick">{ts.tenantPick}</Label>
      <NativeSelect
        id="settings-tenant-pick"
        className="h-10 w-56 max-w-full lg:h-8"
        value={value}
        onChange={(e) => {
          if (draft && !draft.mayLeave()) return
          // What was typed in this tenant's rows is given up, not kept for when it is picked again.
          draft?.forget('tenant:')
          onPick(e.target.value)
        }}
      >
        {list.map((x) => (
          <option key={x.id} value={x.id}>
            {x.name}
          </option>
        ))}
      </NativeSelect>
    </div>
  )
}

// The settings, layer by layer. A site administrator sees the site's layer and, with tenants on, the layer of
// a tenant they pick; a tenant administrator sees their own tenant's layer, with what the site above has locked
// or restricted marked on each setting. The page saves as one: a changed row is marked, and one bar at the bottom
// saves them all.
export function SettingsPanel() {
  const me = useSession().data?.user
  const isSite = useAcrossSite()
  const tenancy = useTenancy(isSite)
  const tenants = useTenants(isSite && !!tenancy.data && (tenancy.data.enabled || tenancy.data.tenants > 1))
  const [picked, setPicked] = useState('')
  // In a tenant's scope the tenant is that one, whoever the person is.
  const scope = useScope()
  const own = scope ? undefined : ownTenantOf(me)
  const scoped = useTenant(scope)
  const list = tenants.data ?? []
  const tenantId = scope ?? (isSite ? picked || own?.id || '' : (own?.id ?? ''))
  const tenantName =
    (scope
      ? scoped.data?.name
      : (list.find((x) => x.id === tenantId)?.name ?? (tenantId === own?.id ? own?.name : ''))) ?? ''
  return (
    <SettingsDraft className="grid gap-8">
      {isSite && <SiteLayer />}
      {isSite && <SecretsSection />}
      {isSite && list.length > 1 && <TenantPick list={list} value={tenantId} onPick={setPicked} />}
      {tenantId && <TenantLayer tenant={tenantId} name={tenantName ?? ''} isSite={isSite} />}
      {tenantId && <TenantLogo tenant={tenantId} name={tenantName ?? ''} />}
      {tenantId && <SecretsSection tenant={tenantId} name={tenantName ?? ''} />}
    </SettingsDraft>
  )
}
