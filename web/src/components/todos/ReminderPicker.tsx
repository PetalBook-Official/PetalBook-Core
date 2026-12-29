import { useFadeUnder } from '@/lib/scrolledUnder'
import { memo, useId, useState, type ReactNode } from 'react'
import { Link } from 'react-router'
import { X } from 'lucide-react'
import { useConsoleOffered } from '@/components/admin/useConsolePath'
import { useSession } from '@/api/hooks'
import { isOn, type Known } from '@/lib/known'
import { acrossSite } from '@/lib/access'
import { inLocalPlace } from '@/lib/shell'
import type { TodoEmailOffBy } from '@/api/types'
import { categoryOf, groupOfKey } from '@/components/admin/settings/categories'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Popover, PopoverContent, PopoverTitle } from '@/components/ui/popover'
import { Sheet, SheetContent, SheetDescription, SheetTitle } from '@/components/ui/sheet'
import { useIsMobile } from '@/hooks/use-mobile'
import { t } from '@/i18n'
import { ttd } from '@/i18n/todos'
import { setTodoEmail, useTodoEmail } from '@/lib/todoPrefs'
import { browserZone, clockOf, fromInputs, quickPicks, rfc3339, toInputs, whenText } from '@/lib/todoTime'
import { adminPath } from '@/lib/urls'
import { Checkbox } from '@/components/ui/checkbox'
import { Reveal } from '@/components/ui/motion'

// What the picker hands back: a time with the zone it was chosen in, and the person's choice of email.
export interface ReminderChoice {
  remindAt: string
  tz: string
  email: boolean
}

export interface ReminderPickerProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  // Where a popover is drawn beside (a phone's sheet needs none). Asked when it opens, so it can name the button that is
  // shown at that moment.
  anchor?: () => HTMLElement | null
  // The date fields of the page's type with their values: each one ahead is a quick pick.
  dates?: { title: string; value: unknown }[]
  // The time and email choice the to-do has now, when the person changes it.
  current?: { remindAt: string | null; email: boolean } | null
  // `todos.email` in effect where the reminder is. Off: it is said. Not known: nothing is, and the choice is as it was.
  emailAllowed: Known
  // Who turned email off, when the server says.
  emailOffBy?: TodoEmailOffBy
  busy?: boolean
  error?: string
  onSubmit: (choice: ReminderChoice) => void
}

// The clock at the moment a button is pressed (the server accepts a time from a minute ago on).
const wallClock = () => Date.now()

const rowCls =
  'flex min-h-8 w-full items-center justify-between gap-3 rounded-md px-2 text-left text-sm outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring/50 disabled:opacity-50 pointer-coarse:min-h-11 touch-hit-y'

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
    <p data-slot="reminder-email-off" className="px-2 text-xs text-muted-foreground">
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

// What the person has entered in the picker, and the clock as it was when the picker opened: the quick picks do not move
// while it is on screen.
interface Draft {
  now: number
  email: boolean
  custom: boolean
  date: string
  time: string
  problem: string
}

function freshDraft(current: ReminderPickerProps['current'], remembered: boolean): Draft {
  const now = Date.now()
  const zone = browserZone()
  const start = current?.remindAt ? Date.parse(current.remindAt) : null
  const fallback = quickPicks(now, [], zone).find((p) => p.kind === 'tomorrow')!.at
  const { date, time } = toInputs(start ?? fallback, zone)
  return { now, email: current ? current.email : remembered, custom: false, date, time, problem: '' }
}

// The choices: email, the quick picks and a custom date and time. A quick pick sets the reminder at once.
function PickerBody({
  draft,
  onDraft,
  dates,
  emailAllowed,
  emailOffBy,
  busy,
  error,
  onSubmit,
}: Omit<ReminderPickerProps, 'open' | 'onOpenChange' | 'anchor' | 'current'> & {
  draft: Draft
  onDraft: (change: Partial<Draft>) => void
}) {
  const id = useId()
  const device = inLocalPlace()
  const { now, email, custom, date, time, problem } = draft
  const zone = browserZone()
  const picks = quickPicks(now, dates ?? [], zone)

  // The time was typed, not picked from the list: its button shows the wait.
  const [byTyping, setByTyping] = useState(false)
  const choose = (at: number) => {
    // What the person chose last is what the next reminder starts with (only where the choice was shown).
    if (isOn(emailAllowed)) setTodoEmail(email)
    // Where email is off nothing is sent whatever is chosen: the to-do says so, and not what was remembered.
    onSubmit({ remindAt: rfc3339(at, zone), tz: zone, email: emailAllowed !== 'off' && email })
  }
  const submitCustom = () => {
    const at = fromInputs(date, time, zone)
    if (at === null) return onDraft({ problem: ttd.picker.needTime })
    if (at < wallClock() - 60_000) return onDraft({ problem: ttd.picker.pastTime })
    onDraft({ problem: '' })
    setByTyping(true)
    choose(at)
  }
  const label = (p: (typeof picks)[number]) =>
    p.kind === 'later'
      ? ttd.picker.later
      : p.kind === 'tomorrow'
        ? ttd.picker.tomorrow
        : p.kind === 'monday'
          ? ttd.picker.monday
          : ttd.picker.field(p.field ?? '')

  return (
    <div className="flex flex-col gap-1 p-2" data-slot="reminder-picker">
      {/* (The device's own to-dos send none, so nothing is said of it.) */}
      {device || emailAllowed === 'unknown' ? null : isOn(emailAllowed) ? (
        <label className="flex min-h-8 cursor-pointer items-center gap-2 rounded-md px-2 text-sm pointer-coarse:min-h-11">
          <Checkbox checked={email} onChange={(e) => onDraft({ email: e.target.checked })} />
          <span>{ttd.picker.email}</span>
        </label>
      ) : (
        <EmailOff by={emailOffBy} />
      )}
      <div
        role="group"
        aria-label={ttd.picker.quick}
        className={device || emailAllowed === 'unknown' ? 'flex flex-col' : 'mt-1 flex flex-col border-t pt-1'}
      >
        {picks.map((p) => (
          <button
            key={`${p.kind}-${p.at}`}
            type="button"
            disabled={busy}
            data-pick={p.kind}
            className={rowCls}
            onClick={() => {
              setByTyping(false)
              choose(p.at)
            }}
          >
            <span className="min-w-0">{label(p)}</span>
            <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
              {p.kind === 'later' ? clockOf(p.at, zone) : whenText(p.at, now, zone)}
            </span>
          </button>
        ))}
        <button
          type="button"
          className={rowCls}
          aria-expanded={custom}
          aria-controls={`${id}-custom`}
          data-pick="custom"
          onClick={() => onDraft({ custom: !custom })}
        >
          <span>{ttd.picker.custom}</span>
        </button>
      </div>
      <Reveal open={custom}>
        <div id={`${id}-custom`} className="flex flex-col gap-2 px-2 pt-1" data-slot="reminder-custom">
          <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,0.8fr)] gap-2">
            <label className="flex min-w-0 flex-col gap-1 text-xs text-muted-foreground">
              {ttd.picker.date}
              <Input
                type="date"
                value={date}
                min={toInputs(now, zone).date}
                onChange={(e) => onDraft({ date: e.target.value })}
                className="text-foreground"
              />
            </label>
            <label className="flex min-w-0 flex-col gap-1 text-xs text-muted-foreground">
              {ttd.picker.time}
              <Input
                type="time"
                value={time}
                onChange={(e) => onDraft({ time: e.target.value })}
                className="text-foreground"
              />
            </label>
          </div>
          <Button
            type="button"
            busy={busy && byTyping && ttd.picker.set}
            disabled={busy}
            onClick={submitCustom}
            data-slot="reminder-set"
            className="touch-hit-y"
          >
            {ttd.picker.set}
          </Button>
        </div>
      </Reveal>
      <Reveal open={!!(problem || error)}>
        <p role="alert" className="px-2 text-xs text-destructive">
          {problem || error}
        </p>
      </Reveal>
    </div>
  )
}

// What is in the picker stays as it is while the picker closes: taking it away would make the sheet lower on its way
// down, a second motion beside that one.
const Held = memo(
  ({ children }: { open: boolean; children: ReactNode }) => children,
  (_, next) => !next.open,
)

// The picker of a reminder: a popover beside what opened it on a wide screen, a bottom sheet on a phone. What was
// entered is kept here, because the body is another one when the width makes a sheet of the popover; it is dropped as the
// picker closes, so each opening starts from the clock and the to-do as they are then.
export function ReminderPicker({ open, onOpenChange, anchor, current, ...rest }: ReminderPickerProps): ReactNode {
  const phone = useIsMobile()
  const head = useFadeUnder()
  const remembered = useTodoEmail()
  const [draft, setDraft] = useState<Draft | null>(null)
  if (open !== (draft !== null)) setDraft(open ? freshDraft(current, remembered) : null)
  const body = (
    <Held open={open}>
      {open && draft && (
        <PickerBody {...rest} draft={draft} onDraft={(change) => setDraft((d) => d && { ...d, ...change })} />
      )}
    </Held>
  )
  if (phone)
    return (
      <Sheet open={open} onOpenChange={onOpenChange}>
        <SheetContent side="bottom" showCloseButton={false} className="gap-0 overflow-y-auto rounded-t-xl p-0">
          <div
            ref={head}
            className="pb-fade-under [--fade-ground:var(--popover)] sticky top-0 z-10 flex shrink-0 items-center justify-between bg-popover pr-0.5 pl-(--press-side)"
          >
            <SheetTitle>{ttd.picker.title}</SheetTitle>
            <button
              type="button"
              onClick={() => onOpenChange(false)}
              aria-label={t.common.close}
              className="flex size-11 items-center justify-center rounded-lg text-muted-foreground outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50"
            >
              <X className="size-4" />
            </button>
          </div>
          <SheetDescription className="sr-only">{ttd.picker.description}</SheetDescription>
          {body}
        </SheetContent>
      </Sheet>
    )
  return (
    <Popover open={open} onOpenChange={onOpenChange}>
      <PopoverContent
        align="end"
        anchor={anchor}
        className="max-h-[min(32rem,var(--available-height))] w-80 gap-0 overflow-y-auto rounded-lg p-0"
      >
        <PopoverTitle className="px-4 pt-3 pb-1">{ttd.picker.title}</PopoverTitle>
        {body}
      </PopoverContent>
    </Popover>
  )
}
