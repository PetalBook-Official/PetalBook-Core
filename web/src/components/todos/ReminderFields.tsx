import { useId, type ReactNode } from 'react'
import { Link } from 'react-router'
import { useSession } from '@/api/hooks'
import type { TodoEmailOffBy, TodoRepeatRule } from '@/api/types'
import { categoryOf, groupOfKey } from '@/components/admin/settings/categories'
import { useConsoleOffered } from '@/components/admin/useConsolePath'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { DateGrid } from '@/components/ui/date-grid'
import { Input } from '@/components/ui/input'
import { Reveal } from '@/components/ui/motion'
import { NativeSelect } from '@/components/ui/native-select'
import { lang } from '@/i18n'
import { ttd } from '@/i18n/todos'
import { acrossSite } from '@/lib/access'
import { dayLabel, shortDayLabel, weekdayLabel, weekdayOrder } from '@/lib/dateViews'
import { isOn, type Known } from '@/lib/known'
import type { ReminderDraft, ReminderNow } from '@/lib/reminderDraft'
import { sameRule } from '@/lib/repeat'
import { isoWeekday, REPEAT_KINDS, ruleOf, type RepeatDraft, type RepeatKind } from '@/lib/repeatText'
import { inLocalPlace } from '@/lib/shell'
import { browserZone, clockOf, quickPicks, toInputs, zoneName } from '@/lib/todoTime'
import { adminPath } from '@/lib/urls'
import { weekStartsOnMonday } from '@/lib/weekStart'

// The settings page brings a category's section to the top (`?category=`; `?tenantCategory=` for an organization's layer
// beside the site's); `todos.email` is in the category `todos`.
const SETTING = 'todos.email'

// The sentence that says why there is no email choice and who turned it off (the site, or the organization; just "off" when
// the server does not say), with, for those who may change the setting, the way to the setting itself in the console.
function EmailOff({ by }: { by?: TodoEmailOffBy }) {
  const consoleOpen = isOn(useConsoleOffered())
  const overSite = acrossSite(useSession().data?.user)
  // The site's value is the site administrators'; an organization's, those who open the console.
  const mayChange = by === 'site' ? overSite : consoleOpen
  const text =
    by === 'site'
      ? ttd.picker.emailOffSite
      : by === 'organization'
        ? ttd.picker.emailOffOrganization
        : ttd.picker.emailOffUnknown
  return (
    <p data-slot="reminder-email-off" className="text-xs text-muted-foreground">
      {text}
      {mayChange && (
        <>
          {' '}
          <Link
            to={`${adminPath('settings', groupOfKey(SETTING))}?${by === 'site' || !overSite ? 'category' : 'tenantCategory'}=${categoryOf(SETTING)}`}
            className="underline underline-offset-4 hover:text-foreground"
          >
            {ttd.picker.emailSetting}
          </Link>
        </>
      )}
    </p>
  )
}

// A name and its control on one line; all controls of the picker begin at the same place.
function Line({ label, htmlFor, children }: { label: string; htmlFor?: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[4.5rem_minmax(0,1fr)] items-center gap-x-2">
      <label htmlFor={htmlFor} className="text-sm text-muted-foreground">
        {label}
      </label>
      {children}
    </div>
  )
}

// The last day first offered: a month on, as the first day itself would end the repeat at once.
const monthLater = (day: string) => {
  const d = new Date(`${day}T00:00:00Z`)
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate())).toISOString().slice(0, 10)
}

function RepeatFields({
  value,
  day,
  onChange,
}: {
  value: RepeatDraft
  day: string
  onChange: (next: RepeatDraft) => void
}) {
  const id = useId()
  const words = ttd.repeat
  const set = (change: Partial<RepeatDraft>) => onChange({ ...value, ...change })
  const days = value.days ?? [isoWeekday(day)]
  const order = weekdayOrder(weekStartsOnMonday(lang)).map((w) => w || 7)
  return (
    <div data-slot="reminder-repeat" className="flex flex-col">
      <Line label={words.label} htmlFor={`${id}-kind`}>
        <NativeSelect
          id={`${id}-kind`}
          value={value.kind}
          onChange={(e) => set({ kind: e.target.value as RepeatKind })}
        >
          {REPEAT_KINDS.map((k) => (
            <option key={k} value={k}>
              {words[k]}
            </option>
          ))}
        </NativeSelect>
      </Line>
      <Reveal open={value.kind === 'custom'}>
        <div className="pt-2">
          <Line label={words.every} htmlFor={`${id}-every`}>
            <div className="flex min-w-0 gap-2">
              <Input
                id={`${id}-every`}
                inputMode="numeric"
                maxLength={2}
                value={value.every}
                onChange={(e) => set({ every: e.target.value })}
                className="w-14 shrink-0"
              />
              <NativeSelect
                aria-label={words.label}
                value={value.unit}
                onChange={(e) => set({ unit: e.target.value as TodoRepeatRule['unit'] })}
              >
                {(['day', 'week', 'month', 'year'] as const).map((u) => (
                  <option key={u} value={u}>
                    {words.units[u]}
                  </option>
                ))}
              </NativeSelect>
            </div>
          </Line>
        </div>
      </Reveal>
      <Reveal open={value.kind === 'custom' && value.unit === 'week'}>
        <div role="group" aria-label={words.days} className="grid grid-cols-7 gap-1 pt-2">
          {order.map((d) => {
            const on = days.includes(d)
            return (
              <Button
                key={d}
                type="button"
                size="sm"
                variant={on ? 'default' : 'outline'}
                aria-pressed={on}
                aria-label={weekdayLabel(d % 7, lang)}
                onClick={() => set({ days: on ? days.filter((x) => x !== d) : [...days, d].sort((a, b) => a - b) })}
                className="w-full px-0"
              >
                {weekdayLabel(d % 7, lang, 'narrow')}
              </Button>
            )
          })}
        </div>
      </Reveal>
      <Reveal open={value.kind !== 'none'}>
        <div className="pt-2">
          <Line label={words.end} htmlFor={`${id}-end`}>
            <NativeSelect
              id={`${id}-end`}
              value={value.until === null ? 'never' : 'date'}
              onChange={(e) => set({ until: e.target.value === 'date' ? monthLater(day) : null })}
            >
              <option value="never">{words.never}</option>
              <option value="date">{words.onDate}</option>
            </NativeSelect>
          </Line>
        </div>
      </Reveal>
      <Reveal open={value.kind !== 'none' && value.until !== null}>
        <div className="pt-2">
          <Line label={words.endDate} htmlFor={`${id}-until`}>
            <Input
              id={`${id}-until`}
              type="date"
              min={day}
              value={value.until ?? ''}
              onChange={(e) => set({ until: e.target.value })}
            />
          </Line>
        </div>
      </Reveal>
    </div>
  )
}

export interface ReminderFieldsProps {
  draft: ReminderDraft
  onDraft: (change: Partial<ReminderDraft>) => void
  // A quick pick was pressed; without it, the pick only fills in the day and the time.
  onQuick?: (next: ReminderDraft) => void
  current?: ReminderNow | null
  // The date fields of the page's type with their values: each one ahead is a quick pick.
  dates?: { title: string; value: unknown }[]
  // `todos.email` in effect where the reminder is. Off: it is said. Not known: nothing is, and the choice is as it was.
  emailAllowed: Known
  // Who turned email off, when the server says.
  emailOffBy?: TodoEmailOffBy
  busy?: boolean
}

// All there is to choose of a reminder: the quick picks, the day, the time, the repeats and the email. In a dialog with room for it the
// month stands beside the rest, so nothing has to scroll.
export function ReminderFields({
  draft,
  onDraft,
  onQuick,
  current,
  dates,
  emailAllowed,
  emailOffBy,
  busy,
}: ReminderFieldsProps) {
  const id = useId()
  const device = inLocalPlace()
  const { now, zone, day, time, email, repeat, quick } = draft
  const rule = ruleOf(repeat, day)
  const kept = !!current?.repeat && !(rule && 'problem' in rule) && sameRule(rule, current.repeat)
  const mine = browserZone()
  const picks = quickPicks(now, dates ?? [], zone)
  return (
    <div
      data-slot="reminder-picker"
      className="grid min-w-0 gap-3 @[30rem]/dialog:grid-cols-[14rem_minmax(0,1fr)] @[30rem]/dialog:grid-rows-[auto_1fr] @[30rem]/dialog:gap-x-6"
    >
      <div
        role="group"
        aria-label={ttd.picker.quick}
        className="grid auto-rows-fr grid-cols-3 gap-2 @[30rem]/dialog:col-start-2"
      >
        {picks.map((p) => {
          const to = toInputs(p.at, zone)
          const name =
            p.kind === 'later'
              ? ttd.picker.later
              : p.kind === 'tomorrow'
                ? ttd.picker.tomorrow
                : p.kind === 'monday'
                  ? ttd.picker.monday
                  : (p.field ?? '')
          const at = p.kind === 'field' ? shortDayLabel(to.date, lang) : clockOf(p.at, zone)
          const on = !onQuick && to.date === day && to.time === time
          return (
            <Button
              key={`${p.kind}-${p.at}`}
              type="button"
              variant="outline"
              disabled={busy}
              data-pick={p.kind}
              aria-pressed={onQuick ? undefined : on}
              title={`${name} ${dayLabel(to.date, lang)} ${to.time}`}
              onClick={() => {
                const change = { day: to.date, time: to.time, quick: true }
                onDraft(change)
                onQuick?.({ ...draft, ...change })
              }}
              className={`min-h-12 min-w-0 flex-col gap-0 px-1 text-xs ${on ? 'border-primary' : ''}`}
            >
              <span className="line-clamp-2 max-w-full [overflow-wrap:anywhere]">{name}</span>
              <span className="font-normal text-muted-foreground tabular-nums">{at}</span>
            </Button>
          )
        })}
      </div>
      <div className="@[30rem]/dialog:col-start-1 @[30rem]/dialog:row-span-2 @[30rem]/dialog:row-start-1">
        <DateGrid
          label={ttd.picker.date}
          prev={ttd.picker.prevMonth}
          next={ttd.picker.nextMonth}
          value={day}
          min={toInputs(now, zone).date}
          today={toInputs(now, zone).date}
          onChange={(d) => onDraft({ day: d, quick: false })}
        />
      </div>
      <div className="flex min-w-0 flex-col gap-2 @[30rem]/dialog:col-start-2">
        <Line label={ttd.picker.time} htmlFor={`${id}-time`}>
          <Input
            id={`${id}-time`}
            type="time"
            value={time}
            onChange={(e) => onDraft({ time: e.target.value, quick: false })}
          />
        </Line>
        <RepeatFields value={repeat} day={day} onChange={(next) => onDraft({ repeat: next, quick: false })} />
        <Reveal open={quick && kept}>
          <p className="text-xs text-muted-foreground">{ttd.picker.onlyThis}</p>
        </Reveal>
        <Reveal open={zone !== mine}>
          <p data-slot="reminder-zone" className="text-xs text-muted-foreground">
            {ttd.picker.zone(zoneName(zone, now))}{' '}
            <button
              type="button"
              onClick={() => onDraft({ zone: mine, quick: false })}
              className="rounded text-primary underline-offset-4 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring/50 touch-hit"
            >
              {ttd.picker.ownZone}
            </button>
          </p>
        </Reveal>
        {/* (The device's own to-dos send none, so nothing is said of it.) */}
        {device || emailAllowed === 'unknown' ? null : isOn(emailAllowed) ? (
          <label className="flex min-h-8 cursor-pointer items-center gap-2 text-sm pointer-coarse:min-h-11">
            <Checkbox checked={email} onChange={(e) => onDraft({ email: e.target.checked })} />
            <span>{ttd.picker.email}</span>
          </label>
        ) : (
          <EmailOff by={emailOffBy} />
        )}
      </div>
    </div>
  )
}
