import { useCallback, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react'
import { Menu } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useSidebar } from '@/components/ui/sidebar'
import { has, popupMenu } from '@/lib/shell'
import { MENU_ATTR, useTitleBar } from '@/lib/titleBar'
import { t } from '@/i18n'

// The button that opens the shell's application menu, on a system that shows no menu bar (apps.md §7.5). Exactly one is
// mounted, in the window's top row: a banner above the app, else the sidebar's head while the sidebar is open beside
// the page, else the page's top row; a page with none of them has one of its own in the same corner. None in a browser,
// and none where the shell has no `menu.popup`.

// A click this soon after the menu closed is the click that closed it.
const REOPEN_MS = 200

// How many of them are in a row of the page: with none, the lone one is shown.
let placed = 0
const listeners = new Set<() => void>()
const subscribe = (notify: () => void) => {
  listeners.add(notify)
  return () => void listeners.delete(notify)
}
const place = (step: number) => {
  placed += step
  listeners.forEach((l) => l())
}

function Trigger({ className, row }: { className: string; row: boolean }) {
  const [open, setOpen] = useState(false)
  const closed = useRef(-Infinity)
  useLayoutEffect(() => {
    if (!row) return
    place(1)
    return () => place(-1)
  }, [row])
  const show = useCallback(async (el: HTMLElement) => {
    if (performance.now() - closed.current < REOPEN_MS) return
    const box = el.getBoundingClientRect()
    setOpen(true)
    await popupMenu({ x: Math.round(box.left), y: Math.round(box.bottom) })
    closed.current = performance.now()
    setOpen(false)
  }, [])
  return (
    <Button
      type="button"
      variant="ghost"
      size="icon-sm"
      className={className}
      aria-label={t.nav.menu}
      aria-haspopup="menu"
      aria-expanded={open}
      {...{ [MENU_ATTR]: '' }}
      // A press leaves the focus and what is selected where they are, as Alt does: the menu's Edit is for that text, and
      // the keyboard is there again once the menu closes.
      onMouseDown={(e) => e.preventDefault()}
      onClick={(e) => void show(e.currentTarget)}
    >
      <Menu />
    </Button>
  )
}

interface Place {
  where: 'sidebar' | 'topbar'
  className?: string
}

function InRow({ where, className = 'shrink-0' }: Place) {
  const { isMobile, state } = useSidebar()
  const { banner } = useTitleBar()
  const visible = where === 'sidebar' ? !isMobile && state === 'expanded' : isMobile || state === 'collapsed'
  if (!visible || banner) return null
  return <Trigger row className={className} />
}

export function AppMenuButton(props: Place) {
  return has('menu.popup') ? <InRow {...props} /> : null
}

// In a row that holds it whatever the sidebar does (a banner, a row of the administration, the print view's bar). On a
// banner it takes the banner's own color.
export function RowMenuButton({ className = '' }: { className?: string }) {
  return has('menu.popup') ? <Trigger row className={`size-9 shrink-0 ${className}`} /> : null
}
export const onBanner =
  'text-current hover:bg-white/15 hover:text-current aria-expanded:bg-white/15 aria-expanded:text-current dark:hover:bg-white/15'

function Lone() {
  const { on } = useTitleBar()
  const others = useSyncExternalStore(subscribe, () => placed)
  if (!on || others > 0) return null
  // Its place is in titlebar.css: the top row's start.
  return (
    <div data-slot="title-strip" className="print:hidden">
      <Trigger row={false} className="size-9 shrink-0" />
    </div>
  )
}

export function TitleStrip() {
  return has('menu.popup') ? <Lone /> : null
}
