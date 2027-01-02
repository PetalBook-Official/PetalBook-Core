import { useState, type ReactNode } from 'react'
import { ShareButton, useCanShare } from '@/components/sharing/ShareButton'
import { ShareDialog } from '@/components/sharing/ShareDialog'
import { byLinkOnly } from '@/lib/permissions'
import { HOME_COLUMN } from '@/components/layout/frames'
import { Link } from 'react-router'
import { ArrowRight, FileText } from 'lucide-react'
import { OwnMovesCard } from '@/components/ownmoves/OwnMovesCard'
import { useActiveSpace, useSession, useSpacePermissions, useTopPages, useTree, useUrls } from '@/api/hooks'
import type { PageSummary } from '@/api/types'
import { ErrorState } from '@/components/common'
import { SpaceCapsule } from '@/components/layout/SpaceCapsule'
import { isLost } from '@/lib/failure'
import { BarTitle } from '@/components/layout/BarTitle'
import { PAGE_ICONS } from '@/lib/pageIcons'
import { useIsMobile } from '@/hooks/use-mobile'
import { TopBar } from '@/components/layout/TopBar'
import { Button } from '@/components/ui/button'
import { Rows } from '@/components/ui/motion'
import { PageLinesSkeleton } from '@/components/skeletons'
import { getVariety, visitKey, wroteKey } from '@/lib/homePrefs'
import { relativeTime } from '@/lib/time'
import { useDocumentTitle } from '@/lib/useDocumentTitle'
import { t } from '@/i18n'
import { th } from '@/i18n/home'
import { DailyBlock } from './DailyBlock'
import { Greeting } from './Greeting'
import { HomeFavorites } from './HomeFavorites'
import { HomePlaces } from './HomePlaces'
import { HomeShared } from './HomeShared'
import { QuickNote } from './QuickNote'
import { viewAsId } from '@/lib/viewAs'
import { UnsentMark } from '@/components/files/UnsentMark'
import { PageIcon } from '@/components/icons/PageIcon'
import { usePageStyle } from '@/lib/icons/useStyles'
import {
  ROW,
  ROW_DATE,
  ROW_ICON,
  ROW_LINK,
  ROW_LIST,
  ROW_LIST_OUT,
  ROW_ONE,
  ROW_TITLE,
  ROW_UNTITLED,
} from '@/lib/listRow'

const CONTINUE_COUNT = 8
const INBOX_COUNT = 5
// Home takes the first few of each: the number of requests does not grow with the pages.
// As many lines wait as will come, when the folders were counted before: what is below does not move. None is a line too.
const linesFor = (most: number, count: number | undefined) => Math.max(1, Math.min(most, count ?? most))
const RECENT = { folder: '', recursive: true } as const

function Block({
  title,
  children,
  action,
  id,
}: {
  title: string
  children: ReactNode
  action?: ReactNode
  id: string
}) {
  return (
    <section aria-labelledby={id} className="grid grid-cols-1 gap-2 pointer-coarse:gap-3">
      <div className="flex items-center justify-between gap-2">
        <h2 id={id} className="text-sm font-semibold">
          {title}
        </h2>
        {action}
      </div>
      {children}
    </section>
  )
}

// The way from the first few of a list to the whole of it: a button, seen as one.
function More({ to, children }: { to: string; children: ReactNode }) {
  return (
    <Button variant="secondary" size="sm" nativeButton={false} render={<Link to={to} />}>
      {children}
      <ArrowRight data-icon="inline-end" />
    </Button>
  )
}

function PageIconSlot({ page }: { page: PageSummary }) {
  // The types are asked for only by a page that has one: the home stays at its few requests.
  const style = usePageStyle(!!page.effectiveType)(page)
  return (
    <span className={ROW_ICON}>
      <PageIcon icon={style.icon} color={style.color} fallback={<FileText />} className="size-[18px]" />
    </span>
  )
}

function PageLines({ space, pages, empty }: { space: string; pages: PageSummary[]; empty: string }) {
  const urls = useUrls()
  if (pages.length === 0) return <p className="text-sm text-muted-foreground">{empty}</p>
  return (
    <Rows className={`${ROW_LIST} ${ROW_LIST_OUT}`} data-slot="page-lines">
      {pages.map((p) => (
        <li key={p.id} className={`${ROW} ${ROW_ONE}`}>
          <Link to={urls.page(p.id)} className={ROW_LINK}>
            <PageIconSlot page={p} />
            <span className="flex min-w-0 flex-1 items-center gap-1.5">
              <span className={p.untitled ? ROW_UNTITLED : ROW_TITLE}>{p.label || th.cont.untitled}</span>
              <UnsentMark space={space} page={p.id} />
            </span>
            <span className={ROW_DATE}>{relativeTime(p.updated)}</span>
          </Link>
        </li>
      ))}
    </Rows>
  )
}

// The home page of a space: a greeting with the text of the day, a place to jot a note, the pages being worked on,
// the inbox and the favorites. At most five requests, whatever the size of the space: the text of the day, the
// recent pages, the first of the inbox, the favorites, and the folder counts (which the sidebar asks for too).
// Someone who may only read has no note box; single-user mode has all of it.
export default function HomePage() {
  const { id: space, spaces } = useActiveSpace()
  const current = spaces.find((s) => s.id === space)
  const { read, write } = useSpacePermissions()
  const session = useSession().data
  const urls = useUrls()
  // Who has the space by its link alone has nothing to choose or hand on here.
  const canShare = useCanShare() && !byLinkOnly(current)
  const [shareOpen, setShareOpen] = useState(false)
  useDocumentTitle(`${th.title} · ${current?.name ?? t.appName}`)

  // The clock is read once: the page does not change its greeting under the person while it stays open.
  const [now] = useState(() => new Date())
  const user = session?.user
  const accounts = session?.mode === 'accounts'
  const phone = useIsMobile()
  const [variety] = useState(getVariety)

  const recent = useTopPages(RECENT, CONTINUE_COUNT)
  const inbox = current?.inbox ?? ''
  const tree = useTree()
  const inboxPages = useTopPages({ folder: inbox }, INBOX_COUNT, inbox !== '')
  const inboxCount = tree.data?.folders.find((f) => f.path === inbox)?.pages ?? 0
  const [lines] = useState(() => ({
    recent: linesFor(
      CONTINUE_COUNT,
      tree.data?.folders.reduce((sum, f) => sum + f.pages, 0),
    ),
    inbox: linesFor(INBOX_COUNT, tree.data && inboxCount),
  }))

  if (!current || !read) return null

  return (
    <>
      {canShare && <ShareDialog key={current.id} open={shareOpen} onOpenChange={setShareOpen} space={current} />}
      <TopBar drawer={!phone} actions={canShare && <ShareButton onClick={() => setShareOpen(true)} />}>
        {/* No sidebar beside it to say which space this is: a capsule does, and switches from there. */}
        {phone ? <SpaceCapsule /> : <BarTitle icon={PAGE_ICONS.home}>{th.title}</BarTitle>}
      </TopBar>
      <div className={HOME_COLUMN} data-slot="home">
        <header className="flex flex-col gap-4">
          <Greeting
            now={now}
            name={accounts ? user?.name : undefined}
            registered={accounts ? user?.created : undefined}
            visitKey={visitKey(user?.id, space ?? '')}
            wroteKey={wroteKey(user?.id, space ?? '')}
            variety={variety}
          />
          {!byLinkOnly(current) && <DailyBlock now={now} />}
        </header>

        <OwnMovesCard />

        <HomePlaces />

        <HomeShared />

        {write && !!inbox && (
          <Block id="home-quick" title={th.quick.title}>
            <QuickNote space={space ?? ''} inbox={inbox} />
          </Block>
        )}

        <Block id="home-continue" title={th.cont.title} action={<More to={urls.recent()}>{th.cont.all}</More>}>
          {recent.isPending ? (
            <PageLinesSkeleton rows={lines.recent} />
          ) : recent.isError && (!recent.data || !isLost(recent.error)) ? (
            <ErrorState error={recent.error} message={th.loadFailed} onRetry={() => void recent.refetch()} />
          ) : (
            <PageLines space={space ?? ''} pages={recent.data.items} empty={th.cont.empty} />
          )}
        </Block>

        {inbox !== '' && (
          <Block id="home-inbox" title={th.inbox.title} action={<More to={urls.folder(inbox)}>{th.inbox.tidy}</More>}>
            {inboxCount > 0 && <p className="pb-fade text-xs text-muted-foreground">{th.inbox.count(inboxCount)}</p>}
            {inboxPages.isPending ? (
              <PageLinesSkeleton rows={lines.inbox} />
            ) : inboxPages.isError && (!inboxPages.data || !isLost(inboxPages.error)) ? (
              <ErrorState error={inboxPages.error} message={th.loadFailed} onRetry={() => void inboxPages.refetch()} />
            ) : (
              <PageLines space={space ?? ''} pages={inboxPages.data.items} empty={th.inbox.empty} />
            )}
          </Block>
        )}

        {viewAsId() === null && (
          <Block id="home-favorites" title={th.favorites.title}>
            <HomeFavorites />
          </Block>
        )}
      </div>
    </>
  )
}
