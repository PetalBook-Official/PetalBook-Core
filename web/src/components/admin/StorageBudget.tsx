import { useId, useRef, useState, type FormEvent } from 'react'
import { ChevronDown, TriangleAlert } from 'lucide-react'
import { toast } from 'sonner'
import { usePressureSettings, useSavePressureSettings, useStoragePressure } from '@/api/admin'
import { ApiError } from '@/api/client'
import type { PressureBand, PresetName, StorageAdvancedDoc, StoragePressure } from '@/api/types'
import { FormMessage } from '@/components/auth/Field'
import { ErrorState, PageFallback, Spinner } from '@/components/common'
import { SettingsRow, SettingsRows, SettingsSection } from '@/components/settings/SettingsParts'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { NativeSelect } from '@/components/ui/native-select'
import { Switch } from '@/components/ui/switch'
import { tp } from '@/i18n/pressure'
import { formatBytes } from '@/lib/bytes'
import {
  budgetParts,
  draftOf,
  effectiveBudget,
  parseBudget,
  patchOf,
  PRESET_NAMES,
  shownByHand,
  shownValue,
  type AdvancedDraft,
  type BudgetUnit,
  type FieldKey,
} from '@/lib/storagePressure'
import { absoluteTime, relativeTime } from '@/lib/time'
import { useAcrossSite } from './TenantScope'

// The site's storage budget and the pressure controller (docs/api.md, "Storage pressure"): where the server stands, the
// one number that sets how much disk it may use, what it reclaimed and will reclaim next, and, folded away, the
// advanced settings. Site administrators only: the server answers nobody else, and says nothing of it to anyone else.
export function StorageBudget() {
  const site = useAcrossSite()
  return site ? <Budget /> : null
}

// What each band looks like: a badge and the colour of the bar. Always with the band's name beside it.
const TONE: Record<PressureBand, { badge: string; fill: string }> = {
  normal: {
    badge: 'bg-emerald-100 text-emerald-900 dark:bg-emerald-950 dark:text-emerald-200',
    fill: 'bg-emerald-500',
  },
  elevated: { badge: 'bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-200', fill: 'bg-amber-500' },
  high: { badge: 'bg-orange-100 text-orange-900 dark:bg-orange-950 dark:text-orange-200', fill: 'bg-orange-500' },
  critical: { badge: 'bg-destructive/15 text-destructive', fill: 'bg-destructive' },
}

const percent = (n: number) => `${Math.round(n * 100)}%`

function explain(e: unknown): string {
  return e instanceof ApiError ? e.message || tp.failed : tp.failed
}

function Budget() {
  const pressure = useStoragePressure()
  const settings = usePressureSettings()
  if (pressure.isPending) return <PageFallback />
  if (pressure.isError)
    return (
      <ErrorState message={`${tp.loadFailed}: ${pressure.error.message}`} onRetry={() => void pressure.refetch()} />
    )
  const p = pressure.data
  const adv = settings.data?.advanced
  return (
    <div className="grid min-w-0 gap-8" data-slot="storage-budget" data-band={p.band}>
      <Status p={p} />
      <BudgetForm
        key={`${settings.isSuccess}-${settings.data?.siteBudget ?? 'disk'}`}
        p={p}
        saved={settings.data?.siteBudget ?? null}
        ready={settings.isSuccess}
      />
      <div className="grid min-w-0 gap-8 @3xl:grid-cols-2">
        <Recent p={p} />
        <Next p={p} />
      </div>
      {p.waits && <Waits p={p} />}
      {p.partialSync && p.partialSync.length > 0 && <PartialSync p={p} />}
      {adv && <Advanced doc={adv} />}
    </div>
  )
}

// --- where the server stands ---

function Status({ p }: { p: StoragePressure }) {
  const budget = effectiveBudget(p)
  const share = budget > 0 ? p.usedBytes / budget : 0
  const limitedByDisk = budget < p.budget.bytes
  const tone = TONE[p.band]
  const used = (Object.keys(tp.used) as (keyof typeof tp.used)[]).map((k) => ({ k, bytes: p.used[k] }))
  return (
    <SettingsSection title={tp.title} description={tp.intro}>
      {p.band === 'critical' && <CriticalNotice p={p} />}
      <div className="grid gap-3 rounded-lg border p-4" data-slot="storage-pressure">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <span
            data-slot="storage-band"
            className={`inline-flex h-6 items-center rounded-md px-2 text-xs font-medium ${tone.badge}`}
          >
            {tp.bands[p.band]}
          </span>
          <span className="text-sm font-medium">{tp.pressure(percent(p.pressure))}</span>
          <span className="text-xs text-muted-foreground">{tp.since(absoluteTime(p.since))}</span>
        </div>
        <p className="text-xs text-muted-foreground">{tp.bandDoes[p.band]}</p>
        <Meter share={share} fill={tone.fill} />
        <p className="text-sm">
          {tp.usedOf(formatBytes(p.usedBytes), formatBytes(budget))}
          {limitedByDisk && (
            <span className="block text-xs text-muted-foreground">{tp.diskLimits(formatBytes(budget))}</span>
          )}
        </p>
        {p.mode === 'manual' && <p className="text-xs text-muted-foreground">{tp.manualMode}</p>}
        {p.slowed && <p className="text-xs text-muted-foreground">{tp.slowed}</p>}
        <h4 className="pt-1 text-xs font-medium text-muted-foreground">{tp.usedTitle}</h4>
        <dl className="grid grid-cols-2 gap-x-4 gap-y-2 @xl:grid-cols-3" data-slot="storage-used">
          {used.map(({ k, bytes }) => (
            <Fact key={k} label={tp.used[k]} value={formatBytes(bytes)} />
          ))}
        </dl>
        <dl className="grid grid-cols-2 gap-x-4 gap-y-2 border-t pt-3 @xl:grid-cols-3">
          <Fact label={tp.facts.diskFree} value={formatBytes(p.diskFreeBytes)} />
          <Fact label={tp.facts.reserve} value={formatBytes(p.reserveBytes)} />
          <Fact label={tp.facts.cacheCap} value={formatBytes(p.attachmentCacheCapBytes)} />
        </dl>
      </div>
    </SettingsSection>
  )
}

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="text-sm font-medium break-words">{value}</dd>
    </div>
  )
}

// The bar of what is used against what counts as the budget.
function Meter({ share, fill }: { share: number; fill: string }) {
  const pct = Math.min(100, Math.max(0, share * 100))
  return (
    <div
      role="meter"
      aria-label={tp.meterLabel}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(pct)}
      className="h-3 w-full overflow-hidden rounded-full bg-muted"
    >
      <div className={`h-full rounded-full ${fill}`} style={{ width: `${pct}%` }} />
    </div>
  )
}

// What a site administrator is told when the band is critical: the real cause the others never see.
function CriticalNotice({ p }: { p: StoragePressure }) {
  const tenants = p.top?.tenants ?? []
  const spaces = p.top?.spaces ?? []
  return (
    <div
      role="alert"
      data-slot="storage-critical"
      className="grid gap-2 rounded-lg border border-destructive/40 bg-destructive/10 p-4 text-sm text-destructive"
    >
      <p className="flex items-start gap-2 font-medium">
        <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
        <span className="min-w-0 break-words">
          {tp.critical.title}
          <span className="block font-normal">{tp.critical.body(percent(p.pressure))}</span>
        </span>
      </p>
      {(tenants.length > 0 || spaces.length > 0) && (
        <div className="grid gap-2 @xl:grid-cols-2">
          <TopList title={`${tp.critical.top}: ${tp.critical.topTenants}`} rows={tenants} />
          <TopList title={`${tp.critical.top}: ${tp.critical.topSpaces}`} rows={spaces} />
        </div>
      )}
    </div>
  )
}

function TopList({ title, rows }: { title: string; rows: { name: string; bytes: number }[] }) {
  if (rows.length === 0) return null
  return (
    <div className="min-w-0">
      <h4 className="text-xs font-medium">{title}</h4>
      <ul className="mt-1 grid gap-0.5 text-xs">
        {rows.slice(0, 5).map((r, i) => (
          <li key={`${r.name}${i}`} className="flex justify-between gap-3">
            <span className="min-w-0 break-words">{r.name}</span>
            <span className="shrink-0 tabular-nums">{formatBytes(r.bytes)}</span>
          </li>
        ))}
      </ul>
    </div>
  )
}

// --- the budget ---

function BudgetForm({ p, saved, ready }: { p: StoragePressure; saved: number | null; ready: boolean }) {
  const b = tp.budget
  const save = useSavePressureSettings()
  const parts = budgetParts(saved)
  const [value, setValue] = useState(parts.value)
  const [unit, setUnit] = useState<BudgetUnit>(parts.unit)
  const [error, setError] = useState('')
  const messageRef = useRef<HTMLParagraphElement>(null)

  const put = async (bytes: number | null) => {
    setError('')
    try {
      await save.mutateAsync({ siteBudget: bytes })
      if (bytes === null) {
        setValue('')
        setUnit('GiB')
      }
      toast.success(b.saved)
    } catch (err) {
      setError(explain(err))
    }
  }
  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (save.isPending) return
    const bytes = parseBudget(value, unit)
    if (bytes === undefined) return setError(b.invalid)
    if (bytes === saved) {
      setError('')
      return void toast(b.unchanged)
    }
    void put(bytes)
  }
  const current = p.budget.fromDisk ? b.fromDiskWith(formatBytes(p.budget.bytes)) : formatBytes(p.budget.bytes)
  return (
    <SettingsSection title={b.title} description={b.help}>
      <form className="grid gap-3" onSubmit={submit} noValidate>
        <p className="text-sm" data-slot="storage-budget-current">
          <span className="text-muted-foreground">{b.current}: </span>
          <span className="font-medium">{current}</span>
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <Input
            aria-label={b.label}
            inputMode="decimal"
            autoComplete="off"
            value={value}
            placeholder={b.placeholder}
            onChange={(e) => setValue(e.target.value)}
            className="w-40 max-w-full pointer-coarse:h-11"
            aria-invalid={error !== '' || undefined}
          />
          <NativeSelect
            aria-label={b.unit}
            value={unit}
            onChange={(e) => setUnit(e.target.value as BudgetUnit)}
            wrapperClassName="w-24"
            className="pointer-coarse:h-11"
          >
            <option value="GiB">GiB</option>
            <option value="TiB">TiB</option>
          </NativeSelect>
          <Button type="submit" disabled={save.isPending || !ready} className="pointer-coarse:h-11">
            {save.isPending && <Spinner />}
            {b.save}
          </Button>
          <Button
            type="button"
            variant="outline"
            disabled={save.isPending || !ready || saved === null}
            onClick={() => void put(null)}
            className="pointer-coarse:h-11"
          >
            {b.useDisk}
          </Button>
        </div>
        <FormMessage focusRef={messageRef}>{error}</FormMessage>
      </form>
      <dl className="grid grid-cols-2 gap-x-4 gap-y-2 @xl:grid-cols-3">
        <Fact label={b.allocated} value={formatBytes(p.allocatedBytes)} />
      </dl>
      {p.overcommitted && (
        <p
          role="status"
          data-slot="storage-overcommit"
          className="flex items-start gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-sm text-amber-900 dark:text-amber-200"
        >
          <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          <span className="min-w-0 break-words">
            {b.overcommit(formatBytes(p.allocatedBytes), formatBytes(p.budget.bytes))}
          </span>
        </p>
      )}
    </SettingsSection>
  )
}

// --- what was reclaimed, and what is next ---

const stepName = (step: string): string =>
  Object.hasOwn(tp.steps, step) ? (tp.steps as Record<string, string>)[step] : step

function Recent({ p }: { p: StoragePressure }) {
  return (
    <SettingsSection title={tp.recent.title}>
      {p.recent.length === 0 ? (
        <p className="text-sm text-muted-foreground">{tp.recent.empty}</p>
      ) : (
        <ul className="divide-y overflow-hidden rounded-lg border" data-slot="storage-recent">
          {p.recent.slice(0, 10).map((r, i) => (
            <Line
              key={`${r.at}${i}`}
              name={r.space?.name ?? stepName(r.step)}
              detail={r.space ? `${stepName(r.step)} · ${relativeTime(r.at)}` : relativeTime(r.at)}
              bytes={r.bytes}
            />
          ))}
        </ul>
      )}
    </SettingsSection>
  )
}

function Next({ p }: { p: StoragePressure }) {
  return (
    <SettingsSection title={tp.next.title}>
      {p.next.length === 0 ? (
        <p className="text-sm text-muted-foreground">{tp.next.empty}</p>
      ) : (
        <ul className="divide-y overflow-hidden rounded-lg border" data-slot="storage-next">
          {p.next.map((n, i) => (
            <Line
              key={`${n.space?.id ?? ''}${i}`}
              name={n.space?.name ?? stepName(n.step)}
              detail={`${stepName(n.step)}${n.score === undefined ? '' : ` · ${tp.score(n.score.toFixed(1))}`}`}
              bytes={n.bytes}
            />
          ))}
        </ul>
      )}
    </SettingsSection>
  )
}

// One row of a list: the space's name and what happened to it, the bytes at the end; they wrap under each other on a
// narrow screen.
function Line({ name, detail, bytes }: { name: string; detail: string; bytes: number }) {
  return (
    <li className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 px-3 py-2">
      <div className="min-w-0 flex-1 basis-40">
        <div className="text-sm font-medium break-words">{name}</div>
        <div className="text-xs text-muted-foreground">{detail}</div>
      </div>
      <span className="shrink-0 text-sm tabular-nums">{formatBytes(bytes)}</span>
    </li>
  )
}

function Waits({ p }: { p: StoragePressure }) {
  const w = p.waits!
  const over = w.restoreShare > 0.05 || w.restoreP95Seconds > 30
  // No opens yet (a new server, or before any space was opened in 30 days): a share and a percentile of nothing
  // would read as "0%, 0 s", which says something that was not measured.
  if (w.opens === 0) {
    return (
      <SettingsSection title={tp.waits.title}>
        <p className="text-sm text-muted-foreground" data-slot="storage-waits-empty">
          {tp.waits.none}
        </p>
      </SettingsSection>
    )
  }
  return (
    <SettingsSection title={tp.waits.title}>
      <dl className="grid grid-cols-2 gap-x-4 gap-y-2 @xl:grid-cols-3" data-slot="storage-waits">
        <Fact label={tp.waits.restoreShare} value={`${(w.restoreShare * 100).toFixed(1)}%`} />
        <Fact label={tp.waits.p95} value={tp.waits.seconds(String(Math.round(w.restoreP95Seconds * 10) / 10))} />
      </dl>
      <p className="text-xs text-muted-foreground">{tp.waits.opens(w.opens.toLocaleString())}</p>
      {over && <p className="text-xs text-muted-foreground">{tp.waits.overTarget}</p>}
    </SettingsSection>
  )
}

function PartialSync({ p }: { p: StoragePressure }) {
  return (
    <SettingsSection title={tp.partialSync.title}>
      <ul className="divide-y overflow-hidden rounded-lg border" data-slot="storage-partial-sync">
        {p.partialSync!.map((h) => (
          <li key={h.host} className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 px-3 py-2">
            <span className="min-w-0 font-mono text-sm break-all">{h.host}</span>
            <span className="text-xs text-muted-foreground">
              {h.partial === 'yes' ? tp.partialSync.yes : tp.partialSync.no} ·{' '}
              {tp.partialSync.checked(relativeTime(h.checked))}
            </span>
          </li>
        ))}
      </ul>
    </SettingsSection>
  )
}

// --- advanced ---

// Collapsed until asked for: the presets and every value of the controller.
function Advanced({ doc }: { doc: StorageAdvancedDoc }) {
  const [open, setOpen] = useState(false)
  const panel = useId()
  const a = tp.advanced
  return (
    <section aria-labelledby={`${panel}-h`} className="grid min-w-0 gap-3" data-slot="storage-advanced">
      <h3 id={`${panel}-h`} className="text-sm font-semibold">
        <button
          type="button"
          aria-expanded={open}
          aria-controls={panel}
          onClick={() => setOpen((x) => !x)}
          className="flex min-h-11 w-full items-center justify-between gap-2 rounded-lg border px-3 text-left outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
        >
          <span>{a.title}</span>
          <span className="flex items-center gap-1 text-xs font-normal text-muted-foreground">
            {open ? a.hide : a.show}
            <ChevronDown aria-hidden="true" className={`size-4 transition-transform ${open ? 'rotate-180' : ''}`} />
          </span>
        </button>
      </h3>
      <div id={panel} hidden={!open}>
        {open && <AdvancedForm key={JSON.stringify(doc)} doc={doc} />}
      </div>
    </section>
  )
}

// The fields by group, in the order of the contract's table.
const GROUPS: { keys: FieldKey[] }[] = [
  { keys: ['bandElevated', 'bandHigh', 'bandCritical', 'hysteresis'] },
  { keys: ['reserve', 'attachmentCache'] },
  { keys: ['evictDays', 'evictDaysElevated', 'archiveDays', 'archiveDaysHigh', 'protectHours', 'minArchive'] },
  { keys: ['activeDays', 'concurrency'] },
]
const HELP: Partial<Record<FieldKey, string>> = {
  bandElevated: tp.advanced.helps.bands,
  hysteresis: tp.advanced.helps.hysteresis,
  reserve: tp.advanced.helps.reserve,
  attachmentCache: tp.advanced.helps.attachmentCache,
  evictDays: tp.advanced.helps.evict,
  archiveDays: tp.advanced.helps.archive,
  protectHours: tp.advanced.helps.protectHours,
  minArchive: tp.advanced.helps.minArchive,
  activeDays: tp.advanced.helps.activeDays,
  concurrency: tp.advanced.helps.concurrency,
}

function AdvancedForm({ doc }: { doc: StorageAdvancedDoc }) {
  const a = tp.advanced
  const save = useSavePressureSettings()
  const [d, setD] = useState<AdvancedDraft>(() => draftOf(doc))
  const [error, setError] = useState('')
  const messageRef = useRef<HTMLParagraphElement>(null)
  const patch = (p: Partial<AdvancedDraft>) => setD((x) => ({ ...x, ...p }))
  const type = (key: FieldKey, text: string) => {
    const reset = new Set(d.reset)
    reset.delete(key)
    patch({ typed: { ...d.typed, [key]: text }, reset })
  }
  const resetField = (key: FieldKey) => {
    const typed = { ...d.typed }
    delete typed[key]
    patch({ typed, reset: new Set(d.reset).add(key) })
  }

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (save.isPending) return
    const r = patchOf(doc, d)
    if (!r.ok) {
      const bad = r.invalid.field
      return setError(bad === 'bands' ? a.invalidBands : a.invalid(a.fields[bad]))
    }
    if (Object.keys(r.patch).length === 0) {
      setError('')
      return void toast(a.unchanged)
    }
    setError('')
    try {
      await save.mutateAsync({ advanced: r.patch })
      toast.success(a.saved)
    } catch (err) {
      setError(explain(err))
    }
  }

  return (
    <form className="grid min-w-0 gap-6" onSubmit={(e) => void submit(e)} noValidate>
      <p className="text-xs text-muted-foreground">{a.help}</p>
      <SettingsRows>
        <SettingsRow title={a.preset}>
          <NativeSelect
            aria-label={a.preset}
            value={d.preset}
            onChange={(e) => patch({ preset: e.target.value as PresetName })}
            wrapperClassName="w-full @xl:w-56"
            className="pointer-coarse:h-11"
          >
            {PRESET_NAMES.map((n) => (
              <option key={n} value={n}>
                {a.presets[n]}
              </option>
            ))}
          </NativeSelect>
        </SettingsRow>
        <SettingsRow title={a.mode}>
          <NativeSelect
            aria-label={a.mode}
            value={d.mode}
            onChange={(e) => patch({ mode: e.target.value as 'auto' | 'manual' })}
            wrapperClassName="w-full @xl:w-56"
            className="pointer-coarse:h-11"
          >
            <option value="auto">{a.modes.auto}</option>
            <option value="manual">{a.modes.manual}</option>
          </NativeSelect>
        </SettingsRow>
        <SettingsRow title={a.prefetch} help={a.prefetchHelp}>
          <Switch
            aria-label={a.prefetch}
            checked={d.prefetchEnabled}
            onCheckedChange={(on) => patch({ prefetchEnabled: on })}
          />
        </SettingsRow>
      </SettingsRows>
      {GROUPS.map((g, i) => (
        <SettingsRows key={i}>
          {g.keys.map((key) => (
            <FieldRow
              key={key}
              label={a.fields[key]}
              help={HELP[key]}
              value={shownValue(doc, d, key)}
              byHand={shownByHand(doc, d, key)}
              onChange={(text) => type(key, text)}
              onReset={() => resetField(key)}
            />
          ))}
        </SettingsRows>
      ))}
      <FormMessage focusRef={messageRef}>{error}</FormMessage>
      <div>
        <Button type="submit" disabled={save.isPending} className="pointer-coarse:h-11">
          {save.isPending && <Spinner />}
          {a.save}
        </Button>
      </div>
    </form>
  )
}

function FieldRow({
  label,
  help,
  value,
  byHand,
  onChange,
  onReset,
}: {
  label: string
  help?: string
  value: string
  byHand: boolean
  onChange: (text: string) => void
  onReset: () => void
}) {
  const a = tp.advanced
  return (
    <SettingsRow title={label} help={help}>
      <div className="flex flex-wrap items-center gap-2">
        <Input
          aria-label={label}
          inputMode="decimal"
          autoComplete="off"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          className="w-28 pointer-coarse:h-11"
        />
        {byHand ? (
          <Button
            type="button"
            variant="outline"
            size="sm"
            aria-label={a.resetFor(label)}
            onClick={onReset}
            className="pointer-coarse:h-11"
          >
            {a.reset}
          </Button>
        ) : (
          <span className="text-xs text-muted-foreground">{a.followsPreset}</span>
        )}
      </div>
    </SettingsRow>
  )
}
