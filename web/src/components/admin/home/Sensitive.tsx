import { Link } from 'react-router'
import { ArrowRight, CircleCheck } from 'lucide-react'
import type { Dashboard } from '@/api/types'
import { tc } from '@/i18n/console'
import { tsec } from '@/i18n/security'
import { relativeTime } from '@/lib/time'
import { useAdminPaths } from '../TenantScope'
import { cardLinkClass, HomeCard } from './HomeCard'
import { CARD_EDGE } from '@/lib/density'

const td = tc.dashboard.sensitive

const kindName = (kind: string): string => (tsec.audit.kinds as Record<string, string>)[kind] ?? kind

// Were there sensitive actions lately: the newest of the audit log's, who did them and in what capacity, and the log
// opened on all of them (the link in the card's header).
export function Sensitive({ data }: { data: Dashboard }) {
  const { path } = useAdminPaths()
  const s = data.sensitive
  if (!s) return null
  const log = path('audit', 'audit')
  const empty = s.items.length === 0
  return (
    <HomeCard
      id="home-sensitive"
      slot="home-sensitive"
      title={td.title}
      action={
        <Link to={empty ? log : `${log}?sensitive=1`} className={`${cardLinkClass} -mr-2`} data-slot="view-all">
          {empty ? td.openLog : s.more ? `${td.viewAll} · ${td.more}` : td.viewAll}
          <ArrowRight className="size-4 shrink-0" aria-hidden="true" />
        </Link>
      }
    >
      {empty ? (
        <p className="flex items-center gap-2 text-sm font-medium" data-slot="sensitive-empty">
          <CircleCheck className="size-4 shrink-0 text-success" aria-hidden="true" />
          {td.empty}
        </p>
      ) : (
        <ul className="-mx-4 -my-4 grid min-w-0 divide-y divide-border/60" data-slot="sensitive-list">
          {s.items.map((r) => (
            <li key={r.id} className={`grid min-w-0 gap-0.5 px-4 py-2.5 ${CARD_EDGE}`} data-kind={r.kind}>
              <span className="min-w-0 text-sm font-medium break-words">{kindName(r.kind)}</span>
              <span className="min-w-0 text-xs break-words text-muted-foreground">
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
      )}
    </HomeCard>
  )
}
