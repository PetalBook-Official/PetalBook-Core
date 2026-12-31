// A row above the whole app, with one thing to say and a button: an announcement (announcements/AnnouncementBar), and
// that there is no connection (OfflineBar). Their height, ends and room are in edges.css, how they come and go in
// topRowMotion.
import { useLayoutEffect, useRef, type ComponentProps, type ReactNode, type RefObject } from 'react'
import type { LucideIcon } from 'lucide-react'
import { RowMenuButton } from '@/components/layout/AppMenuButton'
import { Button } from '@/components/ui/button'
import { Swap } from '@/components/ui/motion'
import { reheight } from './topRowMotion'
import { useTitleBar } from '@/lib/titleBar'
import { cn } from '@/lib/utils'

export interface RowLook {
  // The ground and the words.
  bar: string
  button: string
  menu: string
}

export function TopRow({
  elRef,
  look,
  height,
  on,
  leaving,
  under = false,
  lead,
  text,
  lang,
  title,
  actions,
  ...rest
}: {
  elRef: RefObject<HTMLDivElement | null>
  look: RowLook
  // The variable of <html> that says how high the text needs the row to be.
  height: '--announce-h' | '--offline-text'
  // What it says: another one fades in.
  on: string
  leaving: boolean
  // Under another row above the app, which then has the window's top.
  under?: boolean
  // What stands before the text (its icon).
  lead: ReactNode
  text: ReactNode
  lang?: string
  title?: string
  actions?: ReactNode
} & Omit<ComponentProps<'div'>, 'ref' | 'title' | 'lang' | 'children' | 'className'>) {
  const titled = useTitleBar().on
  const words = useRef<HTMLSpanElement>(null)
  // The row grows with a text of two lines, and 10 px stay above and below it (edges.css).
  useLayoutEffect(() => {
    const root = document.documentElement
    const el = words.current!
    let width = window.innerWidth
    const say = () => {
      const px = `${el.offsetHeight + 20}px`
      if (root.style.getPropertyValue(height) === px) return
      const set = () => root.style.setProperty(height, px)
      // (A window that is turned or pulled wider lays out everything anew.)
      const turned = width !== window.innerWidth
      width = window.innerWidth
      if (turned || !elRef.current) set()
      else reheight(elRef.current, set)
    }
    say()
    const sized = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(say)
    sized?.observe(el)
    return () => {
      sized?.disconnect()
      root.style.removeProperty(height)
    }
  }, [height, elRef])
  return (
    <div
      {...rest}
      {...(titled && { 'data-titlebar-row': '', 'data-titlebar-banner': '' })}
      ref={elRef}
      role="region"
      data-top-row={under ? 'under' : ''}
      inert={leaving}
      className={`window-banner fixed inset-x-0 ${under ? 'z-[49]' : 'z-50'} flex items-center gap-2 text-sm transition-colors duration-base motion-reduce:transition-none print:hidden ${look.bar}`}
    >
      {titled && !under && <RowMenuButton className={`size-8 ${look.menu}`} />}
      <Swap on={on} className="min-w-0 flex-1">
        <span className="flex min-w-0 items-center gap-3">
          <span className="flex min-w-0 flex-1 items-center gap-2">
            {lead}
            <span
              ref={words}
              data-top-row-text=""
              lang={lang}
              title={title}
              className={cn('min-w-0 flex-1 font-medium wrap-anywhere', under ? 'line-clamp-1' : 'line-clamp-2')}
            >
              {text}
            </span>
          </span>
          {actions && <span className="flex shrink-0 items-center gap-3">{actions}</span>}
        </span>
      </Swap>
    </div>
  )
}

// 32 px high, 36 on a touch screen, so that 8 px stay above and below in a row of 48 or 52; 44 to touch by touch-hit.
// 12 px between two of them: the boxes to touch meet there and do not overlap. Under 375 px it is its icon alone.
export function RowButton({
  icon: Icon,
  label,
  className,
  ...rest
}: { icon: LucideIcon; label: string } & Omit<ComponentProps<typeof Button>, 'children'>) {
  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      aria-label={label}
      // A press leaves the focus where it is (in the text being written).
      onMouseDown={(e) => e.preventDefault()}
      className={cn(
        'min-h-8 shrink-0 px-3.5 touch-hit max-[374px]:w-8 max-[374px]:px-0 max-[374px]:pointer-coarse:w-9',
        className,
      )}
      {...rest}
    >
      <Icon className="min-[375px]:hidden" aria-hidden="true" />
      <span className="max-[374px]:sr-only">{label}</span>
    </Button>
  )
}
