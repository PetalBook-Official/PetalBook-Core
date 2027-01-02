import { createContext, useContext, useLayoutEffect, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { arrive } from '@/components/ui/arrive'
import { useChanging } from '@/components/ui/motion'
import { ADMIN_HEADER_LINE, ADMIN_HEADER_ROW } from '@/components/layout/frames'

// The slot a page's primary action goes in. The header owns it; the page's own component fills it with
// AdminPageActions, so a panel keeps its action next to the state it acts on.
const ActionsSlot = createContext<HTMLElement | null | undefined>(undefined)

// The one header of every administration page, with tabs or without: a row of the title (the page's h1) with the page's
// primary action at its end, and under it one line saying what the page is for. The shape is fixed, so the tabs under it
// stand at the same height on every page: the row is 40 px whether or not there is an action (the button, 32 px, is centered in
// the row and never makes it taller), and the line is always there (empty when the page has none), cut short with the
// whole text in its title; on a phone it wraps to two lines and the room for both is always reserved.
// A page of a person or an organization has its picture before the title (64 px, as tall as the row and the line on a
// desktop); there the actions may wrap under the title on a phone. The tab strip and the page itself are the
// children, under the header.
export function AdminPageHeader({
  title,
  description,
  actions,
  back,
  leading,
  meta,
  tabbed = false,
  children,
}: {
  title: string
  description?: string
  actions?: ReactNode
  // Before the title, on its line. Such a page has the line under the title only where it has words for it.
  back?: ReactNode
  // Before the title (a person's avatar).
  leading?: ReactNode
  // After the title (a badge).
  meta?: ReactNode
  // Tabs stand under the header: a phone keeps the description's two lines, so the tabs do not move between pages.
  tabbed?: boolean
  children?: ReactNode
}) {
  const [slot, setSlot] = useState<HTMLElement | null>(null)
  const detail = leading !== undefined
  const line = useChanging<HTMLParagraphElement>(description ?? '')
  // A button in the slot is its own size on a desktop (32 px, centered in the 40 px title row), 40 px on a tablet and 36 px on a
  // phone (the height of the title's row there), whichever page put it there; the height is the coarse pointer's alone, never a page's own class.
  // On a page of a person or an organization the actions sit beside the picture and the title on a desktop, and on a
  // phone take a row of their own under them, the whole width, where they wrap: beside a 64 px picture a long action
  // ("Manage as organization administrator") would run past a 375 px screen.
  const actionSlot = (
    <div
      ref={setSlot}
      data-slot="admin-page-actions"
      className={
        detail
          ? 'ml-auto flex min-w-0 flex-wrap items-center justify-end gap-3 empty:hidden pointer-coarse:*:data-[slot=button]:min-h-10 max-sm:ml-0 max-sm:basis-full max-sm:justify-start sm:min-h-10'
          : 'ml-auto flex max-w-full shrink-0 flex-wrap items-center justify-end gap-3 empty:hidden pointer-coarse:*:data-[slot=button]:min-h-10 phone:*:data-[slot=button]:min-h-9'
      }
    >
      {actions}
    </div>
  )
  return (
    <ActionsSlot.Provider value={slot}>
      <div data-slot="admin-page" className="flex min-w-0 flex-col gap-5 phone:gap-page-y">
        <header
          data-slot="admin-page-header"
          className={`flex min-w-0 items-start gap-3 ${description === undefined && !actions ? 'phone:sr-only' : ''} ${detail ? 'flex-wrap sm:flex-nowrap' : ''}`}
        >
          {leading}
          <div className={`min-w-0 flex-1 ${detail ? 'max-sm:basis-[calc(100%-4.75rem)]' : '@container/title'}`}>
            <div
              data-slot="admin-page-title-row"
              className={`flex min-w-0 items-center gap-x-3 gap-y-2 ${detail ? 'min-h-10 flex-wrap' : `${ADMIN_HEADER_ROW} @max-[17rem]/title:flex-wrap`}`}
            >
              {/* The title gives way to the action, and is cut. In large text there would be nothing left of it: where the row
                  is under 17rem (a phone at the normal size has 18) it asks for a width of its own, and
                  the action goes onto the next line. */}
              <div
                className={`flex min-w-0 flex-1 items-center gap-x-2 ${detail ? 'max-sm:basis-40' : '@max-[17rem]/title:basis-[max(0px,16rem-256px)]'}`}
              >
                {back}
                <h1
                  title={title}
                  className={`min-w-0 text-xl font-semibold tracking-tight phone:text-lg phone:leading-6 ${detail ? '[overflow-wrap:anywhere]' : 'truncate'}`}
                >
                  {title}
                </h1>
                {meta}
              </div>
              {!detail && actionSlot}
            </div>
            <p
              ref={line}
              data-slot="page-description"
              title={description?.trim() || undefined}
              className={`${ADMIN_HEADER_LINE} line-clamp-2 overflow-hidden text-sm leading-5 text-muted-foreground md:truncate phone:text-xs phone:leading-4 ${tabbed ? '' : 'phone:h-auto phone:empty:hidden'} ${back ? 'empty:hidden' : ''}`}
            >
              {description}
            </p>
          </div>
          {detail && actionSlot}
        </header>
        {children}
      </div>
    </ActionsSlot.Provider>
  )
}

// Puts a page's primary action in the header of the page it is on.
export function AdminPageActions({ children }: { children: ReactNode }) {
  const slot = useContext(ActionsSlot)
  // It comes with the content it belongs to, in another place.
  useLayoutEffect(() => {
    if (slot) arrive([...slot.children])
  }, [slot])
  // Not under a header (a panel on its own): the action stays where it is written.
  if (slot === undefined) return <>{children}</>
  return slot ? createPortal(children, slot) : null
}
