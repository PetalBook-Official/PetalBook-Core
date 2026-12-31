import { useFadeUnder } from '@/lib/scrolledUnder'
import * as React from 'react'
import { X } from 'lucide-react'
import { cn } from 'cn'
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from '@/components/ui/popover'
import { Sheet, SheetContent, SheetTitle, SheetTrigger } from '@/components/ui/sheet'
import { useFinePointer } from '@/hooks/use-fine-pointer'
import { useIsMobile } from '@/hooks/use-mobile'
import { t } from '@/i18n'
import { ScrollDown } from '@/components/ui/scroll-down'
import { bringRow } from '@/components/ui/scroll-fade'

// A list of actions that can be searched, behind a button. It is not a menu (Base UI's menu moves the focus to its
// items and finds items by the first letter typed, which is what a text field cannot live with): it is the combobox
// pattern. The focus stays in the search field, and the field says which option is active (`aria-activedescendant`);
// the options are a listbox; what is true of the thing the actions are about goes in a footer.
//
// A computer gets a popover with the field focused. Under 768 px it is a sheet from the bottom, and on a touch screen
// of any width the field is not focused when it opens: the on-screen keyboard would cover the list, so the list
// comes first and the field is there to be tapped.

export interface ActionItem {
  id: string
  label: string
  // What the search finds it by besides the label, in any language.
  keywords?: string
  icon?: React.ReactNode
  // The one that cannot be undone: drawn in the destructive color.
  destructive?: boolean
  disabled?: boolean
  // What the action stands at now (the width a page has), after the label, quieter.
  hint?: string
  // Why it cannot be done now, under the label.
  reason?: string
  onSelect: () => void
}

// Groups are set apart by a rule between them; one with nothing left after a search is not drawn.
export interface ActionGroup {
  id: string
  actions: ActionItem[]
}

// Every word of the query is somewhere in the label or the keywords, whatever the case.
export function matchesQuery(action: ActionItem, query: string): boolean {
  const words = query.trim().toLowerCase().split(/\s+/u).filter(Boolean)
  if (words.length === 0) return true
  const hay = `${action.label} ${action.keywords ?? ''}`.toLowerCase()
  return words.every((w) => hay.includes(w))
}

interface ActionMenuProps {
  // The name of the dialog, which is what a screen reader hears first.
  label: string
  searchLabel: string
  placeholder: string
  // Said when the query matches nothing.
  emptyLabel: string
  // Said (to a screen reader) when the query matches some: how many.
  resultsLabel: (n: number) => string
  groups: ActionGroup[]
  // Under the list; it is given a way to close the menu first, for the facts that are buttons.
  footer?: (close: () => void) => React.ReactNode
  // The button that opens it.
  trigger: { label: string; className?: string; children: React.ReactNode; disabled?: boolean }
  // Called as it opens, before anything is drawn: what the footer shows is read then.
  onOpen?: () => void
}

const optionBase = 'flex w-full items-center gap-2 rounded-md px-2 text-left text-sm outline-none select-none'

export function ActionMenu({
  label,
  searchLabel,
  placeholder,
  emptyLabel,
  resultsLabel,
  groups,
  footer,
  trigger,
  onOpen,
}: ActionMenuProps) {
  const phone = useIsMobile()
  const fine = useFinePointer()
  const [open, setOpen] = React.useState(false)
  const [query, setQuery] = React.useState('')
  // What is active, by id: the list changes under it as the person types.
  const [activeId, setActiveId] = React.useState<string | null>(null)
  const inputRef = React.useRef<HTMLInputElement>(null)
  const popupRef = React.useRef<HTMLDivElement>(null)
  const baseId = React.useId()
  const listId = `${baseId}-list`
  const optionId = (id: string) => `${baseId}-opt-${id}`

  const shown = groups
    .map((g) => ({ ...g, actions: g.actions.filter((a) => matchesQuery(a, query)) }))
    .filter((g) => g.actions.length > 0)
  const enabled = shown.flatMap((g) => g.actions).filter((a) => !a.disabled)
  // Nothing to do at all (not: nothing that matches): the panel is the footer alone, with nothing to search.
  const bare = groups.every((g) => g.actions.length === 0)
  // While typing, the first match is the one Enter runs; before that nothing is active until an arrow says so.
  const active = enabled.find((a) => a.id === activeId) ?? (query.trim() !== '' ? enabled[0] : undefined)

  const change = (next: boolean) => {
    if (next) {
      setQuery('')
      setActiveId(null)
      onOpen?.()
    }
    setOpen(next)
  }
  const close = () => change(false)
  const choose = (a: ActionItem) => {
    if (a.disabled) return
    close()
    a.onSelect()
  }

  // The first Escape takes back what was typed; the next one closes.
  const onOpenChange = (next: boolean, details: { reason: string; cancel: () => void }) => {
    if (!next && details.reason === 'escape-key' && query !== '') {
      details.cancel()
      setQuery('')
      setActiveId(null)
      inputRef.current?.focus()
      return
    }
    change(next)
  }

  React.useEffect(() => {
    if (open && active) bringRow(document.getElementById(optionId(active.id)))
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the id is made from baseId, which never changes
  }, [open, active?.id])

  const move = (to: 'next' | 'prev' | 'first' | 'last') => {
    if (enabled.length === 0) return
    const at = active ? enabled.indexOf(active) : -1
    const i =
      to === 'first'
        ? 0
        : to === 'last'
          ? enabled.length - 1
          : to === 'next'
            ? (at + 1) % enabled.length
            : at < 0
              ? enabled.length - 1
              : (at - 1 + enabled.length) % enabled.length
    setActiveId(enabled[i].id)
  }

  // Set on the whole panel and not on the field only, so that the arrows work while the focus is on the panel itself
  // (it is there when the field was not focused on opening). The footer has links and buttons of their own. A key with a modifier
  // is the field's own (Shift with Home, End or an arrow selects its text), never the list's: plain Enter chooses, and
  // Shift with Enter chooses nothing.
  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || e.nativeEvent.isComposing) return
    if ((e.target as HTMLElement).closest('[data-slot="action-menu-footer"]')) return
    const keyed = { ArrowDown: 'next', ArrowUp: 'prev', Home: 'first', End: 'last' } as const
    if (e.key in keyed) {
      e.preventDefault()
      move(keyed[e.key as keyof typeof keyed])
    } else if (e.key === 'Enter' && active && e.target === inputRef.current) {
      e.preventDefault()
      choose(active)
    }
  }

  const head = useFadeUnder()
  const rowHeight = phone ? 'min-h-11' : 'min-h-8 pointer-coarse:min-h-11'
  const body = (
    <div data-slot="action-menu" className="flex min-h-0 flex-1 flex-col">
      {!bare && (
        <>
          <div
            ref={head}
            data-slot="action-menu-search"
            className={cn(
              'pb-fade-under relative z-1 bg-popover p-2 pb-1 [--fade-ground:var(--popover)]',
              phone && 'px-(--press-side)',
            )}
          >
            <input
              ref={inputRef}
              type="text"
              role="combobox"
              aria-expanded="true"
              aria-controls={listId}
              aria-activedescendant={active ? optionId(active.id) : undefined}
              aria-autocomplete="list"
              aria-label={searchLabel}
              placeholder={placeholder}
              value={query}
              onChange={(e) => {
                setQuery(e.target.value)
                setActiveId(null)
              }}
              autoComplete="off"
              autoCorrect="off"
              autoCapitalize="off"
              spellCheck={false}
              enterKeyHint="go"
              className={cn(
                'w-full min-w-0 rounded-lg border border-input bg-transparent px-2.5 text-base outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 md:text-sm',
                phone ? 'h-11' : 'h-8 pointer-coarse:h-11',
              )}
            />
          </div>
          <ScrollDown
            id={listId}
            role="listbox"
            aria-label={label}
            // In the sheet the icons stand 16 px in, the highlight of a row 8.
            className={cn('min-h-0 flex-1 overscroll-contain pb-1', phone ? 'px-2' : 'px-1')}
          >
            {shown.map((g, gi) => (
              <div key={g.id} role="group" className={cn(gi > 0 && 'mt-1 border-t pt-1')}>
                {g.actions.map((a) => (
                  <div
                    key={a.id}
                    id={optionId(a.id)}
                    role="option"
                    aria-selected={active?.id === a.id}
                    aria-disabled={a.disabled || undefined}
                    data-active={active?.id === a.id ? '' : undefined}
                    // The field keeps the focus when a row is pressed.
                    onMouseDown={(e) => e.preventDefault()}
                    onMouseMove={() => !a.disabled && active?.id !== a.id && setActiveId(a.id)}
                    onClick={() => choose(a)}
                    className={cn(
                      optionBase,
                      rowHeight,
                      'cursor-default data-active:bg-accent data-active:text-accent-foreground [&_svg]:size-4 [&_svg]:shrink-0',
                      // (The reason stays readable.)
                      a.reason ? '[&>svg]:opacity-50' : 'aria-disabled:opacity-50',
                      a.destructive && 'text-destructive data-active:bg-destructive/10 data-active:text-destructive',
                    )}
                  >
                    {a.icon}
                    <span className="min-w-0 flex-1">
                      <span className={cn('block truncate', a.reason && 'opacity-50')}>{a.label}</span>
                      {a.reason && <span className="block text-xs text-muted-foreground">{a.reason}</span>}
                    </span>
                    {a.hint && <span className="shrink-0 text-xs text-muted-foreground">{a.hint}</span>}
                  </div>
                ))}
              </div>
            ))}
          </ScrollDown>
          {/* Present before there is anything to say, so that it is announced when there is. */}
          <div
            role="status"
            className={cn(
              shown.length === 0 ? cn('py-2 text-sm text-muted-foreground', phone ? 'px-4' : 'px-3') : 'sr-only',
            )}
          >
            {shown.length === 0 ? emptyLabel : query.trim() !== '' ? resultsLabel(enabled.length) : ''}
          </div>
        </>
      )}
      {footer && (
        <div
          data-slot="action-menu-footer"
          className={cn(
            'py-2 text-xs text-muted-foreground',
            !bare && 'border-t',
            phone ? 'px-(--press-side) pb-(--foot-under)' : 'px-3',
          )}
        >
          {footer(close)}
        </div>
      )}
    </div>
  )

  // Where the focus goes when it opens: the field on a computer; the panel itself otherwise, which keeps the editor
  // from holding it (and the keyboard of a phone from coming up over the list).
  const initialFocus = phone || !fine ? popupRef : inputRef

  if (phone) {
    return (
      <Sheet open={open} onOpenChange={onOpenChange}>
        <SheetTrigger
          aria-label={trigger.label}
          title={trigger.label}
          disabled={trigger.disabled}
          className={trigger.className}
        >
          {trigger.children}
        </SheetTrigger>
        <SheetContent
          ref={popupRef}
          side="bottom"
          showCloseButton={false}
          initialFocus={initialFocus}
          onKeyDown={onKeyDown}
          className="gap-0 rounded-t-xl p-0"
        >
          <div data-slot="action-menu-head" className="flex items-center justify-between pr-0.5 pl-(--press-side)">
            <SheetTitle>{label}</SheetTitle>
            <button
              type="button"
              onClick={close}
              aria-label={t.common.close}
              className="flex size-11 items-center justify-center rounded-lg text-muted-foreground outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50"
            >
              <X className="size-4" />
            </button>
          </div>
          {body}
        </SheetContent>
      </Sheet>
    )
  }
  return (
    // As with every menu, the page behind it stands still while it is open.
    <Popover open={open} onOpenChange={onOpenChange} modal>
      <PopoverTrigger
        aria-label={trigger.label}
        title={trigger.label}
        disabled={trigger.disabled}
        className={trigger.className}
      >
        {trigger.children}
      </PopoverTrigger>
      <PopoverContent
        ref={popupRef}
        align="end"
        // Above or below its button, never beside it: where it is too tall it is shorter, and its list scrolls.
        collisionAvoidance={{ side: 'flip', align: 'shift', fallbackAxisSide: 'none' }}
        initialFocus={initialFocus}
        onKeyDown={onKeyDown}
        className="max-h-[min(32rem,var(--available-height))] w-80 gap-0 rounded-lg p-0"
      >
        <PopoverTitle className="sr-only">{label}</PopoverTitle>
        {body}
      </PopoverContent>
    </Popover>
  )
}
