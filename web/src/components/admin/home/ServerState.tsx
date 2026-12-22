import type { Dashboard } from '@/api/types'
import { tc } from '@/i18n/console'
import { formatBytes } from '@/lib/bytes'
import { absoluteTime } from '@/lib/time'
import { StatusDot } from '../StatusDot'
import type { StatusTone } from '../StatusBadge'
import { HomeCard } from './HomeCard'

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
    <div
      data-slot="server-fact"
      data-fact={slot}
      className="flex min-w-0 flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5 py-2 first:pt-0 last:pb-0"
    >
      <dt className="text-sm text-muted-foreground">{label}</dt>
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

// How the server itself is: everything here is read from its memory, so it costs nothing however many spaces there are.
export function ServerState({ data }: { data: Dashboard }) {
  const s = data.server
  if (!s) return null
  const memory = td.memoryValue(formatBytes(s.memory.used), formatBytes(s.memory.budget))
  // Only a state the server states: over its budget is a warning; a budget of 0 is none, so no dot.
  const memoryOver = s.memory.budget > 0 && s.memory.used > s.memory.budget
  return (
    <HomeCard id="home-server" slot="home-server" title={td.title}>
      <dl className="m-0 grid min-w-0 divide-y divide-border/60">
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
      <p className="text-xs text-muted-foreground">{td.started(absoluteTime(s.startedAt))}</p>
    </HomeCard>
  )
}
