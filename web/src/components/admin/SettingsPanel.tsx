import { AttachmentTypesValue } from './AttachmentTypes'
import { typeWords } from '@/lib/typeWords'
import {
  createContext,
  Fragment,
  useCallback,
  useContext,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import { useSearchParams } from 'react-router'
import { ChevronDown, Lock, RotateCcw, Save, ShieldAlert, ShieldCheck } from 'lucide-react'
import { useSession } from '@/api/hooks'
import { useAcrossSite, useScope } from './TenantScope'
import { useAssetsChoices } from './assetsChoices'
import {
  usePutSetting,
  useSiteSettings,
  useTenancy,
  useTenant,
  useTenantSettings,
  useTermsCounts,
  type TermsLayerAsk,
} from '@/api/admin'
import type { SettingKind, SettingLower, SiteSetting, Strictness, TenantSetting } from '@/api/types'
import { FormNotice } from '@/components/auth/Field'
import { ErrorState } from '@/components/common'
import { SettingsTableSkeleton } from '@/components/skeletons'
import { SettingsNote, SettingsSection } from '@/components/settings/SettingsParts'
import { ChangedMark } from './settings/Changed'
import { hasChoice, isLocked, openChoices, useLeavesOutHeld } from '@/lib/siteLimit'
import { siteRows, tenantRows } from './settings/rows'
import { placeOf, SETTING_PLACES } from './settings/places'
import type { AdminSection } from '@/lib/urls'
import { Badge, badgeWraps } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { NativeSelect } from '@/components/ui/native-select'
import { Segmented, type SegmentedOption } from '@/components/ui/segmented'
import { SizeInput } from '@/components/ui/size-input'
import { SIZE_UNIT_BYTES, formatBytes, isSizeKey } from '@/lib/bytes'
import { Switch } from '@/components/ui/switch'
import { Textarea } from '@/components/ui/textarea'
import { widening, type Forced } from '@/components/sharing/widening'
import { tt } from '@/i18n/tenants'
import { TenantLogo } from './TenantLogo'
import { HOME_TENANT } from '@/lib/currentTenant'
import { TenantPicker } from './TenantPicker'
import { DefaultSettings } from './DefaultSettings'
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
import { AdminTabs } from './AdminTabs'
import {
  byCategory,
  partsOf,
  GROUP_IDS,
  groupOfCategory,
  groupOfKey,
  isGroupId,
  type SettingGroupId,
} from './settings/categories'
import { SECTION_STACK } from '@/lib/density'
import { Checkbox } from '@/components/ui/checkbox'
import { Reveal } from '@/components/ui/motion'

const ts = tt.settings

export { settingError }

// A switch is 20px tall; on a phone or tablet its touch area is stretched to 40px without moving anything.

const nameOf = (key: string) => ts.names[key] ?? key

// A list that holds some of a few fixed entries is a row of boxes, not a text area. Where '*' has a word among the
// choices, the list may hold it for every entry: all the boxes are checked then.
const LIST_ENTRIES: Record<string, string[]> = {
  'signin.passkeyRoles': ['admin', 'member', 'viewer'],
  'apps.platforms': ['desktop', 'ios', 'android'],
}
// The types that may be attached are a list with a control of its own (AttachmentTypes).
const TYPES_KEY = 'attachments.types'
const valueKind = (s: { key: string; kind: SettingKind }) => (s.key === TYPES_KEY ? 'types' : s.kind)

// A document with an editor of its own on this page (the others are edited where they belong).
const DOC_EDITORS = new Set(['captcha.contexts'])

// What a tenant's own layer writes of a value: for the captcha, only the forms an organization may ask (the invitation
// and the setup are the site's, and the server refuses them).
function forTenant(key: string, value: unknown): unknown {
  if (key !== 'captcha.contexts' || !value || typeof value !== 'object') return value
  const doc = value as Record<string, unknown>
  return Object.fromEntries(CAPTCHA_TENANT_FORMS.filter((f) => doc[f] !== undefined).map((f) => [f, doc[f]]))
}

// The most characters of a rule's note.
export const NOTE_MAX = 200

// What a lock or a restriction of the layer above says, as a sentence with its icon (never the color alone). A lock
// names the value it holds when the key has one; a minimum and a restriction say what they ask.
function AboveRule({
  lower,
  kind,
  what,
  size = false,
}: {
  lower: SettingLower
  kind: string
  what?: string
  // The limit is a size in bytes: said in a unit.
  size?: boolean
}) {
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
        ? ts.atMost(size ? formatBytes(lower.max) : String(lower.max))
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

// The keys an organization may set to one value only (docs/api.md, "An organization's own level"): there is nothing to
// choose, so not following the site is that value, said in words.
const ONLY_OWN: Partial<Record<string, string>> = { 'storage.remotes.scope': 'all' }

// The longest terms version the server takes.
const VERSION_MAX = 40
const TERMS_VERSION = 'legal.version'
// The numbers a limit takes where the contract states a range (docs/api.md, "Administrators' views of people", "The
// layered keys").
const RANGES: Record<string, [number, number]> = {
  'audit.retentionDays': [0, 3650],
  'apps.idleDays': [1, 90],
  'apps.maxDays': [1, 3650],
}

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
            <Checkbox id={id} checked={notify} disabled={disabled} onChange={(e) => onNotify(e.target.checked)} />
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
function ValueControl({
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
  size = false,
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
  // Under a minimum from the site (tighten): whether a value would be looser than it, so that the control can gray
  // out what the server would refuse; floor and strictness bound a number.
  looser?: (v: unknown) => boolean
  floor?: unknown
  strictness?: Strictness
  // The most characters a text takes.
  maxLength?: number
  // The least and the most a number takes, for the keys whose range the contract states.
  range?: [number, number]
  // The number counts bytes: it is typed as a number and a unit.
  size?: boolean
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
        // As tall as the rule's segmented control beside it, so that the two sit on the line of the name.
        <div className="flex items-center">
          <Switch
            checked={value === true}
            // The control moves to the other value: grayed out when that one is looser than the minimum.
            disabled={disabled || looser?.(value !== true) === true}
            aria-label={label}
            onCheckedChange={onChange}
          />
        </div>
      )
    case 'limit':
      if (size)
        return (
          <SizeInput
            label={label}
            unitLabel={ts.sizeUnit(label)}
            disabled={disabled}
            invalid={looser?.(value) === true}
            value={typeof value === 'number' || value === undefined ? value : null}
            onChange={onChange}
          />
        )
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
    case 'types':
      return (
        <AttachmentTypesValue value={value} disabled={disabled} label={label} looser={looser} onChange={onChange} />
      )
    case 'list':
      if (entries) {
        const listed = Array.isArray(value) ? (value as string[]) : []
        const held = listed.includes('*') ? entries : listed
        const write = (next: string[]) =>
          onChange(words?.['*'] !== undefined && next.length === entries.length && !looser?.(['*']) ? ['*'] : next)
        // Under a minimum, what it holds cannot be dropped, or what it leaves out cannot be added.
        const blocked = (e: string) =>
          strictness === 'subset'
            ? !held.includes(e) && looser?.([e]) === true
            : held.includes(e) && looser?.(held.filter((x) => x !== e)) === true
        return (
          <div className="flex flex-wrap gap-x-4 gap-y-1" role="group" aria-label={label}>
            {entries.map((e) => (
              <label
                key={e}
                className="flex min-h-10 max-w-full items-center gap-2 text-sm [overflow-wrap:anywhere] lg:min-h-0"
              >
                <Checkbox
                  disabled={disabled || blocked(e)}
                  checked={held.includes(e)}
                  onChange={(ev) => write(entries.filter((x) => (x === e ? ev.target.checked : held.includes(x))))}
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
  size = false,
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
  // A limit that counts bytes: its maximum is a number and a unit.
  size?: boolean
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
            ? { mode: 'restrict', max: before?.max ?? lower.max ?? (size ? SIZE_UNIT_BYTES.GB : 1), ...keep }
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
  // Each mode in the words of what it does for this kind of setting. "Stricter only" is offered wherever the key has an
  // order of strictness (a boolean too: it follows the site's value when that changes, which neither allowing nor
  // locking does).
  const restrictWords: [string, string] =
    kind === 'boolean'
      ? [ts.modes.restrictOff, ts.modeHelp.restrictOff]
      : kind === 'limit'
        ? [ts.modes.restrictMax, ts.modeHelp.restrictMax]
        : [ts.modes.restrict, ts.modeHelp.restrict]
  const modes: SegmentedOption[] = [
    { value: 'allow', label: ts.modes.allow, description: ts.modeHelp.allow },
    ...(strictness !== undefined
      ? [{ value: 'tighten', label: ts.modes.tighten, description: ts.modeHelp.tighten }]
      : []),
    ...(canRestrict ? [{ value: 'restrict', label: restrictWords[0], description: restrictWords[1] }] : []),
    { value: 'lock', label: ts.modes.lock, description: ts.modeHelp.lock },
  ]
  return (
    <div className="grid gap-2">
      <Segmented
        label={label}
        value={lower.mode}
        options={modes}
        disabled={disabled}
        onChange={set}
        className={STACKED}
      />
      <Reveal open={lower.mode === 'restrict' && kind === 'limit'}>
        {lower.mode === 'restrict' && kind === 'limit' && (
          <div className="flex items-center gap-2">
            <Label className="shrink-0 text-xs text-muted-foreground">{ts.maxLabel}</Label>
            {size ? (
              <SizeInput
                label={`${label}: ${ts.maxLabel}`}
                unitLabel={ts.sizeUnit(`${label}: ${ts.maxLabel}`)}
                className="flex-1"
                disabled={disabled}
                value={'max' in lower && lower.max === undefined ? undefined : (lower.max ?? null)}
                onChange={(n) => onChange({ mode: 'restrict', max: n === undefined ? undefined : (n ?? 0), ...keep })}
              />
            ) : (
              <Input
                type="number"
                className="h-10 w-full lg:h-8"
                aria-label={`${label}: ${ts.maxLabel}`}
                disabled={disabled}
                value={lower.max ?? ''}
                onChange={(e) => onChange({ mode: 'restrict', max: Number(e.target.value), ...keep })}
              />
            )}
          </div>
        )}
      </Reveal>
      <Reveal open={lower.mode === 'restrict' && kind === 'choice'}>
        {lower.mode === 'restrict' && kind === 'choice' && (
          <div className="grid gap-1" role="group" aria-label={`${label}: ${ts.optionsLabel}`}>
            {(choices ?? []).map((c) => (
              <label key={c} className="flex min-h-10 items-center gap-2 text-xs text-muted-foreground lg:min-h-0">
                <Checkbox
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
      </Reveal>
      <Reveal open={lower.mode === 'restrict' && kind === 'boolean'}>
        {lower.mode === 'restrict' && kind === 'boolean' && (
          <span className="text-xs text-muted-foreground">{ts.onlyOff}</span>
        )}
      </Reveal>
      <Reveal open={lower.mode === 'tighten'}>
        {lower.mode === 'tighten' && <span className="text-xs text-muted-foreground">{ts.tightenHelp}</span>}
      </Reveal>
      <Reveal open={lower.mode !== 'allow'}>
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
      </Reveal>
    </div>
  )
}

// In large text on a phone three choices side by side have no room for a word: they stand under one another, and the chosen
// one has the highlight itself (the moving one goes sideways only).
const STACKED =
  '@max-[14rem]:grid-flow-row @max-[14rem]:rounded-2xl @max-[14rem]:*:rounded-xl @max-[14rem]:*:data-[slot=segmented-indicator]:hidden @max-[14rem]:*:aria-checked:bg-background @max-[14rem]:*:aria-checked:shadow-sm'

// Which rows are open. The page keeps it, as a row is drawn anew when its setting is saved; a row that stands alone keeps
// its own. `single`: opening one closes the one before.
const OpenRows = createContext<{ open: ReadonlySet<string>; set: (id: string, open: boolean) => void } | null>(null)
export function OpenRowsProvider({ single = false, children }: { single?: boolean; children: ReactNode }) {
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set())
  const set = useCallback(
    (id: string, on: boolean) =>
      setOpen((o) => {
        if (o.has(id) === on) return o
        const next = new Set(on && single ? [] : o)
        if (on) next.add(id)
        else next.delete(id)
        return next
      }),
    [single],
  )
  return <OpenRows.Provider value={useMemo(() => ({ open, set }), [open, set])}>{children}</OpenRows.Provider>
}

// One setting is one line: its name, and at the end what it is now (a switch where it is one). What it does, the control
// of any other value and the rule for the layers below are under the line, which opens. The line says the rule only where
// it is not the usual one. A changed row has a bar at its left edge and says so in words; one that was refused opens.
export function SettingLine({
  rowId,
  settingKey,
  titleId,
  name,
  marks,
  changed,
  undoDisabled,
  onUndo,
  rule,
  value,
  muted = false,
  held = false,
  control,
  help,
  message,
  foot,
  icon,
  valueIcon,
  openNow = false,
  soft = false,
  children,
}: {
  rowId: string
  settingKey: string
  titleId?: string
  name: string
  marks?: ReactNode
  changed: boolean
  // While the page saves, a row is not undone: its request may already be on its way.
  undoDisabled: boolean
  onUndo: () => void
  // The rule for the layers below in a word, where it is not that they may change it.
  rule?: string
  // What the setting is now, in words, unless `control` shows it.
  value?: string
  muted?: boolean
  // The value is held from above.
  held?: boolean
  // A switch, on the line itself.
  control?: ReactNode
  help?: string
  message: RowMessage | null | undefined
  foot?: ReactNode
  // A mark before the name, a mark before the value, and a reason from outside to open the line (as it comes true).
  icon?: ReactNode
  valueIcon?: ReactNode
  openNow?: boolean
  // In a block: a lighter line, and the arrow of a switch beside its name.
  soft?: boolean
  // What is under the line; nothing where the line is all there is.
  children?: ReactNode
}) {
  const page = useContext(OpenRows)
  const [alone, setAlone] = useState(false)
  const open = page ? page.open.has(rowId) : alone
  const setOpen = page ? (on: boolean) => page.set(rowId, on) : setAlone
  const refused = message?.tone === 'error'
  useEffect(() => {
    if (refused) setOpen(true)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refused])
  useEffect(() => {
    if (openNow) setOpen(true)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openNow])
  const panel = useId()
  const folds = !!children || !!help
  const arrow = (
    <ChevronDown
      aria-hidden="true"
      className={`size-4 shrink-0 ${soft ? 'text-muted-foreground/50' : 'text-muted-foreground'} transition-transform duration-base ease-move ${open ? 'rotate-180' : ''}`}
    />
  )
  return (
    <li
      className="relative scroll-mt-32 rounded-lg outline-none before:absolute before:inset-y-1 before:left-0 before:w-1 before:rounded-full before:bg-transparent focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:ring-inset data-[changed]:before:bg-primary lg:scroll-mt-24"
      data-slot="setting-row"
      data-key={settingKey}
      data-setting-id={rowId}
      data-changed={changed ? '' : undefined}
      data-open={open ? '' : undefined}
      tabIndex={-1}
    >
      <div
        data-slot="setting-line"
        className={`flex items-center gap-3 px-3 py-1.5 transition-colors ${soft ? 'min-h-12 rounded-xl' : 'min-h-11 rounded-lg'} ${folds ? (soft ? 'cursor-pointer hover:bg-background/80' : 'cursor-pointer hover:bg-muted/50') : ''}`}
        onClick={(e) => {
          if (folds && !(e.target as HTMLElement).closest('button, a, label, input, [data-slot="switch"]'))
            setOpen(!open)
        }}
      >
        {icon && <span className="shrink-0">{icon}</span>}
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-0.5">
          <span
            id={titleId}
            className={`min-w-0 [overflow-wrap:anywhere] ${soft ? 'text-[0.9375rem]/5' : 'text-sm font-medium'}`}
          >
            {name}
            {soft && control && folds && (
              <button
                type="button"
                data-slot="open-row"
                aria-expanded={open}
                aria-label={ts.details(name)}
                onClick={() => setOpen(!open)}
                className="ml-1 inline-flex cursor-pointer align-middle touch-hit rounded-md outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
              >
                {arrow}
              </button>
            )}
          </span>
          {marks}
          {changed && (
            <span className="pb-fade inline-flex h-5 items-center gap-1">
              <ChangedMark />
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                className="-my-2"
                aria-label={ts.undo(name)}
                data-slot="undo-row"
                disabled={undoDisabled}
                onClick={onUndo}
              >
                <RotateCcw aria-hidden="true" />
              </Button>
            </span>
          )}
          {rule && (
            <span data-slot="rule-word" className="text-xs text-muted-foreground">
              {rule}
            </span>
          )}
        </div>
        {control}
        {!soft && control && !folds && <span className="size-4 shrink-0" aria-hidden="true" />}
        {/* A line with nothing under it (a fact) shows its value whole: at the edge, or in the column of the values where a
            line of its list has an arrow. */}
        {!control && !folds && value && (
          <>
            <span
              data-slot="setting-value"
              className="flex max-w-[65%] min-w-0 items-center gap-1.5 text-right text-sm [overflow-wrap:anywhere]"
            >
              {valueIcon}
              <span className="min-w-0">{value}</span>
            </span>
            <span className="hidden size-4 shrink-0 in-[ul:has([data-slot=open-row])]:block" aria-hidden="true" />
          </>
        )}
        {folds && !(soft && control) && (
          <button
            type="button"
            data-slot="open-row"
            aria-expanded={open}
            aria-controls={open ? panel : undefined}
            aria-label={control ? ts.details(name) : `${name}: ${value ?? ''}`}
            onClick={() => setOpen(!open)}
            className="flex max-w-[55%] shrink-0 cursor-pointer touch-hit-y items-center gap-1.5 rounded-lg text-right text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
          >
            {!control && (
              <span
                data-slot="setting-value"
                className={`flex min-w-0 items-center gap-1.5 [overflow-wrap:anywhere] ${muted || soft ? 'text-muted-foreground' : ''}`}
              >
                {held && <Lock className="size-3.5 shrink-0" aria-hidden="true" />}
                {valueIcon}
                <span className="line-clamp-2 min-w-0">{value}</span>
              </span>
            )}
            {arrow}
          </button>
        )}
      </div>
      <Reveal open={open && folds}>
        {open && folds && (
          <div id={panel} data-slot="setting-panel" className="grid max-w-2xl gap-4 px-3 pt-1 pb-5">
            {help && <p className="text-xs text-muted-foreground">{help}</p>}
            {children}
          </div>
        )}
      </Reveal>
      <Reveal open={!!message}>
        {message && (
          <div className="px-3 pb-3">
            <FormNotice tone={message.tone}>{message.text}</FormNotice>
          </div>
        )}
      </Reveal>
      {foot}
    </li>
  )
}

// One part of what is under a line, with its label over it.
function Part({ label, children }: { label?: string; children: ReactNode }) {
  return (
    <div className="grid min-w-0 content-start gap-1.5">
      {label && (
        <span aria-hidden="true" className="text-xs text-muted-foreground">
          {label}
        </span>
      )}
      {children}
    </div>
  )
}

// The rule for the layers below in the words of its choice; none for the usual one.
export function ruleWord(kind: string, lower: SettingLower): string | undefined {
  if (lower.mode === 'allow') return undefined
  if (lower.mode !== 'restrict') return ts.modes[lower.mode]
  return kind === 'boolean' ? ts.modes.restrictOff : kind === 'limit' ? ts.modes.restrictMax : ts.modes.restrict
}

// Where a row stands alone (a page of its own with one setting), it keeps a Save button of its own, there while something
// is changed.
function OwnSave({ busy, dirty, onSave }: { busy: boolean; dirty: boolean; onSave: () => void }) {
  return (
    <Reveal open={dirty || busy}>
      {(dirty || busy) && (
        <div className="flex justify-end px-3 pb-3">
          <Button type="button" size="sm" busy={busy && ts.saving} disabled={!dirty} onClick={onSave}>
            <Save aria-hidden="true" />
            {ts.save}
          </Button>
        </div>
      )}
    </Reveal>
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

// A value of the site alone (`serverWide`) has no layer below that could change it, and so no rule. One that was stored for
// it all the same is shown, as it holds the value.
const hasRule = (s: SiteSetting) => !s.serverWide || s.site.lower.mode !== 'allow'

// One setting at the site layer: its value and the rule for everything below. Another page may show one with its own
// words (title, help, the label of the value). Under a SettingsDraft the page saves the row; alone it has a Save button.
export function SiteRow({
  s,
  quiet = false,
  title,
  help,
  label,
  forced,
}: {
  s: SiteSetting
  // The rule for the layers below is said under the line only.
  quiet?: boolean
  // For a sharing limit: what forces the default at this layer.
  forced?: Forced
  title?: string
  help?: string
  label?: string
}) {
  const put = usePutSetting()
  const rowId = `site:${s.key}`
  // What is typed, as far as it differs from the server's: the value, the rule, and whether to tell a new terms version.
  const { edit, update, message, setMessage, clear } = useRowEdit<{
    value?: unknown
    lower?: SettingLower
    notify?: boolean
  }>(rowId)
  const value = 'value' in edit ? edit.value : s.site.value
  const lower = edit.lower ?? s.site.lower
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
  const changeValue = (v: unknown) => write({ value: v })
  const changeLower = (l: SettingLower) => write({ lower: l })
  const doc = s.kind === 'doc'
  const onLine = s.kind === 'boolean'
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
  const { managed, saving } = useDraftRow(
    rowId,
    dirty,
    () => change,
    undefined,
    () => widening(s.key, s.site, { value, lower }, undefined, forced),
  )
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
  const editor = (
    <ValueControl
      kind={valueKind(s)}
      value={value}
      disabled={!!s.site.fromFlag || busy}
      label={label ?? name}
      choices={choices}
      words={ts.choices[s.key]}
      entries={LIST_ENTRIES[s.key]}
      maxLength={s.key === TERMS_VERSION ? VERSION_MAX : undefined}
      range={RANGES[s.key]}
      size={isSizeKey(s.key)}
      onChange={changeValue}
    />
  )
  const ruled = hasRule(s)
  const parts = !doc && !onLine
  return (
    <SettingLine
      soft={quiet}
      rowId={rowId}
      settingKey={s.key}
      titleId={id}
      name={name}
      marks={
        s.site.fromFlag && (
          <Badge variant="secondary" className={badgeWraps}>
            {ts.fromFlag}
          </Badge>
        )
      }
      changed={managed && dirty}
      undoDisabled={saving}
      onUndo={() => clear()}
      rule={!quiet && ruled && !s.ownPeopleOnly ? ruleWord(s.kind, lower) : undefined}
      value={doc ? '' : quiet ? plainValue(s, value) : valueText(s, value)}
      control={onLine ? editor : undefined}
      help={help ?? ts.helps[s.key]}
      message={message}
      foot={
        !managed && (
          <>
            <OwnSave busy={busy} dirty={dirty} onSave={() => void saveAlone()} />
            {capability.dialog}
          </>
        )
      }
    >
      {(parts || ruled) && (
        <>
          {parts && (
            <Part label={ts.defaultValue}>
              {editor}
              {s.key === TERMS_VERSION && (
                <TermsExtras
                  ask={{ site: true }}
                  changing={tellable}
                  notify={notify}
                  disabled={busy}
                  onNotify={(v) => write({ notify: v })}
                />
              )}
            </Part>
          )}
          {ruled && (
            <Part label={ts.canChange}>
              {s.ownPeopleOnly ? (
                <p className="text-xs text-muted-foreground" data-slot="own-people-only">
                  {ts.ownPeopleOnly}
                </p>
              ) : (
                <RuleEditor
                  kind={s.kind}
                  lower={lower}
                  disabled={busy}
                  label={`${name}: ${ts.canChange}`}
                  choices={choices}
                  words={ts.choices[s.key]}
                  strictness={s.layers.includes('tenant') ? s.strictness : undefined}
                  size={isSizeKey(s.key)}
                  onChange={changeLower}
                />
              )}
            </Part>
          )}
        </>
      )}
    </SettingLine>
  )
}

// A value in words, for "at least as strict as …".
function floorText(s: { key: string; kind: SettingKind }, v: unknown): string {
  // Nothing and zero do not mean "no limit" for every number.
  const own = ts.emptyValues[s.key]
  if ((v === null || v === undefined) && own?.none) return own.none
  if (v === 0 && own?.zero) return own.zero
  if (v === null || v === undefined) return ts.none
  if (typeof v === 'boolean') return v ? ts.on : ts.off
  if (s.key === TYPES_KEY && Array.isArray(v)) return v.includes('*') ? ts.types.all : typeWords(v as string[])
  if (Array.isArray(v)) return v.map((x) => ts.choices[s.key]?.[x] ?? x).join(', ')
  if (typeof v === 'number' && isSizeKey(s.key)) return formatBytes(v)
  return ts.choices[s.key]?.[String(v)] ?? String(v)
}

// The value a line shows: the same words, and what is empty said as such.
function valueText(s: { key: string; kind: SettingKind }, v: unknown): string {
  if (s.kind === 'text' ? !v : s.kind === 'list' && Array.isArray(v) && v.length === 0) return ts.notSet
  return floorText(s, v)
}

const LOCK: SettingLower = { mode: 'lock' }

// One setting at a tenant's layer, with what the site above says about it.
// What forces every space of the site open, for the questions before a limit is loosened.
function siteForced(all: SiteSetting[]): Forced {
  const of = (key: string) => all.find((x) => x.key === key)?.site
  const d = of('sharing.spaceDefault')
  return {
    value: d?.lower.mode === 'lock' ? d.value : null,
    maxOpen: of('sharing.maxOpen')?.value,
    maxEdit: of('sharing.maxEdit')?.value,
  }
}

// The same for one organization: forced by the site (for it, or for everyone), else by its own rule.
function tenantForced(all: TenantSetting[]): Forced {
  const of = (key: string) => all.find((x) => x.key === key)
  const d = of('sharing.spaceDefault')
  const locked = d?.tenant?.siteLocked || d?.site.lower.mode === 'lock' || d?.tenant?.lower?.mode === 'lock'
  return {
    value: locked ? d?.effective : null,
    maxOpen: of('sharing.maxOpen')?.effective,
    maxEdit: of('sharing.maxEdit')?.effective,
  }
}

function TenantRow({
  tenant,
  org,
  s,
  isSite,
  forced,
}: {
  tenant: string
  org: string
  s: TenantSetting
  isSite: boolean
  forced: Forced
}) {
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
  // Set for itself, a key with one value is that value.
  const only = ONLY_OWN[s.key]
  const value = 'value' in edit ? edit.value : only !== undefined && edit.follow === false ? only : base.value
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
  // A new terms version can be told to the organization's people by email.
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
  // What the organization has now, and what it would have: a lock by the site, else its own rule for its spaces.
  const rules = (locked: boolean, v: unknown, l: SettingLower) => ({ value: v, lower: locked ? LOCK : l })
  const { managed, saving } = useDraftRow(
    rowId,
    dirty,
    () => change,
    undefined,
    () =>
      widening(
        s.key,
        rules(forcedForTenant, s.effective, base.lower),
        rules(siteLock, follow ? s.site.value : value, lower),
        org,
        forced,
      ),
  )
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
  // What following gives: while a value of its own is in effect, what the site asks instead.
  const ruled = mine?.rules?.find((r) => r.inEffect)?.value
  const followed = base.follow || forcing ? s.effective : (floor ?? ruled ?? s.site.value)
  const own = !follow && value === only ? ts.onlyOwn[s.key] : undefined
  const onlyRefused = only !== undefined && reason?.mode === 'restrict' && !(reason.options ?? []).includes(only)
  // Where the site fixes the value, the controls are not there to be tried: a line says what it is and who holds it.
  const fixed = locked || frozen
  // An administrator of the organization alone is not told what the site holds.
  const hush = useLeavesOutHeld()
  const lockLine = fixed ? (
    <AboveRule lower={{ mode: 'lock' }} kind={s.kind} what={s.kind === 'doc' ? undefined : floorText(s, s.effective)} />
  ) : null
  const now = fixed || follow ? s.effective : value
  return (
    <SettingLine
      rowId={rowId}
      settingKey={s.key}
      name={name}
      marks={
        <>
          {forcedForTenant && (
            <Badge variant="secondary" className={badgeWraps}>
              {ts.siteLockedByYou}
            </Badge>
          )}
          {kept && (
            <Badge variant="outline" data-slot="not-in-effect" title={ts.keptHint}>
              {ts.notInEffect}
            </Badge>
          )}
          {/* A row that follows the site says nothing: the section does, once. */}
          {!follow && !fixed && !forcedForTenant && !kept && (
            <span data-slot="own-value" className="text-xs text-muted-foreground">
              {ts.ownValue}
            </span>
          )}
        </>
      }
      changed={managed && dirty}
      undoDisabled={saving}
      onUndo={() => clear()}
      rule={fixed ? undefined : ruleWord(s.kind, lower)}
      value={s.kind === 'doc' ? '' : valueText(s, now)}
      muted={follow || fixed}
      held={fixed}
      help={ts.helps[s.key]}
      message={message}
      foot={
        !managed && (
          <>
            {!frozen && <OwnSave busy={busy} dirty={dirty} onSave={() => void saveAlone()} />}
            {capability.dialog}
          </>
        )
      }
    >
      {!hush && reason && !(fixed && reason.mode === 'lock') && (
        <AboveRule lower={reason} kind={s.kind} size={isSizeKey(s.key)} />
      )}
      {kept && <p className="text-xs text-muted-foreground">{tightened ? ts.overriddenBySite : ts.keptHint}</p>}
      {(!doc || fixed) && (
        <Part label={fixed ? undefined : ts.tenantValue}>
          {fixed ? (
            lockLine
          ) : (
            <div className="grid gap-2">
              <label className="flex min-h-6 w-fit max-w-full items-center gap-2 text-sm pointer-coarse:min-h-11">
                <Switch
                  checked={follow}
                  disabled={busy || (base.follow && follow && onlyRefused)}
                  aria-label={`${name}: ${ts.follow}`}
                  onCheckedChange={(v) => write({ follow: v })}
                />
                <span>{ts.follow}</span>
              </label>
              {/* Following, the value is the layer above's: shown, grayed out and not to be edited. */}
              <div data-slot="value-editor" data-inherited={follow ? '' : undefined}>
                {only !== undefined ? (
                  <OnlyValue
                    name={own?.name ?? ts.choices[s.key]?.[String(follow ? followed : value)]}
                    help={own?.help}
                    muted={follow}
                  />
                ) : (
                  <ValueControl
                    kind={valueKind(s)}
                    value={follow ? s.effective : value}
                    disabled={busy || follow}
                    label={name}
                    choices={hush && looser ? choices?.filter((c) => c === value || !looser(c)) : choices}
                    words={ts.choices[s.key]}
                    entries={LIST_ENTRIES[s.key]}
                    looser={looser}
                    floor={floor}
                    strictness={s.strictness}
                    maxLength={s.key === TERMS_VERSION ? VERSION_MAX : undefined}
                    range={RANGES[s.key]}
                    size={isSizeKey(s.key)}
                    onChange={(v) => write({ value: v })}
                  />
                )}
              </div>
            </div>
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
            only === undefined &&
            floor !== undefined &&
            s.kind !== 'doc' &&
            !(hush && s.kind !== 'limit') &&
            !(Array.isArray(floor) && floor.length === 0) && (
              <p className="text-xs text-muted-foreground" data-slot="rule-floor">
                {s.kind === 'limit' && s.strictness === 'lower' && !locked
                  ? ts.atMost(floorText(s, floor))
                  : ts.stricterThan(floorText(s, floor))}
              </p>
            )}
          {!hush && reason?.note && (
            <p className="text-xs text-muted-foreground [overflow-wrap:anywhere]" data-slot="rule-note">
              {ts.noteOf(reason.note)}
            </p>
          )}
        </Part>
      )}
      {!frozen && (
        <Part label={ts.tenantCanChange}>
          <RuleEditor
            kind={s.kind}
            lower={lower}
            disabled={busy}
            label={`${name}: ${ts.tenantCanChange}`}
            choices={choices}
            words={ts.choices[s.key]}
            strictness={s.strictness}
            size={isSizeKey(s.key)}
            onChange={(l) => write({ lower: l })}
          />
        </Part>
      )}
      {canForce && (
        <div data-slot="site-lock">
          <label className="flex min-h-6 w-fit max-w-full items-center gap-2 text-sm pointer-coarse:min-h-11">
            <Switch
              checked={siteLock}
              disabled={busy || (follow && !siteLock)}
              aria-label={`${name}: ${ts.siteLock}`}
              onCheckedChange={(v) => write({ siteLock: v })}
            />
            <span>{ts.siteLock}</span>
          </label>
        </div>
      )}
    </SettingLine>
  )
}

// The value of a key of ONLY_OWN, in the place of a control: its name, and what it means for the organization.
function OnlyValue({ name, help, muted }: { name?: string; help?: string; muted: boolean }) {
  return (
    <div className="grid gap-0.5" data-slot="only-value">
      <p className={`text-sm [overflow-wrap:anywhere] ${muted ? 'text-muted-foreground' : ''}`}>{name}</p>
      {help && <p className="text-xs text-muted-foreground">{help}</p>}
    </div>
  )
}

// The settings of one group (a tab of the page), as sections: one for each category, with its heading, the head of its
// columns once, and its rows. A link with the category in the address (`param`) scrolls to its section. The rows of every
// section are drawn, so that a refused one is reached where it is. `rowId` is the id the rows give the draft, to count a
// section's changes.
function Grouped<T extends { key: string }>({
  items,
  idPrefix,
  param,
  rowId,
  render,
}: {
  items: T[]
  idPrefix: string
  // The query parameter that holds the category to bring into view in this layer.
  param: string
  rowId: (item: T) => string
  render: (item: T) => ReactNode
}) {
  const draft = useSettingsDraft()
  const [search] = useSearchParams()
  const groups = byCategory(items, (it) => it.key)
  const asked = search.get(param) ?? ''
  const root = useRef<HTMLDivElement>(null)
  // A link to a category brings its section to the top, once, when the page is drawn.
  const target = groups.some(([id]) => id === asked) ? asked : ''
  useEffect(() => {
    if (target === '') return
    root.current?.querySelector<HTMLElement>(`[data-group="${target}"]`)?.scrollIntoView({ block: 'start' })
  }, [target])
  return (
    <OpenRowsProvider>
      <div ref={root} data-slot="setting-layer" className={`@container grid min-w-0 ${SECTION_STACK}`}>
        {groups.map(([id, rows]) => {
          const changed = rows.filter((it) => draft?.changed.has(rowId(it))).length
          return (
            <section
              key={id}
              id={`${idPrefix}-${id}`}
              aria-labelledby={`${idPrefix}-${id}-h`}
              data-slot="setting-group"
              data-group={id}
              className="grid min-w-0 scroll-mt-24 grid-cols-1 gap-1"
            >
              <div className="flex flex-wrap items-baseline gap-x-2">
                <h4 id={`${idPrefix}-${id}-h`} className="text-sm font-semibold">
                  {ts.groups[id] ?? id}
                </h4>
                {changed > 0 && (
                  <span className="pb-fade text-xs font-medium" data-slot="group-changed-note">
                    {ts.groupChanged(changed)}
                  </span>
                )}
              </div>
              {/* The rows' own room at the sides hangs out, so that the names begin where the heading does. */}
              {partsOf(id, rows).map(([part, own]) => (
                <Fragment key={part}>
                  {part && (
                    <h5 className="mt-3 text-xs text-muted-foreground first-of-type:mt-1" data-slot="setting-part">
                      {ts.featureParts[part]}
                    </h5>
                  )}
                  <ul className="-mx-3">{own.map(render)}</ul>
                </Fragment>
              ))}
            </section>
          )
        })}
      </div>
    </OpenRowsProvider>
  )
}

// Whether the site leaves the organization nothing to choose for a setting: it is locked, or its rule allows only what it
// is already.
export function nothingToChoose(s: TenantSetting): boolean {
  if (isLocked(s)) return true
  const all = s.kind === 'boolean' ? [true, false] : s.kind === 'choice' ? (s.choices ?? []) : undefined
  if (!all || ONLY_OWN[s.key] !== undefined) return false
  const open = openChoices<unknown>(all, s, (v, floor) => !isLooser(s.strictness, s.kind, s.choices, v, floor))
  return !hasChoice([...new Set([...open, s.effective])])
}

const inGroup = (key: string, group: SettingGroupId | undefined) => group === undefined || groupOfKey(key) === group

// A block of lines on a quiet ground.
const BLOCK = 'rounded-2xl bg-muted/60 p-1.5 dark:bg-muted/40'

// The settings of one section: what is asked for most, and the rest under one line.
export function SectionSettings({ id }: { id: AdminSection }) {
  const q = useSiteSettings()
  if (q.isPending) return <SettingsTableSkeleton groups={[5]} />
  if (q.isError) return <ErrorState error={q.error} message={ts.loadFailed} onRetry={() => void q.refetch()} />
  const own = siteRows(q.data.settings).filter((s) => placeOf(s.key) === id)
  const order = SETTING_PLACES[id]!.common
  const first = order.flatMap((k) => own.filter((s) => s.key === k))
  const rest = byCategory(
    own.filter((s) => !order.includes(s.key)),
    (s) => s.key,
  )
  const row = (s: SiteSetting) => (
    <SiteRow quiet key={`${s.key}:${JSON.stringify(s.site)}`} s={s} forced={siteForced(q.data.settings)} />
  )
  const n = rest.reduce((a, [, r]) => a + r.length, 0)
  // Few are one line of their own; many are a line for each subject, and what is alone in its subject is under "more".
  const many = rest.length > 1 && n > 8
  const alone = many ? rest.filter(([, rows]) => rows.length === 1).flatMap(([, rows]) => rows) : []
  const beside = first.length + alone.length <= 6 ? alone : []
  const folds: [string, string, SiteSetting[]][] = many
    ? rest
        .filter(([, rows]) => rows.length > 1)
        .map(([c, rows]) => [c, FOLD_NAMES[`${id}.${c}`] ?? ts.groups[c] ?? c, rows])
    : []
  const others = many ? (beside.length > 0 ? [] : alone) : rest.flatMap(([, rows]) => rows)
  if (others.length > 1) folds.push(['more', '更多选项', others])
  return (
    <OpenRowsProvider single>
      <div className="@container grid max-w-2xl gap-4">
        <ul className={BLOCK}>
          {first.map(row)}
          {beside.map(row)}
          {others.length === 1 && row(others[0]!)}
        </ul>
        {folds.length > 0 && (
          <ul className={BLOCK}>
            {folds.map(([c, name, rows]) => (
              <Fold key={c} name={name}>
                {rows.map(row)}
              </Fold>
            ))}
          </ul>
        )}
      </div>
    </OpenRowsProvider>
  )
}

function plainValue(s: SiteSetting, v: unknown): string {
  if (Array.isArray(v) && v.length === 1 && v[0] === '*') return '全部'
  const said = valueText(s, v)
  if (said === '*') return '全部'
  if (said === 'ip_account') return 'IP 和账号'
  return /^\d+$/.test(said) && /days/i.test(s.key)
    ? `${said} 天`
    : /^\d+$/.test(said) && /minutes$/i.test(s.key)
      ? `${said} 分钟`
      : said
}

const FOLD_NAMES: Record<string, string> = {
  'security.signin': '登录保护',
  'security.apps': 'PetalBook 应用',
  'storage.storage': '仓库与服务器空间',
  'storage.connections': '连接',
  'tenants.features': '组织可自行配置的功能',
  'tenants.quota': '每个组织的上限',
  'audit.audit': '审计记录的范围与保留',
}

function Fold({ name, children }: { name: string; children: ReactNode }) {
  const [open, setOpen] = useState(false)
  return (
    <li>
      <button
        type="button"
        aria-expanded={open}
        data-slot="fold"
        onClick={() => setOpen(!open)}
        className="flex min-h-12 w-full cursor-pointer items-center gap-3 rounded-xl px-3 text-left text-[0.9375rem]/5 outline-none hover:bg-background/80 focus-visible:ring-2 focus-visible:ring-ring/50"
      >
        <span className="flex-1">{name}</span>
        <ChevronDown
          aria-hidden="true"
          className={`size-4 text-muted-foreground/50 transition-transform duration-base ease-move ${open ? 'rotate-180' : ''}`}
        />
      </button>
      <Reveal open={open}>{open && <ul className="mx-1 mb-1.5 rounded-xl bg-background py-1">{children}</ul>}</Reveal>
    </li>
  )
}

export function TenantLayer({
  tenant,
  name,
  isSite,
  group,
}: {
  tenant: string
  name: string
  isSite: boolean
  group?: SettingGroupId
}) {
  const q = useTenantSettings(tenant)
  const leavesOut = useLeavesOutHeld()
  if (q.isPending) return <SettingsTableSkeleton groups={[7, 3]} />
  if (q.isError) return <ErrorState error={q.error} message={ts.loadFailed} onRetry={() => void q.refetch()} />
  const items = tenantRows(q.data.settings).filter((s) => inGroup(s.key, group) && !(leavesOut && nothingToChoose(s)))
  if (items.length === 0) return leavesOut ? <SettingsNote>{ts.nothingHere}</SettingsNote> : null
  return (
    <SettingsSection
      title={ts.tenantLayer(name)}
      id="settings-tenant-heading"
      description={isSite ? `${ts.tenantLead} ${ts.siteLockHelp}` : ts.tenantLead}
      help={
        // Who sees only what they may change is not told of the rest.
        leavesOut ? undefined : (
          <div className="grid gap-2">
            {!isSite && <p>{ts.help}</p>}
            <p>{ts.tenantHelp}</p>
          </div>
        )
      }
    >
      {/* A site-only setting the site may set for one tenant is in the list too; its own editor comes later. */}
      <Grouped
        items={items}
        idPrefix="tenant"
        param={isSite ? 'tenantCategory' : 'category'}
        rowId={(s) => `tenant:${tenant}:${s.key}`}
        render={(s) => (
          <TenantRow
            key={`${tenant}:${s.key}:${JSON.stringify([s.site, s.tenant])}`}
            tenant={tenant}
            org={name}
            s={s}
            isSite={isSite}
            forced={tenantForced(q.data.settings)}
          />
        )}
      />
    </SettingsSection>
  )
}

// The settings, layer by layer, one group of them (a tab of the page) at a time. A site administrator sees the site's
// layer and, with tenants on, the layer of a tenant they pick (in the address, so it stays when the tab changes); a tenant
// administrator sees their own tenant's layer, with what the site above has locked or restricted marked on each setting.
// A group saves as one: a changed row is marked, and one bar at the bottom saves them all. The secrets belong to the
// "records" group (they are for the mail and the services), the organization's logo to the "people" one.
export function SettingsPanel({ group }: { group: SettingGroupId }) {
  const me = useSession().data?.user
  const isSite = useAcrossSite()
  const tenancy = useTenancy(isSite)
  const [search, setSearch] = useSearchParams()
  // `?tenant=` with nothing after it is the whole site picked on purpose; no `tenant` at all is the person's own organization.
  const picked = search.get('tenant')
  // In a tenant's scope the tenant is that one, whoever the person is.
  const scope = useScope()
  const own = scope ? undefined : ownTenantOf(me)
  const scoped = useTenant(scope)
  const tenantId = scope ?? (isSite ? (picked ?? own?.id ?? '') : (own?.id ?? ''))
  // The name of an organization that is picked is read on its own: no list of all of them is held.
  const named = useTenant(!scope && isSite && tenantId !== '' && tenantId !== own?.id ? tenantId : null)
  // The name of one just picked is known before it is read (the pick had it).
  const [justPicked, setJustPicked] = useState<{ id: string; name: string } | null>(null)
  const tenantName =
    (scope
      ? scoped.data?.name
      : tenantId === own?.id
        ? (own?.name ?? named.data?.name)
        : (named.data?.name ?? (justPicked?.id === tenantId ? justPicked.name : ''))) ?? ''
  // Picking is offered where there is more than one organization to pick from.
  const pickable = isSite && !!tenancy.data && tenancy.data.tenants > 1
  const onPick = (id: string, name: string) => {
    setJustPicked({ id, name })
    const next = new URLSearchParams(search)
    next.set('tenant', id)
    setSearch(next, { replace: true })
  }
  return (
    <SettingsDraft className={`grid ${SECTION_STACK}`} organization={tenantId}>
      {pickable && <TenantPicker value={tenantId} name={tenantName} onPick={onPick} />}
      {/* Keyed: nothing shown or asked for one organization is another's. What is the picked one's goes in here. */}
      <Fragment key={tenantId}>
        {/* The default organization has no layer of its own (it follows the site's): the site's page shows the site's
            layer alone for a site administrator whose own it is, and the note when it is asked for by name. */}
        {tenantId === HOME_TENANT
          ? picked === HOME_TENANT && <DefaultSettings link={false} />
          : tenantId && <TenantLayer tenant={tenantId} name={tenantName ?? ''} isSite={isSite} group={group} />}
        {tenantId && group === 'people' && <TenantLogo tenant={tenantId} name={tenantName ?? ''} />}
        {tenantId && group === 'records' && <SecretsSection tenant={tenantId} name={tenantName ?? ''} />}
      </Fragment>
    </SettingsDraft>
  )
}

// The groups of a tenant's settings where they are not tabs of the console (a tenant's page, `/admin/tenants/<id>/settings`):
// the same groups as a strip in the page, the one on show in the address (`group`). With changes, leaving the group asks
// first, and what was changed is given up.
export function TenantSettings({ tenant, name, intro }: { tenant: string; name: string; intro?: ReactNode }) {
  const [search] = useSearchParams()
  const asked = search.get('group') ?? undefined
  // The older address names a category (`?tenantCategory=`): its group.
  const category = search.get('tenantCategory') ?? search.get('category')
  const group = isGroupId(asked) ? asked : category ? groupOfCategory(category) : GROUP_IDS[0]
  return (
    // Another group is another draft: the leave check (draft.tsx) asks first, and what was changed is given up.
    <SettingsDraft key={group} className="grid gap-6">
      {intro}
      <GroupStrip group={group} search={search} />
      {group === 'people' && <TenantLogo tenant={tenant} name={name} />}
      <TenantLayer tenant={tenant} name={name} isSite group={group} />
      {group === 'records' && <SecretsSection tenant={tenant} name={name} />}
    </SettingsDraft>
  )
}

function GroupStrip({ group, search }: { group: SettingGroupId; search: URLSearchParams }) {
  const to = (id: string) => {
    const next = new URLSearchParams(search)
    next.set('group', id)
    return `?${next.toString()}`
  }
  return (
    <AdminTabs
      label={ts.groupsLabel}
      active={group}
      replace
      tabs={GROUP_IDS.map((id) => ({ key: id, label: ts.groupTabs[id], to: to(id) }))}
    />
  )
}
