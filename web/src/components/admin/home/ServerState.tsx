import { Link } from 'react-router'
import { ArrowRight } from 'lucide-react'
import type { Dashboard } from '@/api/types'
import { tc } from '@/i18n/console'
import { formatBytes } from '@/lib/bytes'
import { StatusDot } from '../StatusDot'
import type { StatusTone } from '../StatusBadge'
import { useAdminPaths } from '../TenantScope'
import { cardLinkClass, HomeCard } from './HomeCard'

const td = tc.dashboard.server

function uptime(seconds: number): string {
  const d = Math.floor(seconds / 86_400)
  if (d > 0) return td.days(d)
  const h = Math.floor(seconds / 3600)
  return h > 0 ? td.hours(h) : td.minutes(Math.max(1, Math.floor(seconds / 60)))
}

// One fact of the server: its name and its value, and, where the server's state is known (memory against its budget, a
// queue that has something waiting; neutral otherwise: the server does not call itself healthy), a dot in the status color with the state said in the words.
function Fact({ label, value, slot, tone }: { label: string; value: string; slot: string; tone?: StatusTone }) {
  return (
    <div data-slot="server-fact" data-fact={slot} className="grid min-w-0 content-start gap-0.5">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="m-0 min-w-0 text-sm font-medium break-words tabular-nums">
        {tone ? (
          <StatusDot tone={tone} wrap>
            {value}
          </StatusDot>
        ) : (
          value
        )}
      </dd>
    </div>
  )
}

// How the server itself is, as a compact card that leads to its page: everything here is read from its memory, so it
// costs nothing however many spaces there are. The facts are in two columns, or four where the card is across the page,
// and share the height that the card beside it gives.
export function ServerState({ data }: { data: Dashboard }) {
  const { path } = useAdminPaths()
  const s = data.server
  if (!s) return null
  const memory = td.memoryValue(formatBytes(s.memory.used), formatBytes(s.memory.budget))
  // Only a state the server states: over its budget is a warning; a budget of 0 is none, so no dot.
  const memoryOver = s.memory.budget > 0 && s.memory.used > s.memory.budget
  return (
    <HomeCard
      id="home-server"
      slot="home-server"
      title={td.title}
      action={
        <Link to={path('status')} className={`${cardLinkClass} -mr-2`} data-slot="view-all">
          {td.open}
          <ArrowRight className="size-4 shrink-0" aria-hidden="true" />
        </Link>
      }
    >
      <dl className="m-0 grid min-w-0 grid-cols-1 gap-x-6 gap-y-3 @min-[17rem]/body:grid-cols-2 @min-[52rem]/body:grid-cols-4">
        <Fact slot="version" label={td.version} value={s.version} />
        <Fact slot="database" label={td.database} value={s.database} />
        <Fact slot="uptime" label={td.uptime} value={uptime(s.uptimeSeconds)} />
        <Fact slot="open" label={td.openSpaces} value={String(s.openSpaces)} />
        <Fact
          slot="memory"
          label={td.memory}
          value={memoryOver ? `${memory} · ${td.overBudget}` : memory}
          tone={s.memory.budget === 0 ? undefined : memoryOver ? 'warning' : 'neutral'}
        />
        <Fact
          slot="restores"
          label={td.restores}
          value={td.restoresValue(s.restores.running, s.restores.waiting)}
          tone={s.restores.waiting > 0 ? 'info' : 'neutral'}
        />
        <Fact
          slot="rebuilds"
          label={td.rebuilds}
          value={td.rebuildsValue(s.rebuilds.running, s.rebuilds.slots, s.rebuilds.waiting)}
          tone={s.rebuilds.waiting > 0 ? 'info' : 'neutral'}
        />
        {s.diskFreeBytes !== undefined && <Fact slot="disk" label={td.disk} value={formatBytes(s.diskFreeBytes)} />}
      </dl>
    </HomeCard>
  )
}
