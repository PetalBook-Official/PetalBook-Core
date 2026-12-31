import { Children, createContext, isValidElement, useContext, useRef, type ReactNode } from 'react'
import { CircleHelp, Search, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Rows } from '@/components/ui/motion'
import { useScrollFade } from '@/components/ui/scroll-fade'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { tc } from '@/i18n/console'

// scrollFadeClass, on a phone only.
const PHONE_STRIP =
  'phone:overflow-x-auto phone:[scrollbar-width:none] phone:[&::-webkit-scrollbar]:hidden phone:[mask-image:linear-gradient(to_right,transparent,#000_var(--fade-left,0px),#000_calc(100%-var(--fade-right,0px)),transparent)]'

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
        className="inline-flex size-8 pointer-coarse:size-9 touch-hit items-center justify-center rounded-md text-muted-foreground outline-none transition-colors hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50 data-popup-open:bg-muted"
      >
        <CircleHelp className="size-4" strokeWidth={1.75} aria-hidden="true" />
      </PopoverTrigger>
      <PopoverContent align="end" className="w-80 text-sm text-muted-foreground">
        {children}
      </PopoverContent>
    </Popover>
  )
}

// What the chips say, whose widths go by it (filter-chip: `value`, or `on` of one that is only pressed).
const valuesOf = (chips: ReactNode) =>
  Children.toArray(chips)
    .map((c) => {
      const { value, on } = isValidElement<{ value?: unknown; on?: unknown }>(c) ? c.props : {}
      return String(value ?? on ?? '')
    })
    .join('\n')

// The bar above a list: a search field, then the filters as chips (children), and at the right what acts on the list
// (export, the columns menu, a "?"). It wraps on a phone: the search takes a line, the chips the next, the tools sit right
// (a tool with data-tools-start stands at the left of a line of their own).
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
  const chips = useRef<HTMLDivElement>(null)
  useScrollFade(chips)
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
            className="pl-8"
            autoComplete="off"
          />
        </div>
      )}
      {/* A phone: one line that scrolls sideways, the tools at its end. (A scroller cuts the tap boxes: it keeps 4 px
          for them above and below. A single chip leaves the tools more of the line.) */}
      {children && (
        <Rows
          as="div"
          box={chips}
          on={valuesOf(children)}
          data-slot="filter-chips"
          className={`flex min-w-0 flex-wrap items-center gap-2 phone:-my-1 phone:min-w-[min(10rem,100%)] phone:has-[>:only-child]:min-w-24 phone:flex-1 phone:basis-0 phone:flex-nowrap phone:py-1 phone:*:shrink-0 ${PHONE_STRIP}`}
        >
          {children}
          {active && onClear && (
            <Button key="clear" type="button" variant="ghost" className="text-muted-foreground" onClick={onClear}>
              <X aria-hidden="true" />
              {tc.chips.clearAll}
            </Button>
          )}
        </Rows>
      )}
      <div
        data-slot="list-tools"
        className="ml-auto flex max-w-full shrink-0 flex-wrap items-center justify-end gap-1 pointer-coarse:gap-2 empty:hidden phone:has-[>[data-tools-start]]:w-full"
      >
        {trailing}
        {help && <HelpPopover>{help}</HelpPopover>}
        {settings}
      </div>
    </div>
  )
}
