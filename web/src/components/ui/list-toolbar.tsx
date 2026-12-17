import { createContext, useContext, type ReactNode } from 'react'
import { CircleHelp, Search, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { tc } from '@/i18n/console'

// What the table puts at the toolbar's right end: its columns menu. A table given a `toolbar` draws its menu here, not
// in the last cell of its header.
export const ToolbarSlot = createContext<ReactNode>(null)

// A small "?" that opens a longer explanation, so a page keeps to one line under its title.
export function HelpPopover({ children, label = tc.help.label }: { children: ReactNode; label?: string }) {
  return (
    <Popover>
      <PopoverTrigger
        aria-label={label}
        data-slot="help-popover"
        className="inline-flex size-10 pointer-coarse:size-9 touch-hit items-center justify-center rounded-md text-muted-foreground outline-none transition-colors hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50 data-popup-open:bg-muted"
      >
        <CircleHelp className="size-4" strokeWidth={1.75} aria-hidden="true" />
      </PopoverTrigger>
      <PopoverContent align="end" className="w-80 max-w-[calc(100vw-1rem)] p-3 text-sm text-muted-foreground">
        {children}
      </PopoverContent>
    </Popover>
  )
}

// The bar above a list: a search field, then the filters as chips (children), and at the right what acts on the list
// (export, the columns menu, a "?"). It wraps on a phone: the search takes a line, the chips the next, the tools sit right.
export function ListToolbar({
  search,
  children,
  trailing,
  help,
  active = false,
  onClear,
}: {
  search?: { value: string; onChange: (v: string) => void; label: string; placeholder?: string }
  // The chips.
  children?: ReactNode
  // Tools at the right, before the columns menu.
  trailing?: ReactNode
  // A longer explanation of the page, in a "?" popover.
  help?: ReactNode
  // Whether any filter is set, and how to unset them all: the "Clear filters" button shows while it is.
  active?: boolean
  onClear?: () => void
}) {
  const settings = useContext(ToolbarSlot)
  return (
    <div role="search" data-slot="list-toolbar" className="flex min-w-0 flex-wrap items-center gap-2">
      {search && (
        <div className="relative w-full min-w-0 sm:w-60">
          <Search
            aria-hidden="true"
            className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground"
          />
          <Input
            type="search"
            value={search.value}
            onChange={(e) => search.onChange(e.target.value)}
            placeholder={search.placeholder}
            aria-label={search.label}
            className="h-10 pl-8"
            autoComplete="off"
          />
        </div>
      )}
      {children && (
        <div data-slot="filter-chips" className="flex min-w-0 flex-wrap items-center gap-2">
          {children}
          {active && onClear && (
            <Button
              type="button"
              variant="ghost"
              className="h-10 pointer-coarse:h-9 text-muted-foreground sm:h-8"
              onClick={onClear}
            >
              <X aria-hidden="true" />
              {tc.chips.clearAll}
            </Button>
          )}
        </div>
      )}
      <div
        data-slot="list-tools"
        className="ml-auto flex shrink-0 flex-wrap items-center justify-end gap-1 pointer-coarse:gap-2 empty:hidden"
      >
        {trailing}
        {help && <HelpPopover>{help}</HelpPopover>}
        {settings}
      </div>
    </div>
  )
}
