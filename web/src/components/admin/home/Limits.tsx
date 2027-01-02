import { Link } from 'react-router'
import { ArrowRight } from 'lucide-react'
import type { Dashboard } from '@/api/types'
import { useSession } from '@/api/hooks'
import { can } from '@/lib/access'
import { tc } from '@/i18n/console'
import { useAdminPaths } from '../TenantScope'
import { countText } from './format'
import { cardLinkClass, HomeCard, homeFacts, homeList, homeRow, LIST_ROWS } from './HomeCard'
import type { Mark } from './marks'
import { MeterStateBadge } from './Meter'

const td = tc.dashboard.capacity

// What is near or over a limit: totals that have no tile, and people. The card is there only when something is.
export function Limits({ data, rows }: { data: Dashboard; rows: Mark[] }) {
  const { path } = useAdminPaths()
  const me = useSession().data?.user
  const people = data.capacity?.people
  // A row is a link for whom may open its page.
  const pages: Record<Mark['page'], string | null> = {
    usage: can(me, 'tenant.usage.read') ? `${path('storage', 'usage')}?near=1` : null,
    budget: can(me, 'site.storage.manage') ? `${path('storage', 'usage')}?open=budget` : null,
    manage: can(me, 'tenant.storage.read') ? path('storage', 'manage') : null,
  }
  return (
    <HomeCard
      id="home-limits"
      slot="home-limits"
      title={td.title}
      flush
      action={
        people &&
        people.count > 0 &&
        pages.usage !== null && (
          <Link to={pages.usage} className={`${cardLinkClass} -mr-2`} data-slot="view-all">
            {td.viewPeople(countText(people.count, people.more))}
            <ArrowRight className="size-4 shrink-0" aria-hidden="true" />
          </Link>
        )
      }
    >
      <ul className={homeList} data-slot="limits-list">
        {rows.slice(0, LIST_ROWS).map((r) => {
          const to = pages[r.page]
          const body = (
            <>
              <span className="flex min-w-0 items-center gap-x-2">
                {/* One line, so that the rows of the two cards stay equal; the whole name is in its title and on its page. */}
                <span className="min-w-0 truncate font-medium" title={r.name}>
                  {r.name}
                </span>
                <MeterStateBadge state={r.state} />
              </span>
              <span className={homeFacts}>{r.text}</span>
            </>
          )
          return (
            <li key={r.key} data-mark={r.key} data-state={r.state} className="min-w-0">
              {to === null ? (
                <div className={homeRow}>{body}</div>
              ) : (
                <Link
                  to={to}
                  className={`${homeRow} outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring/50`}
                >
                  {body}
                </Link>
              )}
            </li>
          )
        })}
      </ul>
    </HomeCard>
  )
}
