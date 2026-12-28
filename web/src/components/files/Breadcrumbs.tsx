import { Fragment, useLayoutEffect, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { Link } from 'react-router'
import { ChevronRight, MoreHorizontal } from 'lucide-react'
import { useUrls } from '@/api/hooks'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { useMainBelow } from '@/hooks/use-main-width'
import { crumbsOf, TRAIL_NARROW, trailStages, type Crumb } from '@/lib/folders'
import { t } from '@/i18n'
import { useFileOps } from './FileOps'
import { useDropTarget } from './useDropTarget'

// The "…" with the separator after it, and what the path's box keeps at its sides: in rem, as they grow with the text.
const MORE_REM = 2.625
const SIDES_REM = 1

// What is left for the path in the title's place: its width without what else stands in it (the save state).
function roomFor(nav: HTMLElement): number {
  const beside = nav.parentElement!
  const place = nav.closest<HTMLElement>('[data-slot="bar-name"]') ?? beside
  const gap = parseFloat(getComputedStyle(beside).columnGap) || 0
  let room = place.clientWidth
  for (const other of beside.children)
    if (other !== nav && other instanceof HTMLElement && other.offsetWidth) room -= other.offsetWidth + gap
  return room
}

// Which of its stages (lib/folders, trailStages) the path is on: the first whose names all stand whole in the room there
// is, else one past the last, where it is not drawn. It goes down a stage at a time, before anything is painted, and
// starts again when the room changes.
function useTrailStage(key: string, stages: number) {
  const nav = useRef<HTMLElement>(null)
  const list = useRef<HTMLOListElement>(null)
  const [at, setAt] = useState({ key, step: 0, again: 0 })
  const step = at.key === key ? at.step : 0
  // The room it started with and the room it settled in: a title as wide as what is in it (titlebar.css) changes with the
  // stage, which is no reason to start again.
  const seen = useRef<number[]>([])

  // Each pass looks at what was just drawn, so it runs after every one; it only ever steps down, to the last stage.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useLayoutEffect(() => {
    const el = nav.current!
    const room = roomFor(el)
    if (step === 0) {
      seen.current = [room]
      // The bar folds its controls before the path goes below the current folder (TopBar).
      const current = list.current!.lastElementChild as HTMLElement
      const rem = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16
      const need = current.offsetWidth + SIDES_REM * rem
      el.style.setProperty('--trail-min', `${need + (stages > 1 ? MORE_REM * rem : 0)}px`)
      // In a narrow page, for a bar that is fitted ahead of the sidebar (TopBar).
      el.style.setProperty('--trail-least', `${need}px`)
    }
    // (No width at all: nothing is laid out yet.)
    if (step < stages && room > 0 && list.current!.scrollWidth > room + 0.5) setAt({ ...at, key, step: step + 1 })
    else seen.current[1] = room
  })

  useLayoutEffect(() => {
    if (typeof ResizeObserver === 'undefined') return
    const el = nav.current!
    const again = () => flushSync(() => setAt((a) => ({ ...a, step: 0, again: a.again + 1 })))
    const watch = new ResizeObserver(() => {
      const room = roomFor(el)
      if (!seen.current.some((w) => Math.abs(w - room) < 1)) again()
    })
    watch.observe(el.closest('[data-slot="bar-name"]') ?? el.parentElement!)
    for (const other of el.parentElement!.children) if (other !== el) watch.observe(other)
    // A font that arrives changes what the names need.
    document.fonts?.addEventListener('loadingdone', again)
    return () => {
      watch.disconnect()
      document.fonts?.removeEventListener('loadingdone', again)
    }
  }, [])

  return { nav, list, step }
}

// Space › folder › subfolder, each a link and each a place to drop files onto.
// A name is never cut to a few letters. Where the names do not all fit, the levels in the middle go into "…", then all
// above the current folder, whose name stands whole; where even that does not fit there is no path to see, only Back,
// and the path is still there for a screen reader. (One above that is longer than its most is cut after many letters.) In
// a page narrow beside the sidebar it starts with the current folder alone. A window under 768 px has no path at all.
export function Breadcrumbs({ folder, currentLast = true }: { folder: string; currentLast?: boolean }) {
  const ops = useFileOps()
  const narrow = useMainBelow(TRAIL_NARROW)
  const spaceName = ops?.spaceName ?? t.nav.rootFolder
  const all = crumbsOf(folder, spaceName)
  const stages = trailStages(all, narrow)
  const { nav, list, step } = useTrailStage(`${folder}\n${spaceName}\n${narrow}`, stages.length)
  const unseen = step === stages.length
  // What is not drawn is told whole.
  const { start, hidden, end } = unseen ? { start: all, hidden: [], end: [] } : stages[step]!
  const last = all[all.length - 1].path
  const show = (c: Crumb) => (
    <CrumbLink
      key={c.path}
      crumb={c}
      current={currentLast && c.path === last}
      whole={c.path === last}
      unseen={unseen}
    />
  )

  return (
    <nav
      ref={nav}
      aria-label={t.manage.trail}
      // Clipped, so that what has not stepped down yet never counts against the bar; its sides keep the focus rings. It
      // keeps its least width also where nothing is seen in it: without that the bar would unfold, and the path would have
      // still less room.
      className="relative -mx-2 min-w-(--trail-min,0px) overflow-x-clip px-2 in-data-narrowing:min-w-(--trail-least,0px) fold-4:min-w-0"
    >
      <ol ref={list} className={unseen ? 'sr-only' : 'flex items-center gap-0.5 text-sm'}>
        {start.map((c, i) => (
          <Fragment key={c.path}>
            {i > 0 && <Sep />}
            {show(c)}
          </Fragment>
        ))}
        {hidden.length > 0 && (
          <>
            {start.length > 0 && <Sep />}
            <li className="shrink-0">
              <DropdownMenu>
                <DropdownMenuTrigger
                  render={
                    <button
                      type="button"
                      aria-label={t.manage.trailMore}
                      className="flex size-6 touch-hit items-center justify-center rounded-md text-muted-foreground outline-none hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50"
                    />
                  }
                >
                  <MoreHorizontal className="size-4" />
                </DropdownMenuTrigger>
                <DropdownMenuContent className="w-auto min-w-40">
                  {hidden.map((c) => (
                    <DropdownMenuItem key={c.path} render={<HiddenLink crumb={c} />} />
                  ))}
                </DropdownMenuContent>
              </DropdownMenu>
            </li>
          </>
        )}
        {end.map((c) => (
          <Fragment key={c.path}>
            <Sep />
            {show(c)}
          </Fragment>
        ))}
      </ol>
    </nav>
  )
}

const Sep = () => (
  <li aria-hidden className="shrink-0 text-muted-foreground/60">
    <ChevronRight className="size-3.5" />
  </li>
)

function HiddenLink({ crumb, ...props }: { crumb: Crumb }) {
  const urls = useUrls()
  return (
    <Link to={urls.folder(crumb.path)} {...props}>
      {crumb.name}
    </Link>
  )
}

function CrumbLink({
  crumb,
  current,
  whole,
  unseen,
}: {
  crumb: Crumb
  current: boolean
  // The folder the path leads to: its name is never cut.
  whole: boolean
  unseen: boolean
}) {
  const urls = useUrls()
  const ops = useFileOps()
  const drop = useDropTarget(crumb.path, ops?.index, (items, target) => void ops?.moveTo(items, target))
  return (
    <li className="shrink-0" {...drop.props}>
      <Link
        to={urls.folder(crumb.path)}
        aria-current={current ? 'page' : undefined}
        // Nothing that cannot be seen takes the focus.
        tabIndex={unseen ? -1 : undefined}
        className={`touch-hit block ${whole ? '' : 'max-w-40 @xl/main:max-w-56'} rounded-md px-1.5 py-0.5 text-center whitespace-nowrap pointer-coarse:px-2 outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring/50 ${drop.over ? 'bg-primary/15 text-primary ring-2 ring-primary/40' : 'hover:bg-muted'} ${current ? 'font-medium text-foreground' : 'text-muted-foreground hover:text-foreground'}`}
      >
        {/* The text is cut inside the link: a link that cuts its overflow would cut its tap box. */}
        <span className={whole ? '' : 'block truncate'}>{crumb.name}</span>
      </Link>
    </li>
  )
}
