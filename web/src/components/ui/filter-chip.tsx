import { OverList } from '@/components/ui/layerHead'
import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent, type ReactNode } from 'react'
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
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { tc } from '@/i18n/console'
import { ScrollDown } from '@/components/ui/scroll-down'

// A filter as a chip: "+ Role" while it is not set, "Role: Member" once it is, with a × that clears it. It opens a small
// menu of the choices (or, for a text filter, a field). A chip is 32px with a pointer and 36px on a touch screen (the
// height of a field and of a default button beside it); on touch its tap area is 44px tall by an invisible box
// (touch-hit-y: the chips sit side by side, so it grows no wider). The × grows the same way, so its box never reaches
// the chip's own trigger.
const FRAME =
  'inline-flex max-w-full min-w-0 items-center rounded-lg border text-sm transition-colors select-none [-webkit-touch-callout:none] keys:has-[:focus-visible]:ring-2 keys:has-[:focus-visible]:ring-ring/50'
const UNSET = 'border-dashed border-border text-muted-foreground hover:bg-muted hover:text-foreground'
const SET = 'border-solid border-border bg-secondary text-foreground'
// The frame has a 1px border, so the body is 2px short of the chip's height: 30px inside a 32px chip, 34 inside 36.
const BODY =
  'inline-flex h-[30px] min-w-0 flex-1 touch-hit-y items-center pointer-coarse:h-[34px] gap-1.5 rounded-lg px-2.5 outline-none'

// How long a finger rests on a chip before it says its text in full.
const HOLD_MS = 500

// The frame of a chip. It is never wider than its row: a longer text ends in "…", and is said in full (`text`) while the
// pointer rests on the chip or once a finger has held it. The tap that ends a hold opens nothing.
function ChipFrame({ name, set, text, children }: { name?: string; set: boolean; text: string; children: ReactNode }) {
  const [open, setOpen] = useState(false)
  const frame = useRef<HTMLSpanElement>(null)
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const held = useRef(false)
  // A tap gives the chip the focus too, which is no wish to read it.
  const touch = useRef(false)
  useEffect(() => () => clearTimeout(timer.current), [])
  const cut = () => {
    const el = frame.current?.querySelector('[data-slot="chip-text"]')
    return !!el && el.scrollWidth > el.clientWidth
  }
  return (
    <Tooltip open={open} onOpenChange={(next) => setOpen(next && !touch.current && cut())}>
      <TooltipTrigger
        delay={300}
        render={
          <span
            ref={frame}
            data-slot="filter-chip"
            data-chip={name}
            data-set={set ? '' : undefined}
            className={`${FRAME} ${set ? SET : UNSET}`}
            onPointerEnter={(e) => {
              touch.current = e.pointerType !== 'mouse'
            }}
            onPointerDownCapture={(e) => {
              held.current = false
              clearTimeout(timer.current)
              touch.current = e.pointerType !== 'mouse'
              if (!touch.current) return
              setOpen(false)
              timer.current = setTimeout(() => {
                if (!cut()) return
                held.current = true
                setOpen(true)
              }, HOLD_MS)
            }}
            onPointerUpCapture={() => clearTimeout(timer.current)}
            onPointerCancelCapture={() => clearTimeout(timer.current)}
            onContextMenu={(e) => {
              if (held.current) e.preventDefault()
            }}
            // The mouse events a browser sends after a touch: a menu opens on the first of them.
            onMouseDownCapture={(e) => {
              if (held.current) e.stopPropagation()
            }}
            onClickCapture={(e) => {
              if (!held.current) return
              held.current = false
              e.preventDefault()
              e.stopPropagation()
            }}
          />
        }
      >
        {children}
      </TooltipTrigger>
      <TooltipContent className="wrap-anywhere">{text}</TooltipContent>
    </Tooltip>
  )
}

function ChipFace({ label, value, set }: { label: string; value: string; set: boolean }) {
  return (
    <>
      {set ? (
        <span key={value} data-slot="chip-text" className="pb-fade min-w-0 truncate">
          {tc.chips.set(label, value)}
        </span>
      ) : (
        <>
          <Plus className="size-3.5 shrink-0" aria-hidden="true" />
          <span data-slot="chip-text" className="min-w-0 truncate">
            {label}
          </span>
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
      className="pb-fade mr-0.5 inline-flex size-6 shrink-0 items-center justify-center rounded-md text-muted-foreground outline-none hover:bg-background hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50 pointer-coarse:size-7 touch-hit-y"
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
    <ChipFrame name={name} set={set} text={set ? tc.chips.set(label, current?.label ?? value) : label}>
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
    </ChipFrame>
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
    <ChipFrame name={name} set={set} text={set ? tc.chips.set(label, shown ?? value) : label}>
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger className={`${BODY} ${set ? 'pr-1.5' : ''}`}>
          <ChipFace label={label} value={shown ?? value} set={set} />
        </PopoverTrigger>
        <PopoverContent align="start" className="w-72">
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
              className="min-w-0 flex-1"
            />
            <Button type="submit" variant="outline">
              {tc.chips.applyText}
            </Button>
          </form>
        </PopoverContent>
      </Popover>
      {set && <ClearChip label={label} onClear={() => onChange('')} />}
    </ChipFrame>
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
    <ChipFrame name={name} set={on} text={label}>
      <button type="button" aria-pressed={on} onClick={() => onChange(!on)} className={BODY}>
        {on ? (
          <Check className="size-3.5 shrink-0" aria-hidden="true" />
        ) : (
          <Plus className="size-3.5 shrink-0" aria-hidden="true" />
        )}
        <span data-slot="chip-text" className="min-w-0 truncate">
          {label}
        </span>
      </button>
    </ChipFrame>
  )
}

// A filter of one choice among many: the menu has a search from ten choices on. `shown` is all the chip says once it is
// set, where the label and the value would not read as one.
export function SearchFilterChip({
  label,
  value,
  shown,
  options,
  onChange,
  allLabel,
  searchLabel,
  noMatch,
  name,
}: {
  label: string
  value: string
  shown: string
  options: readonly ChipOption[]
  onChange: (v: string) => void
  allLabel: string
  searchLabel: string
  noMatch: string
  name?: string
}) {
  const [open, setOpen] = useState(false)
  const [text, setText] = useState('')
  const set = value !== ''
  const q = text.trim().toLowerCase()
  const found = options.filter((o) => o.label.toLowerCase().includes(q))
  const choices = q ? found : [{ value: '', label: allLabel }, ...found]
  const pick = (v: string) => {
    onChange(v)
    setOpen(false)
  }
  // The arrows go from choice to choice, and from the search into them.
  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return
    const all = [...e.currentTarget.querySelectorAll<HTMLElement>('[role="option"]')]
    const at = all.indexOf(document.activeElement as HTMLElement)
    const to = e.key === 'ArrowDown' ? Math.min(all.length - 1, at + 1) : Math.max(0, at - 1)
    all[to]?.focus()
    e.preventDefault()
  }
  return (
    <ChipFrame name={name} set={set} text={set ? shown : label}>
      <Popover
        open={open}
        onOpenChange={(next) => {
          setOpen(next)
          setText('')
        }}
      >
        <PopoverTrigger className={`${BODY} ${set ? 'pr-1.5' : ''}`}>
          {set ? (
            <span key={shown} data-slot="chip-text" className="pb-fade min-w-0 truncate">
              {shown}
            </span>
          ) : (
            <ChipFace label={label} value="" set={false} />
          )}
        </PopoverTrigger>
        <PopoverContent align="start" className="w-64 gap-1 rounded-lg p-1">
          {/* (No box of its own: in a low window the list gets shorter, and the search stays.) */}
          <div onKeyDown={onKey} className="contents">
            {options.length >= 10 && (
              <OverList>
                <Input
                  type="search"
                  aria-label={searchLabel}
                  placeholder={searchLabel}
                  value={text}
                  onChange={(e) => setText(e.target.value)}
                  autoComplete="off"
                  spellCheck={false}
                />
              </OverList>
            )}
            <ScrollDown role="listbox" aria-label={label} className="max-h-64">
              {choices.map((o) => (
                <button
                  key={o.value}
                  type="button"
                  role="option"
                  aria-selected={o.value === value}
                  title={o.label}
                  onClick={() => pick(o.value)}
                  className="flex min-h-10 w-full items-center gap-2 rounded-md px-2 text-left text-sm outline-none hover:bg-accent focus-visible:bg-accent pointer-coarse:min-h-row"
                >
                  <span className="min-w-0 flex-1 truncate">{o.label}</span>
                  {o.value === value && <Check className="size-4 shrink-0" aria-hidden="true" />}
                </button>
              ))}
            </ScrollDown>
            {found.length === 0 && <p className="px-2 py-2 text-sm text-muted-foreground">{noMatch}</p>}
          </div>
        </PopoverContent>
      </Popover>
      {set && <ClearChip label={label} onClear={() => onChange('')} />}
    </ChipFrame>
  )
}
