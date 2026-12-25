import { useId, useState } from 'react'
import { ChevronDown, TriangleAlert } from 'lucide-react'
import { usePressureSettings, useSavePressureSettings, useStoragePressure } from '@/api/admin'
import { ApiError } from '@/api/client'
import type { PressureBand, PresetName, StorageAdvancedDoc, StoragePressure } from '@/api/types'
import { ErrorState } from '@/components/common'
import { SectionSkeleton } from '@/components/skeletons'
import { SettingsRow, SettingsRows, SettingsSection } from '@/components/settings/SettingsParts'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { NativeSelect } from '@/components/ui/native-select'
import { Switch } from '@/components/ui/switch'
import { Reveal } from '@/components/ui/motion'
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
  withoutCache,
  type AdvancedDraft,
  type BudgetUnit,
  type FieldKey,
} from '@/lib/storagePressure'
import { absoluteTime, relativeTime } from '@/lib/time'
import { useAcrossSite } from './TenantScope'
import { Fact, Line, Meter, NextList, Notice, stepName, Waits } from './storageParts'
import { AttachmentCache } from './AttachmentCache'
import { BlockError, BlockPart, Changed } from './settings/Changed'
import { SettingsDraft, useDraftBlock, useFormValues, useSettingsDraft } from './settings/draft'
import { CARD_EDGE, SECTION_STACK } from '@/lib/density'

// The site's storage budget and the pressure controller (docs/api.md, "Storage pressure"): where the server stands, the
// one number that sets how much disk it may use, what it reclaimed and will reclaim next, and, folded away, the
// advanced settings. Site administrators only: the server answers nobody else, and says nothing of it to anyone else.
export function StorageBudget() {
  const site = useAcrossSite()
  return site ? <Budget /> : null
}

// What each band looks like: a badge and the color of the bar. Always with the band's name beside it.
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
  if (pressure.isPending) return <SectionSkeleton />
  if (pressure.isError)
    return (
      <ErrorState
        error={pressure.error}
        message={`${tp.loadFailed}: ${pressure.error.message}`}
        onRetry={() => void pressure.refetch()}
      />
    )
  const p = pressure.data
  const adv = settings.data?.advanced
  return (
    <div className="min-w-0" data-slot="storage-budget" data-band={p.band}>
      <SettingsDraft className={`grid min-w-0 ${SECTION_STACK}`}>
        <Status p={p} />
        <BudgetForm
          key={`${settings.isSuccess}-${settings.data?.siteBudget ?? 'disk'}`}
          p={p}
          saved={settings.data?.siteBudget ?? null}
          ready={settings.isSuccess}
        />
        <div className={`grid min-w-0 ${SECTION_STACK} @3xl:grid-cols-2`}>
          <Recent p={p} />
          <NextList next={p.next} />
        </div>
        <Reveal open={!!p.waits}>{p.waits && <Waits waits={p.waits} />}</Reveal>
        {p.partialSync && p.partialSync.length > 0 && <PartialSync p={p} />}
        {adv && <AttachmentCache p={p} doc={adv} />}
        {adv && <Advanced doc={adv} />}
      </SettingsDraft>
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
      <Reveal open={p.band === 'critical'}>{p.band === 'critical' && <CriticalNotice p={p} />}</Reveal>
      <Reveal open={!!p.slowed}>{p.slowed && <Notice slot="storage-slowed">{tp.slowed}</Notice>}</Reveal>
      <div className={`grid gap-3 rounded-lg border p-4 ${CARD_EDGE}`} data-slot="storage-pressure">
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

function CriticalNotice({ p }: { p: StoragePressure }) {
  const tenants = p.top?.tenants ?? []
  const spaces = p.top?.spaces ?? []
  return (
    <div
      role="alert"
      data-slot="storage-critical"
      className={`grid gap-2 rounded-lg border border-destructive/40 bg-destructive/10 p-4 text-sm text-destructive ${CARD_EDGE}`}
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

const BUDGET_PART = 'budget:amount'

// The budget is one number: the amount and its unit. Empty is no number: the budget is the share of the disk.
function BudgetForm({ p, saved, ready }: { p: StoragePressure; saved: number | null; ready: boolean }) {
  const b = tp.budget
  const save = useSavePressureSettings()
  const store = useSettingsDraft()?.store
  const form = useFormValues<{ value: string; unit: BudgetUnit }>(budgetParts(saved))
  const { value, unit } = form.values
  const bytesNow = value.trim() === '' ? null : parseBudget(value, unit)

  const { saving } = useDraftBlock(
    form.changed.length > 0 ? [BUDGET_PART] : [],
    () => {
      const bytes = value.trim() === '' ? null : parseBudget(value, unit)
      return async () => {
        store?.setMessage(BUDGET_PART, null)
        if (bytes === undefined) {
          store?.setMessage(BUDGET_PART, { tone: 'error', text: b.invalid })
          return false
        }
        // The same number as the one kept (1024 GiB, 1 TiB) is nothing to write.
        if (bytes !== saved) {
          try {
            await save.mutateAsync({ siteBudget: bytes })
          } catch (err) {
            store?.setMessage(BUDGET_PART, { tone: 'error', text: explain(err) })
            return false
          }
        }
        form.reset()
        return true
      }
    },
    form.reset,
  )
  const current = p.budget.fromDisk ? b.fromDiskWith(formatBytes(p.budget.bytes)) : formatBytes(p.budget.bytes)
  return (
    <SettingsSection title={b.title} description={b.help}>
      <BlockPart id={BUDGET_PART}>
        <div className="grid gap-3" data-slot="storage-budget-form">
          <p className="text-sm" data-slot="storage-budget-current">
            <span className="text-muted-foreground">{b.current}: </span>
            <span className="font-medium">{current}</span>
          </p>
          <Changed on={form.changed.length > 0}>
            <div className="flex flex-wrap items-center gap-2">
              <Input
                disabled={saving}
                aria-label={b.label}
                inputMode="decimal"
                autoComplete="off"
                value={value}
                placeholder={b.placeholder}
                onChange={(e) => form.set({ value: e.target.value })}
                className="w-40 max-w-full"
                aria-invalid={bytesNow === undefined || undefined}
              />
              <NativeSelect
                disabled={saving}
                aria-label={b.unit}
                value={unit}
                onChange={(e) => form.set({ unit: e.target.value as BudgetUnit })}
                wrapperClassName="w-24"
              >
                <option value="GiB">GiB</option>
                <option value="TiB">TiB</option>
              </NativeSelect>
              <Button
                type="button"
                variant="outline"
                disabled={!ready || value.trim() === '' || saving}
                onClick={() => form.set({ value: '', unit: 'GiB' })}
              >
                {b.useDisk}
              </Button>
            </div>
          </Changed>
          <BlockError id={BUDGET_PART} />
        </div>
      </BlockPart>
      <dl className="grid grid-cols-2 gap-x-4 gap-y-2 @xl:grid-cols-3">
        <Fact label={b.allocated} value={formatBytes(p.allocatedBytes)} />
      </dl>
      {p.overcommitted && (
        <Notice slot="storage-overcommit">
          {b.overcommit(formatBytes(p.allocatedBytes), formatBytes(p.budget.bytes))}
        </Notice>
      )}
    </SettingsSection>
  )
}

// --- what was reclaimed, and what is next ---

function Recent({ p }: { p: StoragePressure }) {
  return (
    <SettingsSection title={tp.recent.title}>
      {p.recent.length === 0 ? (
        <p className="text-sm text-muted-foreground">{tp.recent.empty}</p>
      ) : (
        <ul className="divide-y divide-border/60 overflow-hidden rounded-lg border" data-slot="storage-recent">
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

function PartialSync({ p }: { p: StoragePressure }) {
  return (
    <SettingsSection title={tp.partialSync.title}>
      <ul className="divide-y divide-border/60 overflow-hidden rounded-lg border" data-slot="storage-partial-sync">
        {p.partialSync!.map((h) => (
          <li
            key={h.host}
            className={`flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 px-3 py-2 ${CARD_EDGE}`}
          >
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
  // Once opened it stays drawn (hidden when folded), so that what was typed in it is not lost by folding it.
  const [drawn, setDrawn] = useState(false)
  const panel = useId()
  const a = tp.advanced
  return (
    <section aria-labelledby={`${panel}-h`} className="grid min-w-0 grid-cols-1 gap-3" data-slot="storage-advanced">
      <h3 id={`${panel}-h`} className="text-sm font-semibold">
        <button
          type="button"
          aria-expanded={open}
          aria-controls={panel}
          onClick={() => {
            setOpen((x) => !x)
            setDrawn(true)
          }}
          className={`flex min-h-11 w-full flex-wrap items-center justify-between gap-x-2 rounded-lg border px-3 text-left outline-none focus-visible:ring-3 focus-visible:ring-ring/50 ${CARD_EDGE}`}
        >
          <span>{a.title}</span>
          <span className="flex items-center gap-1 text-xs font-normal text-muted-foreground">
            {open ? a.hide : a.show}
            <ChevronDown
              aria-hidden="true"
              className={`size-4 transition-transform duration-base ease-move ${open ? 'rotate-180' : ''}`}
            />
          </span>
        </button>
      </h3>
      {/* Not a Reveal: that takes its content off the page, and what was typed with it. Shut, the row is nothing
          high and out of reach, and gives back the section's gap. */}
      <div
        id={panel}
        inert={!open}
        className={`grid grid-cols-[minmax(0,1fr)] transition-[grid-template-rows,margin-top,opacity] duration-base ease-move motion-reduce:transition-none ${open ? 'grid-rows-[1fr]' : '-mt-3 grid-rows-[0fr] opacity-0'}`}
      >
        {/* Four pixels of room, given back by the margin: a focus ring is not cut off. */}
        <div className="-m-1 min-h-0 overflow-clip p-1">
          {drawn && <AdvancedForm key={JSON.stringify(withoutCache(doc))} doc={doc} />}
        </div>
      </div>
    </section>
  )
}

// The fields by group, in the order of the contract's table.
const GROUPS: { keys: FieldKey[] }[] = [
  { keys: ['bandElevated', 'bandHigh', 'bandCritical', 'hysteresis'] },
  { keys: ['reserve'] },
  { keys: ['evictDays', 'evictDaysElevated', 'archiveDays', 'archiveDaysHigh', 'protectHours', 'minArchive'] },
  { keys: ['activeDays', 'concurrency'] },
]
const HELP: Partial<Record<FieldKey, string>> = {
  bandElevated: tp.advanced.helps.bands,
  hysteresis: tp.advanced.helps.hysteresis,
  reserve: tp.advanced.helps.reserve,
  evictDays: tp.advanced.helps.evict,
  archiveDays: tp.advanced.helps.archive,
  protectHours: tp.advanced.helps.protectHours,
  minArchive: tp.advanced.helps.minArchive,
  activeDays: tp.advanced.helps.activeDays,
  concurrency: tp.advanced.helps.concurrency,
}

const ADVANCED_PART = 'budget:advanced'

function AdvancedForm({ doc }: { doc: StorageAdvancedDoc }) {
  const a = tp.advanced
  const save = useSavePressureSettings()
  const store = useSettingsDraft()?.store
  const [d, setD] = useState<AdvancedDraft>(() => draftOf(doc))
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
  // Changed while a field would be written (or is not a valid one: Save then says which).
  const now = patchOf(doc, d)
  const dirty = !now.ok || Object.keys(now.patch).length > 0

  const { saving } = useDraftBlock(
    dirty ? [ADVANCED_PART] : [],
    () => {
      const r = patchOf(doc, d)
      return async () => {
        store?.setMessage(ADVANCED_PART, null)
        if (!r.ok) {
          const bad = r.invalid.field
          store?.setMessage(ADVANCED_PART, {
            tone: 'error',
            text: bad === 'bands' ? a.invalidBands : a.invalid(a.fields[bad]),
          })
          return false
        }
        try {
          await save.mutateAsync({ advanced: r.patch })
          return true
        } catch (err) {
          store?.setMessage(ADVANCED_PART, { tone: 'error', text: explain(err) })
          return false
        }
      }
    },
    () => setD(draftOf(doc)),
  )

  return (
    <BlockPart id={ADVANCED_PART}>
      <div className="grid min-w-0 gap-6" data-slot="storage-advanced-form">
        <p className="text-xs text-muted-foreground">{a.help}</p>
        <SettingsRows>
          <SettingsRow title={a.preset} changed={d.preset !== draftOf(doc).preset}>
            <NativeSelect
              disabled={saving}
              aria-label={a.preset}
              value={d.preset}
              onChange={(e) => patch({ preset: e.target.value as PresetName })}
              wrapperClassName="w-full @xl:w-56"
            >
              {PRESET_NAMES.map((n) => (
                <option key={n} value={n}>
                  {a.presets[n]}
                </option>
              ))}
            </NativeSelect>
          </SettingsRow>
          <SettingsRow title={a.mode} changed={d.mode !== draftOf(doc).mode}>
            <NativeSelect
              disabled={saving}
              aria-label={a.mode}
              value={d.mode}
              onChange={(e) => patch({ mode: e.target.value as 'auto' | 'manual' })}
              wrapperClassName="w-full @xl:w-56"
            >
              <option value="auto">{a.modes.auto}</option>
              <option value="manual">{a.modes.manual}</option>
            </NativeSelect>
          </SettingsRow>
          <SettingsRow
            inline
            title={a.prefetch}
            help={a.prefetchHelp}
            changed={d.prefetchEnabled !== draftOf(doc).prefetchEnabled}
          >
            <Switch
              disabled={saving}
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
                changed={d.typed[key] !== undefined || d.reset.has(key)}
                onChange={(text) => type(key, text)}
                onReset={() => resetField(key)}
              />
            ))}
          </SettingsRows>
        ))}
        <BlockError id={ADVANCED_PART} />
      </div>
    </BlockPart>
  )
}

function FieldRow({
  label,
  help,
  value,
  byHand,
  changed,
  onChange,
  onReset,
}: {
  label: string
  help?: string
  value: string
  byHand: boolean
  changed: boolean
  onChange: (text: string) => void
  onReset: () => void
}) {
  const a = tp.advanced
  const saving = useSettingsDraft()?.saving ?? false
  return (
    <SettingsRow title={label} help={help} changed={changed}>
      <div className="flex flex-wrap items-center gap-2">
        <Input
          disabled={saving}
          aria-label={label}
          inputMode="decimal"
          autoComplete="off"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          className="w-28"
        />
        {byHand ? (
          <Button
            type="button"
            variant="outline"
            size="sm"
            aria-label={a.resetFor(label)}
            disabled={saving}
            onClick={onReset}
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
