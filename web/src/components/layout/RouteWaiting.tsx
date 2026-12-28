import { useRef, type ReactNode } from 'react'
import { useParams } from 'react-router'
import type { LucideIcon } from 'lucide-react'
import { useSession, useSpacePermissions } from '@/api/hooks'
import { NOTIFY_KINDS } from '@/api/types'
import { useKnownDocument, useKnownHead } from '@/components/editor/PageHead'
import { StillBar } from '@/components/editor/StillBar'
import { RouteSkeleton, WordsSkeleton, type RouteKind } from '@/components/skeletons'
import { Skeleton } from '@/components/ui/skeleton'
import { tdr } from '@/i18n/drop'
import { tn } from '@/i18n/notify'
import { ttd } from '@/i18n/todos'
import { tps } from '@/i18n/pageSharing'
import { useIsMobile } from '@/hooks/use-mobile'
import { t } from '@/i18n'
import { CARD_EDGE } from '@/lib/density'
import { PAGE_ICONS } from '@/lib/pageIcons'
import { BarTitle } from './BarTitle'
import { PageHeading } from './PageHeading'
import { useNamedBelow } from './PhoneTitle'
import { TopBar } from './TopBar'

// A page whose code is being read: its bar is there at once, with its name, the button of the sidebar and the bell, and
// below it the shape of the page, with its list where the page will have it (docs/design/motion.md, "What stands").
export function RouteWaiting({
  kind,
  title,
  icon,
  back,
  below,
  counted,
  above,
}: {
  kind: RouteKind
  title?: () => string
  icon?: LucideIcon
  // The page has a way back in its bar on a phone.
  back?: boolean
  // On a phone the bar at the bottom has its name, and it has no bar of its own.
  below?: boolean
  // On a phone a count stands under its name (PageHeading).
  counted?: boolean
  above?: ReactNode
}) {
  const name = title?.()
  const named = useNamedBelow()
  const phone = useIsMobile()
  // On a phone the name is over the page, as the page will have it, and the bar has none yet.
  const over = phone && !below ? name : undefined
  const heading = useRef<HTMLHeadingElement>(null)
  const bar =
    below && named ? null : (
      // (A phone's bar over a space's home has the capsule where others have the button of the drawer.)
      <TopBar ownBack={back} drawer={!(phone && kind === 'home')}>
        {name && icon && !over && <BarTitle icon={icon}>{name}</BarTitle>}
      </TopBar>
    )
  return (
    <RouteSkeleton
      kind={kind}
      bar={bar}
      heading={
        over && (
          <PageHeading ref={heading} counted={counted}>
            {over}
          </PageHeading>
        )
      }
      above={above}
    />
  )
}

// A document, waited for: with its title and its buttons, where a list or a search has said it. (There is nothing yet
// that could do what is pressed.)
export function DocumentWaiting() {
  const { space = '', id = '' } = useParams()
  const known = useKnownDocument(space, id)
  return (
    <RouteSkeleton
      kind="editor"
      bar={<StillBar space={space} id={id} known={known} />}
      head={useKnownHead(id, known)}
    />
  )
}

// Home, waited for. On a phone its bar has no name: the space's capsule comes with the page.
export function HomeWaiting() {
  const phone = useIsMobile()
  return <RouteWaiting kind="home" title={phone ? undefined : () => t.nav.home} icon={PAGE_ICONS.home} />
}

// What each page has over its list, in the page's own sizes.
export function OverTodos() {
  const orgs = useSession().data?.user?.tenants ?? []
  return (
    <>
      <WordsSkeleton className="mb-4">{ttd.description}</WordsSkeleton>
      <div className="mb-1 flex flex-wrap items-center gap-2">
        <Skeleton className="h-8 min-w-0 flex-1 basis-48 pointer-coarse:h-9" />
        <Skeleton className="size-8 pointer-coarse:size-9" />
        <Skeleton className="h-8 w-16 pointer-coarse:h-9" />
      </div>
      {orgs.length > 1 && (
        <div className="mt-3 mb-4 grid max-w-64 gap-1 pointer-coarse:mt-2 pointer-coarse:mb-0 pointer-coarse:max-w-80 phone:max-w-none">
          <Skeleton className="h-4 w-16 pointer-coarse:hidden" />
          <Skeleton className="h-8 w-full pointer-coarse:h-9" />
        </div>
      )}
      <div className="mt-4 pointer-coarse:mt-3" />
    </>
  )
}

export function OverShared() {
  return <WordsSkeleton className="mb-3">{tps.shared.about}</WordsSkeleton>
}

export function OverDrop() {
  return (
    <>
      <WordsSkeleton className="mb-4">{tdr.description}</WordsSkeleton>
      <div className="mb-4 space-y-2">
        <Skeleton className="h-24 w-full" />
        <div className="flex gap-2">
          <Skeleton className="h-8 w-20 pointer-coarse:h-9" />
          <Skeleton className="h-8 w-28 pointer-coarse:h-9" />
        </div>
      </div>
      <div className={`mb-4 flex flex-wrap items-end gap-x-4 gap-y-3 rounded-xl border bg-card p-3 ${CARD_EDGE}`}>
        <Skeleton className="h-11 min-w-40 flex-1" />
        <Skeleton className="h-15 min-w-40 flex-1 sm:max-w-56" />
        <p className="invisible basis-full text-xs">{tdr.expiry.hint}</p>
      </div>
    </>
  )
}

export function OverNotifications() {
  return (
    <div className="-mx-4 mb-4 flex gap-2 overflow-hidden px-4 pb-1 pointer-coarse:max-md:mr-11">
      {(['all', 'unread', ...NOTIFY_KINDS] as const).map((f) => (
        <Skeleton
          key={f}
          className="h-8 shrink-0 rounded-full px-4 text-sm whitespace-nowrap text-transparent pointer-coarse:h-9"
        >
          {tn.filters[f]}
        </Skeleton>
      ))}
    </div>
  )
}

export function OverCheck() {
  const { manage } = useSpacePermissions()
  return manage ? <Skeleton className="ml-auto h-7 w-32 pointer-coarse:h-9" /> : null
}
