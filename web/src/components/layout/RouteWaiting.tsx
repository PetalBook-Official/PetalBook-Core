import type { ReactNode } from 'react'
import { Link } from 'react-router'
import { ArrowLeft } from 'lucide-react'
import { useSession, useSpacePermissions } from '@/api/hooks'
import { NOTIFY_KINDS } from '@/api/types'
import { RouteSkeleton, WordsSkeleton, type RouteKind } from '@/components/skeletons'
import { Skeleton } from '@/components/ui/skeleton'
import { tdr } from '@/i18n/drop'
import { tn } from '@/i18n/notify'
import { ttd } from '@/i18n/todos'
import { CARD_EDGE } from '@/lib/density'
import { TopBar } from './TopBar'
import { topBarButton } from './topBarStyles'

// A page whose code is being read: its bar is there at once, with its name, the button of the sidebar and the bell, and
// below it the shape of the page, with its list where the page will have it (docs/design/motion.md, "What stands").
export function RouteWaiting({
  kind,
  title,
  back,
  above,
}: {
  kind: RouteKind
  title?: () => string
  // The page has a way back in its bar on a phone.
  back?: boolean
  above?: ReactNode
}) {
  const name = title?.()
  const bar = (
    <TopBar>
      {back && (
        <Link to="/" aria-label={name} className={`${topBarButton} md:hidden`}>
          <ArrowLeft className="size-5" />
        </Link>
      )}
      {name && (
        <h1 className={`truncate ${kind === 'narrow' ? 'text-base font-semibold' : 'text-sm font-medium'}`}>{name}</h1>
      )}
    </TopBar>
  )
  return <RouteSkeleton kind={kind} bar={bar} above={above} />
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
    <div className="-mx-4 mb-4 flex gap-2 overflow-hidden px-4 pb-1">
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
