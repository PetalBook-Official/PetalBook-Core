import { useId, useMemo, useRef, useState } from 'react'
import type { ComponentProps, KeyboardEvent, ReactNode, RefObject } from 'react'
import { X } from 'lucide-react'
import { ListRoom } from '@/components/ui/list-room'
import { Rows } from '@/components/ui/motion'
import { LIST_GAP, listPlace, useListRoom } from '@/lib/listRoom'
import { usePops } from './pop'

// One suggestion: a value, how many pages use it (when it is a used one), and whether it is a preset.
export interface Suggestion {
  value: string
  pages?: number
  preset?: boolean
}

// As high as the list gets, a row of it to a finger, and what is around the rows.
const MOST = 240
const ROW = 44
const AROUND = 8

function List({ ref, ...props }: ComponentProps<'ul'> & { ref: RefObject<HTMLUListElement | null> }) {
  usePops(ref)
  return <ul ref={ref} {...props} />
}

// Chips plus an input with a list of suggestions below it: the one control for tags and for sources.
//
//   typing           filters the suggestions: used values first, then the presets
//   Tab              completes the first suggestion into the box (and stays)
//   ArrowDown/Up     move through the suggestions; Enter on one adds it
//   Enter, comma     adds what is typed as a chip; blur does the same
//   Backspace        in the empty box takes off the last chip
//   Escape           closes the list
//
// The list sits under the input, as wide as the row on a phone; over it where there is more room (lib/listRoom).
export function ChipInput({
  values,
  onChange,
  used,
  presets = [],
  icon,
  placeholder,
  label,
  removeLabel,
  readOnly = false,
  maxSuggestions = 8,
}: {
  values: string[]
  onChange: (values: string[]) => void
  used: { value: string; pages: number }[]
  presets?: string[]
  icon: ReactNode
  placeholder: string
  label: string
  removeLabel: (value: string) => string
  readOnly?: boolean
  maxSuggestions?: number
}) {
  const [text, setText] = useState('')
  const [focused, setFocused] = useState(false)
  const [open, setOpen] = useState(true)
  const [active, setActive] = useState(-1)
  const listId = useId()
  const field = useRef<HTMLInputElement>(null)
  const list = useRef<HTMLUListElement>(null)

  const matches = useMemo(() => {
    const q = text.trim().toLowerCase()
    const fits = (v: string) => !values.includes(v) && (q === '' || v.toLowerCase().includes(q))
    const first: Suggestion[] = used.filter((u) => fits(u.value)).map((u) => ({ value: u.value, pages: u.pages }))
    const seen = new Set(first.map((s) => s.value))
    const rest: Suggestion[] = presets.filter((p) => !seen.has(p) && fits(p)).map((p) => ({ value: p, preset: true }))
    return [...first, ...rest].slice(0, maxSuggestions)
  }, [used, presets, values, text, maxSuggestions])

  const showList = focused && open && matches.length > 0
  useListRoom(field, list, showList, MOST)
  const listRoom = matches.length > 0 ? LIST_GAP + Math.min(MOST, matches.length * ROW + AROUND) : 0

  const commit = (raw: string) => {
    const v = raw.replace(/[,，\r\n]+/g, ' ').trim()
    setText('')
    setActive(-1)
    if (v && !values.includes(v)) onChange([...values, v])
  }

  const leave = () => {
    setFocused(false)
    if (text.trim()) commit(text)
  }

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.nativeEvent.isComposing) return
    if (e.key === 'Enter') {
      e.preventDefault()
      commit(active >= 0 && matches[active] ? matches[active].value : text)
    } else if (e.key === 'Tab' && !e.shiftKey && text.trim() !== '' && matches.length > 0 && open) {
      // Complete the first suggestion into the box, so Enter then adds it.
      e.preventDefault()
      setText(matches[active >= 0 ? active : 0].value)
      setActive(-1)
    } else if (e.key === 'Backspace' && text === '' && values.length) {
      onChange(values.slice(0, -1))
    } else if (e.key === 'ArrowDown' && matches.length) {
      e.preventDefault()
      setOpen(true)
      setActive((i) => (i + 1) % matches.length)
    } else if (e.key === 'ArrowUp' && matches.length) {
      e.preventDefault()
      setOpen(true)
      setActive((i) => (i <= 0 ? matches.length - 1 : i - 1))
    } else if (e.key === 'Escape' && focused && open && matches.length > 0) {
      // The list closes, and that is all this Escape does (a panel around the field leaves it alone).
      e.preventDefault()
      setActive(-1)
      setOpen(false)
    }
  }

  const chip =
    'inline-flex h-6 max-w-full min-w-0 items-center rounded-full bg-secondary text-xs text-secondary-foreground'

  // Read only: the chips as they are, with nothing to add or take away.
  if (readOnly) {
    if (values.length === 0) return null
    return (
      <Rows as="div" className="flex flex-wrap items-center gap-1.5" role="group" aria-label={label}>
        {icon}
        {values.map((v) => (
          <span key={v} title={v} className={`${chip} px-2.5`}>
            <span className="truncate">{v}</span>
          </span>
        ))}
      </Rows>
    )
  }

  return (
    // (Marked while nothing is in it: print leaves it out.)
    <div data-chips data-empty={(values.length === 0 && text.trim() === '') || undefined} className="relative">
      <Rows as="div" className="flex flex-wrap items-center gap-1.5" role="group" aria-label={label}>
        {icon}
        {values.map((v) => (
          <span key={v} title={v} className={`${chip} gap-1 pr-1 pl-2.5`}>
            <span className="truncate">{v}</span>
            <button
              type="button"
              aria-label={removeLabel(v)}
              onClick={() => onChange(values.filter((x) => x !== v))}
              // Drawn at 16px; on a touch screen the box of touch-hit makes 44px to hit.
              className="flex size-4 shrink-0 touch-hit items-center justify-center rounded-full text-muted-foreground hover:bg-foreground/10 hover:text-foreground"
            >
              <X className="size-3 shrink-0" />
            </button>
          </span>
        ))}
        <input
          ref={field}
          data-list-room={listRoom || undefined}
          role="combobox"
          aria-expanded={showList}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={showList && active >= 0 && matches[active] ? `${listId}-${active}` : undefined}
          value={text}
          onChange={(e) => {
            const v = e.target.value
            // A typed comma ends the chip, like Enter. (Not while composing:
            // the IME may be producing a full-width comma as punctuation.)
            if (/[,，]$/.test(v) && !(e.nativeEvent as InputEvent).isComposing) commit(v)
            else {
              setText(v)
              setActive(-1)
              setOpen(true)
            }
          }}
          onKeyDown={onKeyDown}
          onFocus={() => {
            setFocused(true)
            setOpen(true)
          }}
          onBlur={(e) => {
            // The suggestions are read by scrolling (lib/keyboardAway): what is typed stays as it is.
            if (e.relatedTarget?.id !== listId) leave()
          }}
          placeholder={values.length ? '' : placeholder}
          aria-label={placeholder}
          className="h-8 min-w-24 flex-1 bg-transparent text-sm outline-none placeholder:text-muted-foreground/60 sm:h-6"
        />
      </Rows>
      {showList && (
        <List
          ref={list}
          id={listId}
          role="listbox"
          onBlur={(e) => e.relatedTarget !== field.current && leave()}
          className={`${listPlace} origin-top max-h-60 w-full overflow-auto rounded-lg bg-popover p-1 text-sm shadow-md ring-1 ring-foreground/10 sm:left-5 sm:w-64`}
        >
          {matches.map((m, i) => (
            <li
              key={m.value}
              id={`${listId}-${i}`}
              role="option"
              aria-selected={i === active}
              // mousedown, not click: the input must not lose focus first.
              onMouseDown={(e) => {
                e.preventDefault()
                commit(m.value)
                // Chosen from the list alone, without the keyboard: that is all.
                if (document.activeElement !== field.current) setFocused(false)
              }}
              className={`flex min-h-10 cursor-pointer items-center justify-between rounded-md px-2 py-1.5 transition-colors sm:min-h-0 ${i === active ? 'bg-muted' : 'hover:bg-muted/60'}`}
            >
              <span className="truncate">{m.value}</span>
              {m.pages !== undefined && <span className="text-xs text-muted-foreground tabular-nums">{m.pages}</span>}
            </li>
          ))}
        </List>
      )}
      {showList && <ListRoom px={listRoom} />}
    </div>
  )
}
