import type { ReactNode } from 'react'
import { Link } from 'react-router'
import { ArrowRightLeft, Folder, Inbox, ListChecks, Share2, Tag, type LucideIcon } from 'lucide-react'
import { useActiveSpace, useTree, useUrls } from '@/api/hooks'
import { useTodoDue } from '@/api/todos'
import { useDropAvailable } from '@/components/drop/DropShortcut'
import { useTodosAvailable } from '@/components/todos/useTodosAvailable'
import { useIsMobile } from '@/hooks/use-mobile'
import { FOLDERS_SHOWN } from '@/lib/folderList'
import { t } from '@/i18n'
import { tdr } from '@/i18n/drop'
import { tnav } from '@/i18n/nav'
import { tps } from '@/i18n/pageSharing'
import { ttd } from '@/i18n/todos'

function Place({
  to,
  Icon,
  label,
  count = 0,
  name,
}: {
  to: string
  Icon: LucideIcon
  label: string
  count?: number
  // What a screen reader says in place of the label and the count.
  name?: string
}) {
  return (
    // Alone in the last row it takes the whole of it: no gap beside it.
    <li className="min-w-0 @min-[18rem]:last:odd:col-span-2">
      <Link
        to={to}
        aria-label={name}
        className="flex h-row min-w-0 items-center gap-2.5 rounded-lg bg-muted/50 px-3 text-[0.9375rem]/5 outline-none transition-colors duration-fast hover:bg-muted active:bg-muted focus-visible:ring-2 focus-visible:ring-ring/50"
      >
        <Icon aria-hidden="true" className="size-[1.125rem] shrink-0 text-muted-foreground" />
        <span className="min-w-0 flex-1 truncate">{label}</span>
        {count > 0 && (
          <span className="shrink-0 text-xs/4 text-muted-foreground tabular-nums">{count >= 100 ? '99+' : count}</span>
        )}
      </Link>
    </li>
  )
}

// On a phone the places of the sidebar are on Home too: the bar at the bottom of the screen has no room for them, and a
// phone app has no sidebar to open. Each is there on the terms it has in the sidebar. The recent pages are not among them:
// Home lists the first of them itself, with the way to all.
export function HomePlaces(): ReactNode {
  return useIsMobile() ? <Places /> : null
}

function Places() {
  const urls = useUrls()
  const { id, spaces } = useActiveSpace()
  const inbox = spaces.find((s) => s.id === id)?.inbox || undefined
  const folders = useTree().data?.folders ?? []
  const waiting = inbox === undefined ? 0 : (folders.find((f) => f.path === inbox)?.pages ?? 0)
  const todos = useTodosAvailable()
  const due = useTodoDue(todos).data ?? 0
  const drop = useDropAvailable()
  // As in the sidebar: the page of all folders once a level is longer than the sidebar lists.
  const tops = new Set(folders.filter((f) => f.path !== '' && f.path !== inbox).map((f) => f.path.split('/', 1)[0]))
  return (
    <nav aria-label={tnav.places} data-slot="home-places">
      {/* What has a count comes first, side by side. One column where the text is so large that two would cut the names (the width counts in rem). */}
      <ul className="grid grid-cols-2 gap-2 @max-[18rem]:grid-cols-1">
        {inbox !== undefined && <Place to={urls.folder(inbox)} Icon={Inbox} label={t.nav.inbox} count={waiting} />}
        {todos && (
          <Place
            to="/todos"
            Icon={ListChecks}
            label={ttd.nav}
            count={due}
            name={due > 0 ? ttd.navDue(due) : undefined}
          />
        )}
        <Place to={urls.folder('')} Icon={Folder} label={t.nav.folders} />
        <Place to={urls.tags()} Icon={Tag} label={t.nav.tags} />
        {drop && <Place to="/drop" Icon={ArrowRightLeft} label={tdr.nav} />}
        {drop && <Place to="/shared" Icon={Share2} label={tps.shared.title} />}
      </ul>
      {tops.size > FOLDERS_SHOWN && (
        <Link
          to={urls.allFolders()}
          className="mt-1 inline-flex h-9 touch-hit-y items-center rounded-md px-3 text-xs text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50"
        >
          {t.nav.allFoldersLink(folders.filter((f) => f.path !== '').length)}
        </Link>
      )}
    </nav>
  )
}
