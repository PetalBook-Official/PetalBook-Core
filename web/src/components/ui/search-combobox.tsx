import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react'
import { Check, ChevronsUpDown } from 'lucide-react'
import { Input } from '@/components/ui/input'
import { ListRoom } from '@/components/ui/list-room'
import { LIST_GAP, listPlace, useListRoom } from '@/lib/listRoom'
import { ScrollDown } from '@/components/ui/scroll-down'
import { bringRow } from '@/components/ui/scroll-fade'

// As high as the list gets.
const MOST = 256

export interface ComboOption {
  id: string
  label: string
  // What tells two of the same label apart (a slug), after it.
  sub?: string
}

// A field that picks one of a list that is searched as it is typed: the combobox pattern of ARIA 1.2 (a text field that
// owns a listbox; the focus stays in the field, which names the active option with `aria-activedescendant`). The list is the
// caller's (`options`: what the server found for `onQuery`'s text, a few at a time); this keeps the keys and the words a
// screen reader hears. Closed, the field shows the name of what is picked; opened, typing replaces it by a search, and
// Escape (or leaving the field) gives it back. Arrow keys open it and move; Enter takes the active option; Tab leaves.
export function SearchCombobox({
  id,
  label,
  value,
  valueLabel,
  options,
  placeholder,
  status,
  none,
  more,
  loading,
  failed,
  onQuery,
  onOpenChange,
  onSelect,
  slot,
  className = '',
}: {
  id: string
  // What the field is, for a screen reader (the visible label is the caller's, for the id).
  label?: string
  // The option that is picked, and its name.
  value: string
  valueLabel: string
  options: ComboOption[]
  placeholder: string
  // What is said (to a screen reader) of the list.
  status: { loading: string; failed: string; results: (n: number) => string }
  // Said in the list when the search found nothing.
  none: string
  // Said at the end of the list when there is more than it shows; empty for no more.
  more: string
  // The list is not yet the answer for the text: the search is on its way. Enter takes nothing then.
  loading: boolean
  failed: boolean
  // The text typed (as it is; the caller waits for a pause before it asks); '' for the list as it starts.
  onQuery: (text: string) => void
  onOpenChange?: (open: boolean) => void
  onSelect: (id: string) => void
  // The prefix of the data-slot of the parts, so that a page can name its own.
  slot: string
  className?: string
}) {
  const listId = `${id}-list`
  const uid = useId()
  const [open, setOpenState] = useState(false)
  const [typing, setTyping] = useState(false)
  const [text, setText] = useState('')
  const [active, setActive] = useState(-1)
  // Whether the person has moved the active option or typed: until then it follows the picked one as the list arrives.
  const moved = useRef(false)
  const inputRef = useRef<HTMLInputElement>(null)
  const listRef = useRef<HTMLDivElement>(null)
  useListRoom(inputRef, listRef, open, MOST)
  const setOpen = (o: boolean) => {
    setOpenState(o)
    onOpenChange?.(o)
  }
  const close = () => {
    moved.current = false
    setOpen(false)
    setTyping(false)
    setText('')
    setActive(-1)
    onQuery('')
  }
  const selected = options.findIndex((o) => o.id === value)
  const optionId = (i: number) => `${uid}-opt-${i}`
  const results = options.filter((o) => o.id !== '').length
  // The active option stays in range as the list changes under it.
  const at = open && active >= 0 ? Math.min(active, options.length - 1) : -1
  useEffect(() => {
    if (open && !moved.current && !typing) setActive(selected >= 0 ? selected : options.length > 0 ? 0 : -1)
  }, [open, typing, selected, options.length])
  useEffect(() => {
    if (at >= 0) bringRow(document.getElementById(optionId(at)))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [at])
  const pick = (o: ComboOption) => {
    close()
    onSelect(o.id)
  }
  const show = () => {
    if (open) return
    setOpen(true)
    setActive(selected >= 0 ? selected : options.length > 0 ? 0 : -1)
  }
  const onKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      moved.current = true
      if (!open) return show()
      if (options.length === 0) return
      const step = e.key === 'ArrowDown' ? 1 : -1
      setActive(((((at < 0 ? (step === 1 ? -1 : 0) : at) + step) % options.length) + options.length) % options.length)
    } else if (e.key === 'Enter') {
      if (open && at >= 0) {
        e.preventDefault()
        // What was typed is being searched: the list shown is for the text before, and must not be taken.
        if (typing && loading) return
        pick(options[at])
      }
    } else if (e.key === 'Escape') {
      if (open) {
        e.preventDefault()
        e.stopPropagation()
        close()
      }
    } else if (e.key === 'Tab') {
      if (open) close()
    }
  }
  const said = failed ? status.failed : loading ? status.loading : status.results(results)
  return (
    <div
      className={`relative min-w-0 ${className}`}
      data-slot={`${slot}-box`}
      onBlur={(e) => {
        if (open && !e.currentTarget.contains(e.relatedTarget as Node | null)) close()
      }}
    >
      <Input
        ref={inputRef}
        id={id}
        data-list-room={LIST_GAP + MOST}
        role="combobox"
        aria-label={label}
        aria-autocomplete="list"
        aria-expanded={open}
        aria-controls={listId}
        aria-activedescendant={at >= 0 ? optionId(at) : undefined}
        autoComplete="off"
        spellCheck={false}
        placeholder={placeholder}
        className="h-10 pr-8 lg:h-8"
        title={typing ? undefined : valueLabel}
        value={typing ? text : valueLabel}
        onFocus={(e) => e.currentTarget.select()}
        onClick={show}
        onChange={(e) => {
          moved.current = true
          setTyping(true)
          setText(e.target.value)
          onQuery(e.target.value)
          if (!open) setOpen(true)
          setActive(e.target.value.trim() === '' ? -1 : 0)
        }}
        onKeyDown={onKey}
      />
      <ChevronsUpDown
        aria-hidden="true"
        className="pointer-events-none absolute top-1/2 right-2 size-4 -translate-y-1/2 text-muted-foreground"
      />
      <div role="status" data-slot={`${slot}-status`} className="sr-only">
        {open ? said : ''}
      </div>
      {open && (
        <div
          ref={listRef}
          className={`${listPlace} right-0 flex flex-col overflow-hidden rounded-lg border bg-popover text-popover-foreground shadow-md`}
          // Pressing in the list must not take the focus from the field (the field would close it).
          onMouseDown={(e) => e.preventDefault()}
        >
          <ScrollDown as="ul" id={listId} role="listbox" aria-label={label} className="min-h-0 py-1 empty:hidden">
            {options.map((o, i) => (
              <li
                key={o.id || 'none'}
                id={optionId(i)}
                role="option"
                aria-selected={o.id === value}
                data-id={o.id}
                title={o.sub ? `${o.label} (${o.sub})` : o.label}
                data-active={i === at ? '' : undefined}
                className="flex min-h-10 cursor-pointer items-center gap-2 px-2.5 py-1.5 text-sm data-[active]:bg-muted lg:min-h-8"
                onMouseMove={() => {
                  if (i === at) return
                  moved.current = true
                  setActive(i)
                }}
                onClick={() => pick(o)}
              >
                <Check className={`size-4 shrink-0 ${o.id === value ? '' : 'invisible'}`} aria-hidden="true" />
                <span data-slot="option-label" className="min-w-0 flex-1 truncate">
                  {o.label}
                </span>
                {o.sub && <span className="max-w-[40%] shrink-0 truncate text-xs text-muted-foreground">{o.sub}</span>}
              </li>
            ))}
          </ScrollDown>
          {results === 0 && !loading && !failed && (
            <p data-slot={`${slot}-none`} className="px-3 py-2 text-sm text-muted-foreground">
              {none}
            </p>
          )}
          {failed && <p className="px-3 py-2 text-sm text-danger-text">{status.failed}</p>}
          {more && !failed && (
            <p data-slot={`${slot}-more`} className="border-t px-3 py-2 text-xs text-muted-foreground">
              {more}
            </p>
          )}
        </div>
      )}
      {open && <ListRoom px={LIST_GAP + MOST} />}
    </div>
  )
}
