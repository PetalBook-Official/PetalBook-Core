import { AttachmentTypesValue } from './AttachmentTypes'
import { t } from '@/i18n'
import { typeWords } from '@/lib/typeWords'
import { tsec } from '@/i18n/security'
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import { ChevronDown, Lock, Plus, RotateCcw, Save, ShieldAlert, ShieldCheck } from 'lucide-react'
import { useAssetsChoices } from './assetsChoices'
import { usePutSetting, useTermsCounts, type TermsLayerAsk } from '@/api/admin'
import type { SettingKind, SettingLower, SiteSetting, Strictness, TenantSetting } from '@/api/types'
import { FormNotice } from '@/components/auth/Field'
import { ChangedMark } from './settings/Changed'
import { hasChoice, isLocked, openChoices, useLeavesOutHeld } from '@/lib/siteLimit'
import { Badge, badgeWraps } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { NativeSelect } from '@/components/ui/native-select'
import { Segmented, type SegmentedOption } from '@/components/ui/segmented'
import { SizeInput } from '@/components/ui/size-input'
import { amount, UsualValue } from './settings/UsualValue'
import { isTime, UNITS, USUAL, ZERO_IS_NONE } from './settings/units'
import { SIZE_UNIT_BYTES, formatBytes, isSizeKey } from '@/lib/bytes'
import { Switch } from '@/components/ui/switch'
import { Textarea } from '@/components/ui/textarea'
import { widening, type Forced } from '@/components/sharing/widening'
import { tt } from '@/i18n/tenants'
import type { Question } from '@/components/sharing/widening'
import { needsCapabilityConfirm, useCapabilityConfirm } from './CapabilityConfirm'
import { isLooser } from '@/api/strictness'
import { CAPTCHA_TENANT_FORMS, CaptchaContextsEditor } from './CaptchaContextsEditor'
import {
  settingError,
  useDraftRow,
  useRowEdit,
  useSettingsDraft,
  type RowMessage,
  type RowResult,
} from './settings/draft'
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
const CAPTCHA_KEY = 'captcha.contexts'
const DOC_EDITORS = new Set([CAPTCHA_KEY])

// What a tenant's own layer writes of a value: for the captcha, only the forms an organization may ask (the invitation
// and the setup are the site's, and the server refuses them).
function forTenant(key: string, value: unknown): unknown {
  if (key !== 'captcha.contexts' || !value || typeof value !== 'object') return value
  const doc = value as Record<string, unknown>
  return Object.fromEntries(CAPTCHA_TENANT_FORMS.filter((f) => doc[f] !== undefined).map((f) => [f, doc[f]]))
}

// The most characters of a rule's note.
export const NOTE_MAX = 200

// The end of a name that a line may not be broken inside: its last word, or its last letter where there are no spaces.
const lastWord = (name: string) => /(?:[A-Za-z0-9'’-]+|[\s\S])[)）.:]*$/.exec(name)?.[0] ?? name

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
  settingKey,
  say,
  usual,
  blocked,
  onChange,
}: {
  // Of a number: the setting's key (its unit), a value in words, the usual values to offer and why one may not be picked.
  settingKey: string
  say: (v: unknown) => string
  usual?: readonly (number | null)[]
  blocked?: (v: number | null) => string | undefined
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
      return (
        <UsualValue
          value={typeof value === 'number' || value === undefined ? value : null}
          usual={usual ?? USUAL[settingKey]}
          say={say}
          unit={UNITS[settingKey]}
          size={size}
          label={label}
          disabled={disabled}
          invalid={!!looser?.(value)}
          range={range}
          max={typeof floor === 'number' && strictness === 'lower' ? floor : undefined}
          min={typeof floor === 'number' && strictness === 'higher' ? Math.max(floor, range?.[0] ?? floor) : undefined}
          blocked={blocked}
          onChange={onChange}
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
  settingKey,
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
  // The setting, for the unit of a maximum and for "shorter" where it counts time.
  settingKey: string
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
  // The field for a note is there once it is asked for, or where one is written; it stays while it is being emptied.
  const [noting, setNoting] = useState(!!lower.note)
  if (!noting && lower.note) setNoting(true)
  const asked = useRef(false)
  const unit = UNITS[settingKey]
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
      ? [
          {
            value: 'tighten',
            label: isTime(settingKey) && strictness === 'lower' ? ts.modes.shorter : ts.modes.tighten,
            description: ts.modeHelp.tighten,
          },
        ]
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
            {!size && unit && (
              <span aria-hidden="true" data-slot="unit" className="shrink-0 text-sm text-muted-foreground">
                {ts.unitWords[unit]}
              </span>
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
      <Reveal open={lower.mode !== 'allow' && !noting}>
        {lower.mode !== 'allow' && !noting && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="-ml-2.5 text-muted-foreground"
            data-slot="add-note"
            disabled={disabled}
            onClick={() => {
              asked.current = true
              setNoting(true)
            }}
          >
            <Plus aria-hidden="true" />
            {ts.addNote}
          </Button>
        )}
      </Reveal>
      <Reveal open={lower.mode !== 'allow' && noting}>
        {lower.mode !== 'allow' && noting && (
          <Input
            ref={(el: HTMLInputElement | null) => {
              if (!el || !asked.current) return
              asked.current = false
              el.focus()
            }}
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
// `asked`: a row to open as the page is drawn, and again when another is asked for.
export function OpenRowsProvider({
  single = false,
  asked,
  children,
}: {
  single?: boolean
  asked?: string
  children: ReactNode
}) {
  const [open, setOpen] = useState<ReadonlySet<string>>(() => new Set(asked ? [asked] : []))
  const [seen, setSeen] = useState(asked)
  if (seen !== asked) {
    setSeen(asked)
    if (asked) setOpen(new Set([asked]))
  }
  const store = useSettingsDraft()?.store
  const set = useCallback(
    (id: string, on: boolean) =>
      setOpen((o) => {
        if (o.has(id) === on) return o
        // A row that says why it was refused stays open beside the next one.
        const kept = on && single ? [...o].filter((x) => store?.message(x)?.tone === 'error') : o
        const next = new Set(kept)
        if (on) next.add(id)
        else next.delete(id)
        return next
      }),
    [single, store],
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
  edits,
  children,
}: {
  rowId: string
  settingKey: string
  // The setting of the server a line of a form edits, where the line is not named by it.
  edits?: string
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
      data-edits={edits}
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
            {soft && control && folds ? name.slice(0, -lastWord(name).length) : name}
            {soft && control && folds && (
              // The arrow goes to a second line only together with the last word.
              <span className="whitespace-nowrap">
                {lastWord(name)}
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
              </span>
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
                <span className="line-clamp-3 min-w-0">{typeof value === 'string' ? breakable(value) : value}</span>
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
export function Part({ label, children }: { label?: string; children: ReactNode }) {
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

// Who the next level below a setting is, as the question of whether they may change it.
export function levelLabel(s: { key: string; layers: readonly string[] }, atTenant: boolean): string {
  const space = s.layers.includes('space')
  const person = s.layers.includes('person')
  if (!atTenant) return s.layers.includes('tenant') || (!space && !person) ? ts.canChange : ts.levels(space, person)
  if (space !== person) return ts.levels(space, person)
  // A key of sharing or publishing with no level of its own below still binds the spaces.
  return !space && /^(sharing|publishing|attachments)\./.test(s.key) ? ts.levels(true, false) : ts.tenantCanChange
}

// The rule for the layers below in the words of its choice; none for the usual one.
export function ruleWord(kind: string, lower: SettingLower): string | undefined {
  if (lower.mode === 'allow') return undefined
  if (lower.mode !== 'restrict') return ts.marks[lower.mode]
  return kind === 'boolean' ? ts.marks.restrictOff : kind === 'limit' ? ts.marks.restrictMax : ts.marks.restrict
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

// What a line adds to a plain one (the sign-in settings', settings/signinRows.tsx).
export interface RowExtra {
  help?: string
  // The value in words, and its control, in place of the usual ones.
  words?: (value: unknown) => string
  editor?: (value: unknown, write: (v: unknown) => void, disabled: boolean) => ReactNode
  // Under the open line, and under the line whether it is open or not.
  note?: (value: unknown, message: RowMessage | null | undefined) => ReactNode
  below?: (value: unknown) => ReactNode
  // Asked before the change is sent, and the entry of the page that has to be sent first.
  ask?: (value: unknown) => Question | null
  after?: () => string | undefined
  // Another setting leaves this one nothing to do: its controls are grayed.
  shut?: boolean
}

// One setting at the site layer: its value and the rule for everything below. Another page may show one with its own
// words (title, help, the label of the value). Under a SettingsDraft the page saves the row; alone it has a Save button.
export function SiteRow({
  s,
  quiet = false,
  title,
  help,
  label,
  forced,
  extra,
}: {
  s: SiteSetting
  extra?: RowExtra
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
    extra?.after,
    () => extra?.ask?.(value) ?? widening(s.key, s.site, { value, lower }, undefined, forced),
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
  const shut = !!s.site.fromFlag || busy || !!extra?.shut
  const editor = extra?.editor ? (
    extra.editor(value, changeValue, shut)
  ) : (
    <ValueControl
      settingKey={s.key}
      say={(v) => floorText(s, v)}
      kind={valueKind(s)}
      value={value}
      disabled={shut}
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
      value={
        doc && !DOC_EDITORS.has(s.key)
          ? ''
          : (extra?.words?.(value) ?? (doc ? floorText(s, value) : quiet ? plainValue(s, value) : valueText(s, value)))
      }
      control={onLine ? editor : undefined}
      help={help ?? extra?.help ?? ts.helps[s.key]}
      message={message}
      foot={
        <>
          {extra?.below?.(value)}
          {!managed && (
            <>
              <OwnSave busy={busy} dirty={dirty} onSave={() => void saveAlone()} />
              {capability.dialog}
            </>
          )}
        </>
      }
    >
      {(parts || ruled || extra?.note) && (
        <>
          {parts && (
            <Part>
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
          {extra?.note?.(value, message)}
          {ruled && (
            <Part label={levelLabel(s, false)}>
              {s.ownPeopleOnly ? (
                <p className="text-xs text-muted-foreground" data-slot="own-people-only">
                  {ts.ownPeopleOnly}
                </p>
              ) : (
                <RuleEditor
                  settingKey={s.key}
                  kind={s.kind}
                  lower={lower}
                  disabled={busy}
                  label={`${name}: ${levelLabel(s, false)}`}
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

const capitalized = (words: string) => words.charAt(0).toUpperCase() + words.slice(1)

// The forms a captcha is asked of, by name.
function captchaWords(v: unknown): string {
  const doc = (v ?? {}) as Record<string, { on?: boolean } | undefined>
  const on = Object.entries(tsec.captcha.context)
    .filter(([form]) => doc[form]?.on)
    .map(([, name]) => name)
  return on.length === 0 ? ts.notSet : on.join(t.files.types.sep)
}

// A value in words, for "at least as strict as …".
function floorText(s: { key: string; kind: SettingKind }, v: unknown): string {
  // Nothing and zero do not mean "no limit" for every number.
  const own = ts.emptyValues[s.key]
  if ((v === null || v === undefined) && own?.none) return own.none
  if (v === 0 && own?.zero) return own.zero
  if (v === null || v === undefined) return ts.none
  if (typeof v === 'boolean') return v ? ts.on : ts.off
  if (s.key === TYPES_KEY && Array.isArray(v))
    return v.includes('*') ? ts.types.all : capitalized(typeWords(v as string[]))
  if (s.key === CAPTCHA_KEY) return captchaWords(v)
  if (Array.isArray(v)) return v.map((x) => ts.choices[s.key]?.[x] ?? x).join(', ')
  if (typeof v === 'number' && isSizeKey(s.key)) return formatBytes(v)
  if (typeof v === 'number') return amount(UNITS[s.key], v)
  return ts.choices[s.key]?.[String(v)] ?? String(v)
}

// An address too long for its line is broken before its "@" rather than in the middle of a word.
function breakable(value: string): ReactNode {
  const at = value.indexOf('@')
  if (at < 1) return value
  return (
    <>
      {value.slice(0, at)}
      <wbr />
      {value.slice(at)}
    </>
  )
}

// The value a line shows: the same words, and what is empty said as such.
function valueText(s: { key: string; kind: SettingKind }, v: unknown): string {
  if (s.kind === 'text' ? !v : s.kind === 'list' && Array.isArray(v) && v.length === 0) return ts.notSet
  return floorText(s, v)
}

// The value a line of a settings tab shows: the same words, and "all" for a list that holds every entry.
function plainValue(s: { key: string; kind: SettingKind }, v: unknown): string {
  if (Array.isArray(v) && v.length === 1 && v[0] === '*') return ts.values.all
  const said = valueText(s, v)
  return said === '*' ? ts.values.all : said
}

const LOCK: SettingLower = { mode: 'lock' }

// One setting at a tenant's layer, with what the site above says about it.
// What forces every space of the site open, for the questions before a limit is loosened.
export function siteForced(all: SiteSetting[]): Forced {
  const of = (key: string) => all.find((x) => x.key === key)?.site
  const d = of('sharing.spaceDefault')
  return {
    value: d?.lower.mode === 'lock' ? d.value : null,
    maxOpen: of('sharing.maxOpen')?.value,
    maxEdit: of('sharing.maxEdit')?.value,
  }
}

// The same for one organization: forced by the site (for it, or for everyone), else by its own rule.
export function tenantForced(all: TenantSetting[]): Forced {
  const of = (key: string) => all.find((x) => x.key === key)
  const d = of('sharing.spaceDefault')
  const locked = d?.tenant?.siteLocked || d?.site.lower.mode === 'lock' || d?.tenant?.lower?.mode === 'lock'
  return {
    value: locked ? d?.effective : null,
    maxOpen: of('sharing.maxOpen')?.effective,
    maxEdit: of('sharing.maxEdit')?.effective,
  }
}

export function TenantRow({
  tenant,
  org,
  s,
  isSite,
  forced,
  extra,
}: {
  // A control and words of its own for the value (the third-party lines'), and an entry of the page that has to be
  // sent first where the value is switched off.
  extra?: Pick<RowExtra, 'editor' | 'words' | 'after'>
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
    (follow ? s.effective : value) === false ? extra?.after : undefined,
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
  // A number above a maximum, or looser than a minimum, cannot be picked: why, for each usual value.
  const most = reason?.mode === 'restrict' ? reason.max : undefined
  const blocked = (n: number | null) => {
    if (looser?.(n)) return ts.looserBlocked
    const unlimited = n === null || (n === 0 && ts.emptyValues[s.key]?.zero !== undefined && !ZERO_IS_NONE.has(s.key))
    return most !== undefined && (unlimited || n! > most) ? ts.overMax(floorText(s, most)) : undefined
  }
  // No limit is written as nothing, which follows the level above: offered only where that has none. One who is not told
  // what the site holds has no value to look at that cannot be picked.
  const usual = USUAL[s.key]?.filter(
    (n) => (n !== null || (follow ? s.effective : followed) === null) && !(hush && blocked(n) !== undefined),
  )
  return (
    <SettingLine
      soft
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
      value={
        extra?.words?.(now) ??
        (DOC_EDITORS.has(s.key) ? floorText(s, forTenant(s.key, now)) : s.kind === 'doc' ? '' : plainValue(s, now))
      }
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
        <Part>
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
                {extra?.editor ? (
                  extra.editor(follow ? s.effective : value, (v) => write({ value: v }), busy || follow)
                ) : only !== undefined ? (
                  <OnlyValue
                    name={own?.name ?? ts.choices[s.key]?.[String(follow ? followed : value)]}
                    help={own?.help}
                    muted={follow}
                  />
                ) : (
                  <ValueControl
                    settingKey={s.key}
                    say={(v) => floorText(s, v)}
                    usual={usual}
                    blocked={blocked}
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
        <Part label={levelLabel(s, true)}>
          <RuleEditor
            settingKey={s.key}
            kind={s.kind}
            lower={lower}
            disabled={busy}
            label={`${name}: ${levelLabel(s, true)}`}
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

// Whether the site leaves the organization nothing to choose for a setting: it is locked, or its rule allows only what it
// is already.
export function nothingToChoose(s: TenantSetting): boolean {
  if (isLocked(s)) return true
  const all = s.kind === 'boolean' ? [true, false] : s.kind === 'choice' ? (s.choices ?? []) : undefined
  if (!all || ONLY_OWN[s.key] !== undefined) return false
  const open = openChoices<unknown>(all, s, (v, floor) => !isLooser(s.strictness, s.kind, s.choices, v, floor))
  return !hasChoice([...new Set([...open, s.effective])])
}
