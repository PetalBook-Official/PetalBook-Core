import { useRef, useState, type HTMLAttributes, type ReactNode } from 'react'
import { ArrowLeft, Check } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Reveal, Steps } from '@/components/ui/motion'
import { tan } from '@/i18n/announcements'
import { dropKept, useKept } from '@/lib/kept'
import { ScrollDown } from '@/components/ui/scroll-down'

const tv = tan.version

export interface Pick {
  value: string
  label: string
  note?: string
}

// What a popover holds where one of a few values is picked, or another is typed: the list, and in its place the field.
// `keep` names the field: what was typed and not sent is there when it is opened again.
export function PickOrType({
  label,
  options,
  value,
  onPick,
  type,
  field,
  ok,
  invalid,
  keep,
  inputMode,
  placeholder,
  empty,
}: {
  label: string
  options: Pick[]
  value: string
  onPick: (value: string) => void
  type: string
  field: string
  ok: (typed: string) => boolean
  invalid: string
  keep: string
  inputMode?: HTMLAttributes<HTMLInputElement>['inputMode']
  placeholder?: string
  // Said where the list has no choices of its own (still read, or none).
  empty?: ReactNode
}) {
  const [typed, setTyped] = useKept(keep, '')
  const [typing, setTyping] = useState(false)
  const [wrong, setWrong] = useState(false)
  const other = useRef<HTMLButtonElement>(null)
  const done = () => {
    const v = typed.trim()
    if (!ok(v)) return setWrong(true)
    dropKept(keep)
    onPick(v)
  }
  // In a low window the list gets shorter, and all else stays: down to two rows, and the one below them.
  const shrinks = !typing && options.length > 2
  return (
    <Steps
      step={typing ? 'type' : 'list'}
      depth={typing ? 1 : 0}
      className={`flex min-w-0 flex-col ${shrinks ? 'min-h-27 pointer-coarse:min-h-33' : 'shrink-0'}`}
    >
      {typing ? (
        <form
          key="type"
          data-slot="pick-type"
          className="grid gap-3 p-1.5"
          onSubmit={(e) => {
            e.preventDefault()
            e.stopPropagation()
            done()
          }}
        >
          <Label className="grid gap-1.5">
            {field}
            <Input
              autoFocus
              value={typed}
              inputMode={inputMode}
              placeholder={placeholder}
              autoComplete="off"
              spellCheck={false}
              aria-invalid={wrong || undefined}
              onChange={(e) => {
                setTyped(e.target.value)
                setWrong(false)
              }}
            />
          </Label>
          <Reveal open={wrong}>
            <p role="alert" className="text-xs text-danger-text">
              {invalid}
            </p>
          </Reveal>
          <div className="flex justify-between gap-3">
            <Button
              type="button"
              variant="ghost"
              onClick={() => {
                setTyping(false)
                requestAnimationFrame(() => other.current?.focus())
              }}
            >
              <ArrowLeft aria-hidden="true" />
              {tv.back}
            </Button>
            <Button type="submit">{tv.done}</Button>
          </div>
        </form>
      ) : (
        <div key="list" className={`flex min-w-0 flex-col ${shrinks ? 'min-h-0 shrink!' : ''}`}>
          <ScrollDown
            both
            role="group"
            aria-label={label}
            className={`grid max-h-60 min-w-0 overscroll-contain ${shrinks ? '' : 'shrink-0'}`}
          >
            {options.map((o) => (
              <button
                key={o.value}
                type="button"
                data-pick={o.value}
                aria-pressed={o.value === value}
                onClick={() => onPick(o.value)}
                className={ITEM}
              >
                <Check className={`size-4 shrink-0 ${o.value === value ? '' : 'invisible'}`} aria-hidden="true" />
                <span className="min-w-0 flex-1 truncate font-medium tabular-nums">{o.label}</span>
                {o.note && <span className="shrink-0 text-xs text-muted-foreground tabular-nums">{o.note}</span>}
              </button>
            ))}
          </ScrollDown>
          {empty}
          <button
            ref={other}
            type="button"
            data-pick-type=""
            onClick={() => setTyping(true)}
            className={`${ITEM} shrink-0`}
          >
            <span className="size-4 shrink-0" />
            <span className="text-muted-foreground">{type}</span>
          </button>
        </div>
      )}
    </Steps>
  )
}

const ITEM =
  'flex min-h-9 w-full min-w-0 items-center gap-2 rounded-md px-2 text-left text-sm outline-none transition-colors duration-fast hover:bg-muted focus-visible:bg-muted pointer-coarse:min-h-11 motion-reduce:transition-none'
