import { Fragment } from 'react'
import { Link } from 'react-router'
import { ChevronRight, MoreHorizontal } from 'lucide-react'
import { useUrls } from '@/api/hooks'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { useMainBelow } from '@/hooks/use-main-width'
import { collapseCrumbs, crumbsOf, type Crumb } from '@/lib/folders'
import { t } from '@/i18n'
import { TEXT_LINK } from '@/lib/density'
import { useFileOps } from './FileOps'
import { useDropTarget } from './useDropTarget'

// Space › folder › subfolder, each a link and each a place to drop files onto.
// A name gives way to an ellipsis, first the ones above, the last one last (it shrinks a hundredth as fast), but never
// below a few letters: past that the bar folds its controls instead (TopBar).
// A long trail folds its middle into "…". In a page narrow beside the sidebar only the last one stays, the place itself:
// two names never fit beside the bar's buttons there, and the ones above are a tap away under "…". A window under 768 px
// has no path at all.
export function Breadcrumbs({ folder, currentLast = true }: { folder: string; currentLast?: boolean }) {
  const ops = useFileOps()
  const narrow = useMainBelow(640)
  const spaceName = ops?.spaceName ?? t.nav.rootFolder
  const all = crumbsOf(folder, spaceName)
  const { start, hidden, end } = narrow ? collapseCrumbs(all, 0, 1, 1) : collapseCrumbs(all, 1, 2)
  const last = all[all.length - 1].path
  const show = (c: Crumb) => <CrumbLink key={c.path} crumb={c} current={currentLast && c.path === last} />

  return (
    <nav
      aria-label={t.manage.trail}
      className="min-w-0 not-last:min-w-min fold-4:overflow-x-clip fold-4:not-last:min-w-0"
    >
      <ol className="flex min-w-0 items-center gap-0.5 text-sm">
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

function CrumbLink({ crumb, current }: { crumb: Crumb; current: boolean }) {
  const urls = useUrls()
  const ops = useFileOps()
  const drop = useDropTarget(crumb.path, ops?.index, (items, target) => void ops?.moveTo(items, target))
  return (
    <li
      data-name={crumb.name}
      // The least width is a few letters, or the name if that is shorter, which CSS cannot say as a width: the item takes
      // it from an unseen copy of the name that is cut off there, and the link asks for none of its own.
      className={`before:invisible before:block before:h-0 before:overflow-hidden before:px-1.5 before:whitespace-nowrap before:content-[attr(data-name)] pointer-coarse:before:px-2 ${current ? 'shrink-[0.01] before:max-w-[calc(8ch+0.75rem)] before:font-medium pointer-coarse:before:max-w-[calc(8ch+1rem)]' : 'shrink-[8] before:max-w-[calc(5ch+0.75rem)] pointer-coarse:before:max-w-[calc(5ch+1rem)]'}`}
      {...drop.props}
    >
      <Link
        to={urls.folder(crumb.path)}
        aria-current={current ? 'page' : undefined}
        className={`${TEXT_LINK} grid grid-cols-[minmax(0,max-content)] max-w-40 py-0.5 @xl/main:max-w-56 rounded-md px-1.5 pointer-coarse:px-2 outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring/50 ${drop.over ? 'bg-primary/15 text-primary ring-2 ring-primary/40' : 'hover:bg-muted'} ${current ? 'font-medium text-foreground' : 'text-muted-foreground hover:text-foreground'}`}
      >
        {/* The text is cut inside the link: a link that cuts its overflow would cut its tap box. */}
        <span className="block truncate">{crumb.name}</span>
      </Link>
    </li>
  )
}
