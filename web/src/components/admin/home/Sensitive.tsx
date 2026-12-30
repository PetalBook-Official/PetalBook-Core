import { Link } from 'react-router'
import { ArrowRight } from 'lucide-react'
import type { Dashboard } from '@/api/types'
import { tc } from '@/i18n/console'
import { tsec } from '@/i18n/security'
import { relativeTime } from '@/lib/time'
import { useAdminPaths } from '../TenantScope'
import { cardLinkClass, HomeCard, homeFacts, homeList, homeRow, LIST_ROWS, QuietCard } from './HomeCard'

const td = tc.dashboard.sensitive

const kindName = (kind: string): string => (tsec.audit.kinds as Record<string, string>)[kind] ?? kind

// Were there sensitive actions lately: the newest of the audit log's, who did them and in what capacity, and the log
// opened on all of them. With none, one line and the way to the log.
export function Sensitive({ data, rows = LIST_ROWS }: { data: Dashboard; rows?: number }) {
  const { path } = useAdminPaths()
  const s = data.sensitive
  if (!s) return null
  const log = path('audit', 'audit')
  const empty = s.items.length === 0
  const action = (
    <Link to={empty ? log : `${log}?sensitive=1`} className={`${cardLinkClass} -mr-2`} data-slot="view-all">
      {empty ? td.openLog : td.viewAll}
      <ArrowRight className="size-4 shrink-0" aria-hidden="true" />
    </Link>
  )
  if (empty)
    return <QuietCard id="home-sensitive" slot="home-sensitive" title={td.title} text={td.empty} action={action} />
  return (
    <HomeCard id="home-sensitive" slot="home-sensitive" title={td.title} flush action={action}>
      <ul className={homeList} data-slot="sensitive-list">
        {s.items.slice(0, rows).map((r) => (
          <li key={r.id} className={homeRow} data-kind={r.kind}>
            <span className="min-w-0 font-medium break-words">{kindName(r.kind)}</span>
            <span className={homeFacts}>
              {[
                r.username ? td.by(r.username) : '',
                r.capacity === 'site_admin' ? td.asSite : r.capacity === 'tenant_admin' ? td.asTenant : '',
                relativeTime(r.at),
              ]
                .filter(Boolean)
                .join(' · ')}
            </span>
          </li>
        ))}
      </ul>
    </HomeCard>
  )
}
