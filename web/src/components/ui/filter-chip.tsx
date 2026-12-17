import { useState, type FormEvent } from 'react'
import { Check, ChevronDown, Plus, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Input } from '@/components/ui/input'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { tc } from '@/i18n/console'

// A filter as a chip: "+ Role" while it is not set, "Role: Member" once it is, with a × that clears it. It opens a small
// menu of the choices (or, for a text filter, a field). A chip is 32px with a pointer and 36px on a touch screen (the
// height of a field and of a default button beside it); on touch its tap area is 44px tall by an invisible box
// (touch-hit-y: the chips sit side by side, so it grows no wider). The × grows the same way, so its box never reaches
// the chip's own trigger.
const FRAME =
  'inline-flex max-w-full min-w-0 items-center rounded-lg border text-sm transition-colors has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring/50'
const UNSET = 'border-dashed border-border text-muted-foreground hover:bg-muted hover:text-foreground'
const SET = 'border-solid border-border bg-secondary text-foreground'
// The frame has a 1px border, so the body is 2px short of the chip's height: 30px inside a 32px chip, 34 inside 36.
const BODY =
  'inline-flex h-[30px] min-w-0 flex-1 touch-hit-y items-center pointer-coarse:h-[34px] gap-1.5 rounded-lg px-2.5 outline-none'

function ChipFace({ label, value, set }: { label: string; value: string; set: boolean }) {
  return (
    <>
      {set ? (
        <span className="min-w-0 truncate">{tc.chips.set(label, value)}</span>
      ) : (
        <>
          <Plus className="size-3.5 shrink-0" aria-hidden="true" />
          <span className="truncate">{label}</span>
        </>
      )}
      {set && <ChevronDown className="size-3.5 shrink-0 opacity-60" aria-hidden="true" />}
    </>
  )
}

function ClearChip({ label, onClear }: { label: string; onClear: () => void }) {
  return (
    <button
      type="button"
      aria-label={tc.chips.clear(label)}
      onClick={onClear}
      className="mr-0.5 inline-flex size-6 shrink-0 items-center justify-center rounded-md text-muted-foreground outline-none hover:bg-background hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50 pointer-coarse:size-7 touch-hit-y"
    >
      <X className="size-3.5" aria-hidden="true" />
    </button>
  )
}

export interface ChipOption {
  value: string
  label: string
  // A heading the option is listed under (options of one group are next to each other).
  group?: string
}

// The options in runs of one group, each run under its heading (options with no group are one run with none).
function sections(options: readonly ChipOption[]): { group?: string; options: ChipOption[] }[] {
  const out: { group?: string; options: ChipOption[] }[] = []
  for (const o of options) {
    const last = out.at(-1)
    if (last && last.group === o.group) last.options.push(o)
    else out.push({ group: o.group, options: [o] })
  }
  return out
}

// A filter of one choice among a few. `value` '' is unset; `allLabel` is the menu's own way back to it.
export function FilterChip({
  label,
  value,
  options,
  onChange,
  allLabel,
  name,
  required = false,
}: {
  label: string
  value: string
  options: readonly ChipOption[]
  onChange: (v: string) => void
  allLabel: string
  // A hook for tests and styling: which filter this is.
  name?: string
  // One of the choices always applies (open or closed): there is no "all" and nothing to clear.
  required?: boolean
}) {
  const current = options.find((o) => o.value === value)
  const set = value !== ''
  return (
    <span
      data-slot="filter-chip"
      data-chip={name}
      data-set={set ? '' : undefined}
      className={`${FRAME} ${set ? SET : UNSET}`}
    >
      <DropdownMenu>
        <DropdownMenuTrigger className={`${BODY} ${set ? 'pr-1.5' : ''}`}>
          <ChipFace label={label} value={current?.label ?? value} set={set} />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="max-h-80 min-w-44">
          <DropdownMenuRadioGroup value={value} onValueChange={(v) => onChange(String(v))}>
            {!required && (
              <DropdownMenuRadioItem value="" className="min-h-10" closeOnClick>
                {allLabel}
              </DropdownMenuRadioItem>
            )}
            {sections(options).map((sec) => (
              <DropdownMenuGroup key={sec.group ?? ''}>
                {sec.group && <DropdownMenuLabel>{sec.group}</DropdownMenuLabel>}
                {sec.options.map((o) => (
                  <DropdownMenuRadioItem key={o.value} value={o.value} className="min-h-10" closeOnClick>
                    {o.label}
                  </DropdownMenuRadioItem>
                ))}
              </DropdownMenuGroup>
            ))}
          </DropdownMenuRadioGroup>
        </DropdownMenuContent>
      </DropdownMenu>
      {set && !required && <ClearChip label={label} onClear={() => onChange('')} />}
    </span>
  )
}

// A filter of free text (an identifier, say): the chip opens a field, applied with Enter or the button. `shown` is what
// the chip says when it is set (a name for the identifier, when it is known).
export function TextFilterChip({
  label,
  value,
  shown,
  placeholder,
  onChange,
  name,
}: {
  label: string
  value: string
  shown?: string
  placeholder?: string
  onChange: (v: string) => void
  name?: string
}) {
  const [open, setOpen] = useState(false)
  const set = value !== ''
  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    const text = String(new FormData(e.currentTarget).get('value') ?? '').trim()
    onChange(text)
    setOpen(false)
  }
  return (
    <span
      data-slot="filter-chip"
      data-chip={name}
      data-set={set ? '' : undefined}
      className={`${FRAME} ${set ? SET : UNSET}`}
    >
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger className={`${BODY} ${set ? 'pr-1.5' : ''}`}>
          <ChipFace label={label} value={shown ?? value} set={set} />
        </PopoverTrigger>
        <PopoverContent align="start" className="w-72 max-w-[calc(100vw-1rem)] p-3">
          <form className="flex items-center gap-2" onSubmit={submit}>
            <Input
              name="value"
              aria-label={label}
              key={value}
              defaultValue={value}
              placeholder={placeholder}
              autoComplete="off"
              spellCheck={false}
              autoFocus
              className="h-10 min-w-0 flex-1 pointer-coarse:h-9"
            />
            <Button type="submit" variant="outline" className="h-10 pointer-coarse:h-9">
              {tc.chips.applyText}
            </Button>
          </form>
        </PopoverContent>
      </Popover>
      {set && <ClearChip label={label} onClear={() => onChange('')} />}
    </span>
  )
}

// A yes-or-no filter (only the pinned ones, say) as a chip that is pressed while it is on: one tap sets it, another clears it.
export function ToggleChip({
  label,
  on,
  onChange,
  name,
}: {
  label: string
  on: boolean
  onChange: (on: boolean) => void
  name?: string
}) {
  return (
    <span
      data-slot="filter-chip"
      data-chip={name}
      data-set={on ? '' : undefined}
      className={`${FRAME} ${on ? SET : UNSET}`}
    >
      <button type="button" aria-pressed={on} onClick={() => onChange(!on)} className={BODY}>
        {on ? (
          <Check className="size-3.5 shrink-0" aria-hidden="true" />
        ) : (
          <Plus className="size-3.5 shrink-0" aria-hidden="true" />
        )}
        <span className="truncate">{label}</span>
      </button>
    </span>
  )
}
