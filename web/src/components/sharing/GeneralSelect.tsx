// General access as two controls side by side: who may open it, and what they may do. Each is a field that opens a short
// list with a line about every choice. A choice that cannot be picked stays in the list and says why in place of that
// line (a native select cannot).

import { useState } from 'react'
import { ChevronDown, type LucideIcon } from 'lucide-react'
import type { GeneralAccess } from '@/api/types'
import { Spinner } from '@/components/common'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Reveal, Swap } from '@/components/ui/motion'
import { t } from '@/i18n'
import { tsh } from '@/i18n/sharing'
import { LEVELS, startAt, STEPS, stepOf, type Step } from './general'

export interface Choice {
  value: string
  icon?: LucideIcon
  name: string
  about?: string
  // Why it cannot be picked; undefined: it can.
  why?: string
}

export function ChoiceMenu({
  slot,
  label,
  value,
  choices,
  busy,
  spin,
  describedBy,
  align,
  marked = false,
  field = false,
  id,
  text,
  textClass = '',
  onChange,
}: {
  slot: string
  label: string
  value: string
  choices: readonly Choice[]
  // A change is on its way: nothing opens. `spin`: it is this field's.
  busy: boolean
  spin: boolean
  describedBy?: string
  align: 'start' | 'end'
  // The field shows the icon of the choice, as its list does.
  marked?: boolean
  // In a form: the look and the heights of a select (ui/native-select).
  field?: boolean
  id?: string
  // What the field says where that is none of the choices.
  text?: string
  textClass?: string
  onChange: (value: string) => void
}) {
  const [open, setOpen] = useState(false)
  const now = choices.find((c) => c.value === value)
  const Icon = marked ? now?.icon : undefined
  return (
    // It is not disabled while a change is on its way: a disabled field would lose the focus.
    <DropdownMenu open={open && !busy} onOpenChange={(o) => setOpen(o && !busy)}>
      <DropdownMenuTrigger
        id={id}
        data-slot={slot}
        data-return={slot}
        aria-label={t.fmt.labeled(label, text ?? now?.name ?? '')}
        aria-describedby={describedBy}
        aria-busy={busy || undefined}
        className={`flex touch-hit-y w-full min-w-0 items-center gap-2 rounded-lg border border-input px-2.5 text-left outline-none transition-[color,background-color,border-color,opacity] hover:bg-muted/50 focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 data-popup-open:bg-muted/50 dark:bg-input/30 ${field ? 'min-h-8 bg-transparent py-1 pr-2 text-base pointer-coarse:min-h-9 md:text-sm' : 'min-h-9 bg-background py-1.5 text-sm'} ${busy ? 'opacity-70' : ''}`}
      >
        {Icon && (
          <Icon key={`${value}-icon`} aria-hidden="true" className="pb-fade size-4 shrink-0 text-muted-foreground" />
        )}
        <span key={text ?? value} className={`pb-fade min-w-0 flex-1 break-words ${textClass}`}>
          {text ?? now?.name}
        </span>
        {spin ? (
          <Spinner className="size-4 shrink-0" />
        ) : (
          <ChevronDown aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
        )}
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align={align}
        className="w-auto max-w-[min(22rem,var(--available-width))] min-w-(--anchor-width)"
      >
        <DropdownMenuRadioGroup value={value} onValueChange={(v: string) => v !== value && onChange(v)}>
          {choices.map((c) => (
            <DropdownMenuRadioItem
              key={c.value}
              value={c.value}
              closeOnClick
              disabled={c.why !== undefined}
              // The reason is read and seen at full strength; the choice alone is dimmed.
              className="min-h-9 items-start gap-2 py-2 data-disabled:opacity-100"
            >
              {c.icon && (
                <c.icon
                  aria-hidden="true"
                  className={`mt-0.5 text-muted-foreground ${c.why === undefined ? '' : 'opacity-50'}`}
                />
              )}
              <span className="min-w-0 flex-1 break-words">
                <span className={c.why === undefined ? '' : 'opacity-50'}>{c.name}</span>
                {(c.why ?? c.about) && <span className="block text-xs text-muted-foreground">{c.why ?? c.about}</span>}
              </span>
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

export function GeneralSelect({
  value,
  org,
  why,
  hideRefused = false,
  steps = STEPS,
  onChange,
  busy = false,
  describedBy,
  label = tsh.general,
}: {
  value: GeneralAccess
  org: string
  // Why a choice cannot be made; undefined: it can.
  why: (g: GeneralAccess) => string | undefined
  // Leaves out what cannot be chosen, in place of saying why.
  hideRefused?: boolean
  // The steps there are here: a space without an organization has no such step.
  steps?: readonly Step[]
  onChange: (g: GeneralAccess) => void
  busy?: boolean
  describedBy?: string
  // What it is the access to, for a screen reader.
  label?: string
}) {
  const can = (g: GeneralAccess) => why(g) === undefined
  const start = (who: GeneralAccess['who']) => (who === value.who ? value : startAt(who, value, can))
  const shown = (c: Choice) => !hideRefused || c.why === undefined
  const step = stepOf(value.who)
  const who: Choice[] = steps.map((s) => ({
    value: s.who,
    icon: s.icon,
    name: s.name(org),
    about: s.about(org),
    why: why(startAt(s.who, value, can)),
  }))
  const what: Choice[] = step.levels.map((access) => ({
    value: access,
    ...LEVELS[access],
    ...(step.levelAbout && { about: step.levelAbout(access) }),
    why: why({ who: value.who, access }),
  }))
  const both = what.length > 0
  // Which of the two was used last: it shows that the change is on its way.
  const [used, setUsed] = useState<'who' | 'what'>('who')
  const change = (by: 'who' | 'what', g: GeneralAccess) => {
    setUsed(by)
    onChange(g)
  }
  return (
    <div className="grid min-w-0 gap-1.5">
      {/* The second control takes its room from the first, beside it, or below it on a phone. */}
      <div
        className={`grid min-w-0 transition-[grid-template-columns] duration-base ease-move motion-reduce:transition-none ${both ? 'sm:grid-cols-[minmax(0,1fr)_9rem]' : 'sm:grid-cols-[minmax(0,1fr)_0rem]'}`}
      >
        <ChoiceMenu
          slot="general-who"
          label={t.fmt.labeled(label, tsh.who)}
          value={value.who}
          choices={who.filter(shown)}
          busy={busy}
          spin={busy && used === 'who'}
          describedBy={describedBy}
          align="start"
          marked
          onChange={(v) => change('who', start(v as GeneralAccess['who']))}
        />
        <Reveal open={both} className="max-sm:pt-2 sm:pl-2">
          <ChoiceMenu
            slot="general-what"
            label={t.fmt.labeled(label, tsh.what)}
            value={value.access}
            choices={what.filter(shown)}
            busy={busy}
            spin={busy && used === 'what'}
            align="end"
            onChange={(v) => change('what', { who: value.who, access: v as GeneralAccess['access'] })}
          />
        </Reveal>
      </div>
      <Swap on={value.who}>
        <span className="block text-xs break-words text-muted-foreground">{step.about(org)}</span>
      </Swap>
    </div>
  )
}
