import { OverList } from '@/components/ui/layerHead'
import { useMemo, useState, type ReactNode } from 'react'
import { Calendar, Check, ChevronDown, Folder, Tag as TagIcon, Type, X } from 'lucide-react'
import { useTags, useTree } from '@/api/hooks'
import { TagChip } from '@/components/TagChip'
import { Input } from '@/components/ui/input'
import { Rows } from '@/components/ui/motion'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { useIsMobile } from '@/hooks/use-mobile'
import { t } from '@/i18n'
import { FORCED_FOCUS, ON, ON_PART, QUIET } from './capsule'
import { type DateFilter, type DatePreset, type SearchFilters } from './searchModel'
import { ScrollDown } from '@/components/ui/scroll-down'

// The row of chips under the search box. Each one either toggles (title only)
// or opens a small panel to choose from; a chip with a value says it and has
// its own button to clear it. On a phone the chips are one line that the dialog
// scrolls sideways, so their tap areas grow only above and below.

const chipLook =
  'inline-flex items-center gap-1.5 rounded-full border px-2.5 outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring/50'
const chipBase = (phone: boolean) =>
  `${chipLook} ${FORCED_FOCUS} ${phone ? 'h-8 touch-hit-y text-[0.8125rem] whitespace-nowrap' : 'h-7 text-xs'}`
// (On a phone the border stays, unseen, for the system's own colors to draw.)
const chipOff = (phone: boolean) =>
  phone
    ? `border-transparent bg-(--dialog-capsule) ${QUIET} hover:text-foreground`
    : 'text-muted-foreground hover:bg-muted hover:text-foreground'
const chipOn = `border-transparent ${ON_PART}`

function Chip({
  icon,
  label,
  value,
  onClear,
  children,
}: {
  icon: ReactNode
  label: string
  value?: string
  onClear: () => void
  children: (close: () => void) => ReactNode
}) {
  const [open, setOpen] = useState(false)
  const phone = useIsMobile()
  return (
    <Popover open={open} onOpenChange={setOpen}>
      {/* With a value the two buttons are the halves of one chip, whose ground is under both. */}
      <span
        data-slot="search-chip"
        data-on={value ? '' : undefined}
        className={`inline-flex ${value ? `items-stretch rounded-full ${ON}` : 'items-center'}`}
      >
        <PopoverTrigger
          render={
            <button
              type="button"
              className={`${chipBase(phone)} ${value ? `${chipOn} rounded-r-none border-r-0 pr-1.5` : chipOff(phone)}`}
            />
          }
        >
          {icon}
          <span>{label}</span>
          {value && (
            <span key={value} className="pb-fade max-w-32 truncate font-medium">
              {value}
            </span>
          )}
          {!value && <ChevronDown className="size-3 opacity-60" />}
        </PopoverTrigger>
        {value && (
          <button
            type="button"
            aria-label={t.search.clear(label)}
            onClick={onClear}
            className={`${chipBase(phone)} ${chipOn} pb-fade h-auto! rounded-l-none border-l-0 pr-2.5 pl-1.5`}
          >
            <X className="size-3" />
          </button>
        )}
      </span>
      <PopoverContent align="start" className="w-64 gap-2 rounded-lg p-2">
        {children(() => setOpen(false))}
      </PopoverContent>
    </Popover>
  )
}

function FilterInput({
  value,
  onChange,
  placeholder,
}: {
  value: string
  onChange: (v: string) => void
  placeholder: string
}) {
  return (
    <OverList>
      <input
        type="search"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        aria-label={placeholder}
        className="h-8 w-full rounded-md border border-input bg-background px-2 text-sm outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/40"
      />
    </OverList>
  )
}

function FolderPicker({ value, onPick }: { value: string | null; onPick: (path: string) => void }) {
  const { data, isPending, isError } = useTree()
  const [filter, setFilter] = useState('')
  const folders = useMemo(() => {
    const needle = filter.trim().toLowerCase()
    return (data?.folders ?? []).filter((f) => f.path !== '' && (!needle || f.path.toLowerCase().includes(needle)))
  }, [data, filter])
  return (
    <>
      <FilterInput value={filter} onChange={setFilter} placeholder={t.search.filterFolders} />
      <ScrollDown role="listbox" aria-label={t.search.chips.folder} className="max-h-60 overscroll-contain">
        {isPending ? (
          <p className="px-2 py-3 text-xs text-muted-foreground">{t.search.loading}</p>
        ) : isError ? (
          <p className="px-2 py-3 text-xs text-destructive">{t.search.failed}</p>
        ) : folders.length === 0 ? (
          <p className="px-2 py-3 text-xs text-muted-foreground">{t.search.noFolders}</p>
        ) : (
          folders.map((f) => {
            const parts = f.path.split('/')
            return (
              <button
                key={f.path}
                type="button"
                role="option"
                aria-selected={value === f.path}
                onClick={() => onPick(f.path)}
                className="flex w-full items-center gap-1.5 rounded-md py-1 pr-2 text-left text-sm outline-none hover:bg-accent focus-visible:bg-accent"
                style={{ paddingLeft: 8 + (parts.length - 1) * 12 }}
              >
                <Folder className="size-3.5 shrink-0 text-muted-foreground" />
                <span className="truncate">{parts[parts.length - 1]}</span>
                <span className="ml-auto text-xs text-muted-foreground tabular-nums">{f.pages}</span>
                {value === f.path && <Check className="size-3.5" />}
              </button>
            )
          })
        )}
      </ScrollDown>
    </>
  )
}

function TagPicker({ value, onToggle }: { value: string[]; onToggle: (tag: string) => void }) {
  const { data, isPending, isError } = useTags()
  const [filter, setFilter] = useState('')
  const tags = useMemo(() => {
    const needle = filter.trim().toLowerCase()
    return (data?.tags ?? []).filter((x) => !needle || x.tag.toLowerCase().includes(needle))
  }, [data, filter])
  return (
    <>
      <FilterInput value={filter} onChange={setFilter} placeholder={t.search.filterTags} />
      <ScrollDown
        role="listbox"
        aria-multiselectable="true"
        aria-label={t.search.chips.tags}
        className="max-h-60 overscroll-contain"
      >
        {isPending ? (
          <p className="px-2 py-3 text-xs text-muted-foreground">{t.search.loading}</p>
        ) : isError ? (
          <p className="px-2 py-3 text-xs text-destructive">{t.search.failed}</p>
        ) : tags.length === 0 ? (
          <p className="px-2 py-3 text-xs text-muted-foreground">{t.search.noTags}</p>
        ) : (
          tags.map((x) => (
            <button
              key={x.tag}
              type="button"
              role="option"
              aria-selected={value.includes(x.tag)}
              onClick={() => onToggle(x.tag)}
              className="flex w-full items-center gap-2 rounded-md px-2 py-1 text-left text-sm outline-none hover:bg-accent focus-visible:bg-accent"
            >
              <TagChip tag={x.tag} color={x.color ?? null} />
              <span className="ml-auto text-xs text-muted-foreground tabular-nums">{x.pages}</span>
              {value.includes(x.tag) && <Check className="size-3.5" />}
            </button>
          ))
        )}
      </ScrollDown>
    </>
  )
}

const PRESETS: DatePreset[] = ['today', 'week', 'month']

export function dateFilterLabel(f: DateFilter | null): string | undefined {
  if (!f) return undefined
  if (f.kind === 'preset') return t.search.presets[f.preset]
  if (f.from && f.to) return `${f.from} – ${f.to}`
  if (f.from) return t.search.fromDay(f.from)
  if (f.to) return t.search.toDay(f.to)
  return t.search.presets.custom
}

// The name beside its field, and over it where the text is so large that both have no room. A phone draws nothing in a field
// without a day, so what to do there is written over it.
function DayField({
  label,
  value,
  onChange,
  ...limits
}: {
  label: string
  value: string
  onChange: (day: string) => void
  min?: string
  max?: string
}) {
  return (
    <label className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-muted-foreground">
      <span className="min-w-[2.25rem]">{label}</span>
      <span className="relative min-w-[9rem] flex-1">
        <Input
          type="date"
          value={value}
          {...limits}
          onChange={(e) => onChange(e.target.value)}
          className={`rounded-md px-2 text-sm text-foreground ${value ? '' : 'pointer-coarse:text-transparent'}`}
        />
        {!value && (
          <span
            aria-hidden="true"
            className="pointer-events-none absolute inset-y-0 left-2 hidden items-center pointer-coarse:flex"
          >
            {t.search.pickDay}
          </span>
        )}
      </span>
    </label>
  )
}

function DatePicker({ value, onPick }: { value: DateFilter | null; onPick: (f: DateFilter) => void }) {
  const [from, setFrom] = useState(value?.kind === 'custom' ? (value.from ?? '') : '')
  const [to, setTo] = useState(value?.kind === 'custom' ? (value.to ?? '') : '')
  const valid = (from !== '' || to !== '') && (from === '' || to === '' || from <= to)
  return (
    <>
      <div role="group" aria-label={t.search.presetsLabel} className="grid">
        {PRESETS.map((p) => {
          const on = value?.kind === 'preset' && value.preset === p
          return (
            <button
              key={p}
              type="button"
              aria-pressed={on}
              onClick={() => onPick({ kind: 'preset', preset: p })}
              className="flex items-center justify-between rounded-md px-2 py-1.5 pointer-coarse:min-h-10 text-left text-sm outline-none hover:bg-accent focus-visible:bg-accent"
            >
              {t.search.presets[p]}
              {on && <Check className="size-3.5" />}
            </button>
          )
        })}
      </div>
      <div className="grid gap-2 border-t pt-2">
        <div className="px-2 text-xs font-medium text-muted-foreground">{t.search.presets.custom}</div>
        <div className="grid gap-2 px-2">
          <DayField label={t.search.from} value={from} max={to || undefined} onChange={setFrom} />
          <DayField label={t.search.to} value={to} min={from || undefined} onChange={setTo} />
        </div>
        <button
          type="button"
          disabled={!valid}
          onClick={() => onPick({ kind: 'custom', ...(from ? { from } : {}), ...(to ? { to } : {}) })}
          className="mx-2 mb-1 h-8 rounded-md bg-primary text-sm font-medium text-primary-foreground outline-none hover:bg-primary/90 focus-visible:ring-2 focus-visible:ring-ring/50 disabled:opacity-50"
        >
          {t.search.apply}
        </button>
      </div>
    </>
  )
}

export function FilterChips({
  filters,
  onChange,
}: {
  filters: SearchFilters
  onChange: (next: SearchFilters) => void
}) {
  const phone = useIsMobile()
  const set = (patch: Partial<SearchFilters>) => onChange({ ...filters, ...patch })
  const folderName = filters.folder === null ? undefined : filters.folder
  return (
    <Rows
      as="div"
      on={JSON.stringify(filters)}
      role="group"
      aria-label={t.search.filters}
      className={`flex items-center gap-1.5 ${phone ? 'shrink-0' : 'min-w-0 flex-1 flex-wrap'}`}
    >
      <button
        type="button"
        aria-pressed={filters.titleOnly}
        onClick={() => set({ titleOnly: !filters.titleOnly })}
        className={`${chipBase(phone)} ${filters.titleOnly ? `${ON} ${chipOn}` : chipOff(phone)}`}
      >
        <Type className="size-3" />
        {t.search.chips.titleOnly}
        {filters.titleOnly && <Check className="pb-fade size-3" />}
      </button>
      <Chip
        icon={<Folder className="size-3" />}
        label={t.search.chips.folder}
        value={folderName}
        onClear={() => set({ folder: null })}
      >
        {(close) => (
          <FolderPicker
            value={filters.folder}
            onPick={(path) => {
              set({ folder: path })
              close()
            }}
          />
        )}
      </Chip>
      <Chip
        icon={<TagIcon className="size-3" />}
        label={t.search.chips.tags}
        value={
          filters.tags.length
            ? filters.tags.length === 1
              ? filters.tags[0]
              : t.search.tagCount(filters.tags.length)
            : undefined
        }
        onClear={() => set({ tags: [] })}
      >
        {() => (
          <TagPicker
            value={filters.tags}
            onToggle={(tag) =>
              set({ tags: filters.tags.includes(tag) ? filters.tags.filter((x) => x !== tag) : [...filters.tags, tag] })
            }
          />
        )}
      </Chip>
      <Chip
        icon={<Calendar className="size-3" />}
        label={t.search.chips.updated}
        value={dateFilterLabel(filters.updated)}
        onClear={() => set({ updated: null })}
      >
        {(close) => (
          <DatePicker
            value={filters.updated}
            onPick={(f) => {
              set({ updated: f })
              close()
            }}
          />
        )}
      </Chip>
      <Chip
        icon={<Calendar className="size-3" />}
        label={t.search.chips.created}
        value={dateFilterLabel(filters.created)}
        onClear={() => set({ created: null })}
      >
        {(close) => (
          <DatePicker
            value={filters.created}
            onPick={(f) => {
              set({ created: f })
              close()
            }}
          />
        )}
      </Chip>
    </Rows>
  )
}
