import { useState } from 'react'
import { HelpPopover } from '@/components/ui/list-toolbar'
import { FilterChip, SearchFilterChip } from '@/components/ui/filter-chip'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Reveal } from '@/components/ui/motion'
import { Segmented } from '@/components/ui/segmented'
import { tov } from '@/i18n/usageOverview'
import { clientIdName } from '@/lib/clientInfo'
import { rankOf, type Spread, type VersionRange } from './spread'
import { isDay, RANGES, type useSpreadParams } from './useSpreadParams'

const words = tov.spread
const RANGE_NAMES = { ...tov.periods, custom: words.custom }

// A date field has a whole value after each digit typed into it (the year 2 is 0002), so what is typed stays in the field
// until it is left or Enter is pressed. A day that `fits` as it is applies at once, as one picked from the calendar does.
function DayField({
  name,
  value,
  min,
  max,
  fits,
  onPick,
}: {
  name: 'from' | 'to'
  value: string
  min?: string
  max: string
  fits: (day: string) => boolean
  // Takes any day, and brings it into what can be.
  onPick: (day: string) => void
}) {
  const [draft, setDraft] = useState<string | null>(null)
  const done = () => {
    if (draft === null) return
    setDraft(null)
    if (isDay(draft)) onPick(draft)
  }
  return (
    <div className="grid min-w-0 gap-1.5">
      <Label htmlFor={`spread-${name}`}>{words[name]}</Label>
      <Input
        id={`spread-${name}`}
        type="date"
        className="h-8 w-full min-w-0 sm:w-40"
        value={draft ?? value}
        min={min}
        max={max}
        onChange={(e) => {
          setDraft(e.target.value)
          if (fits(e.target.value)) onPick(e.target.value)
        }}
        onBlur={done}
        onKeyDown={(e) => e.key === 'Enter' && done()}
      />
    </div>
  )
}

// Platform (where it is not given), time, the lowest version and the one to be older than, and what is counted.
export function SpreadFilters({
  data,
  range,
  choice,
  platformChoice,
}: {
  data: Spread
  // The range of versions as it applies.
  range: VersionRange
  choice: ReturnType<typeof useSpreadParams>
  platformChoice: boolean
}) {
  const { from, to, count, set } = choice
  const options = data.versions.filter((v) => v.rank !== null).map((v) => ({ value: v.version, label: v.version }))
  // A choice that would leave nothing between the two clears the other.
  const pickVersion = (name: 'since' | 'before', value: string) => {
    const other = name === 'since' ? range.before : range.since
    const since = name === 'since' ? value : other
    const before = name === 'before' ? value : other
    const empty = since && before && rankOf(data, before)! >= rankOf(data, since)!
    set({ since: empty && name === 'before' ? '' : since, before: empty && name === 'since' ? '' : before })
  }
  // Nothing is kept before `since`; while nothing is, today is all there is.
  const first = data.since ?? data.today
  // A day brought into what is kept, and the other end moved along where it would be crossed.
  const pickDay = (name: 'from' | 'to', value: string) => {
    const day = value < first ? first : value > data.today ? data.today : value
    const next = { from, to, [name]: day }
    if (next.from > next.to) next[name === 'from' ? 'to' : 'from'] = day
    if (next.from !== from || next.to !== to) set(next)
  }
  const fits = (name: 'from' | 'to', day: string) =>
    isDay(day) && day >= first && day <= data.today && (name === 'from' ? day <= to : day >= from)
  const version = (name: 'since' | 'before') => (
    <SearchFilterChip
      name={name}
      label={name === 'since' ? words.sinceAny : words.beforeAny}
      value={range[name]}
      shown={words[name](range[name])}
      options={options}
      allLabel={words.anyVersion}
      searchLabel={words.searchVersions}
      noMatch={words.noVersion}
      onChange={(v) => pickVersion(name, v)}
    />
  )
  return (
    <div role="group" aria-label={words.filters} data-slot="usage-spread-filters" className="flex min-w-0 flex-col">
      <div className="flex min-w-0 flex-wrap items-center gap-2 pointer-coarse:gap-y-3">
        {platformChoice && data.clients.length > 0 && (
          <FilterChip
            name="platform"
            label={words.platform}
            value={data.client}
            allLabel=""
            required
            options={data.clients.map((c) => ({ value: c.client, label: clientIdName(c.client) }))}
            onChange={(v) => set({ platform: v, since: '', before: '' })}
          />
        )}
        <FilterChip
          name="range"
          label={words.time}
          value={choice.range}
          allLabel=""
          required
          options={RANGES.map((r) => ({ value: r, label: RANGE_NAMES[r] }))}
          onChange={(v) =>
            set(
              v === 'custom'
                ? { range: v, from: data.from > first ? data.from : first, to: data.to }
                : { range: v === 'days30' ? '' : v, from: '', to: '' },
            )
          }
        />
        {options.length > 0 && (
          <>
            {version('since')}
            {version('before')}
          </>
        )}
        <div className="flex w-full items-center justify-between gap-2 pointer-coarse:pr-1 sm:ml-auto sm:w-auto">
          <Segmented
            label={words.count}
            value={count}
            onChange={(v) => set({ count: v === 'devices' ? v : '' })}
            options={[
              { value: 'people', label: words.people },
              { value: 'devices', label: words.devices },
            ]}
            className="w-36"
          />
          <HelpPopover>
            <p>{words.help}</p>
            <p className="mt-2">{words.helpShare}</p>
          </HelpPopover>
        </div>
      </div>
      <Reveal open={choice.range === 'custom'}>
        <div data-slot="usage-spread-dates" className="grid grid-cols-2 gap-3 pt-3 sm:flex">
          {(['from', 'to'] as const).map((name) => (
            <DayField
              key={name}
              name={name}
              value={name === 'from' ? from : to}
              min={data.since || undefined}
              max={data.today}
              fits={(day) => fits(name, day)}
              onPick={(day) => pickDay(name, day)}
            />
          ))}
        </div>
      </Reveal>
    </div>
  )
}
