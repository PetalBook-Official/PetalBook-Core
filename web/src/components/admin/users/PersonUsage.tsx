import { usePerson } from '@/api/manage'
import { Badge } from '@/components/ui/badge'
import { LocationBadge, useIsSite } from '../manage/shared'
import { tg } from '@/i18n/manage'
import { ts } from '@/i18n/storage'
import type { User } from '@/api/types'
import { ErrorState } from '@/components/common'
import { PersonCard, CardBody } from './PersonCard'
import { formatBytes } from '@/lib/bytes'
import { absoluteTime } from '@/lib/time'
import { tc } from '@/i18n/console'
import { CardRowsSkeleton } from '@/components/skeletons'
import { CARD_EDGE } from '@/lib/density'

// What the person holds on the server, from the same stored measurements as the storage management (never a live walk
// of their files), and the spaces counted for them.
export function PersonUsage({ u }: { u: User }) {
  const person = usePerson(u.id)
  const site = useIsSite()
  if (person.isPending) return <CardRowsSkeleton rows={2} />
  if (person.isError)
    return (
      <ErrorState error={person.error} message={tc.person.usage.loadFailed} onRetry={() => void person.refetch()} />
    )
  const p = person.data
  const numbers: [string, string][] = [
    [tc.person.usage.spaces, String(p.spaces)],
    [tc.person.usage.held, formatBytes(p.heldBytes)],
    [tc.person.usage.counted, formatBytes(p.usageBytes)],
  ]
  // Told across the site only.
  if (p.lastActive !== undefined)
    numbers.push([tc.person.usage.lastActive, p.lastActive ? absoluteTime(p.lastActive) : tc.users.never])
  if (p.measuredAt !== undefined)
    numbers.push([tc.person.usage.measured, p.measuredAt ? absoluteTime(p.measuredAt) : tc.person.usage.none])
  return (
    <div className="grid min-w-0 gap-6" data-slot="person-usage">
      <PersonCard title={tc.person.usage.title} id="person-usage-numbers" description={tc.person.usage.help}>
        <CardBody className="grid gap-3">
          <dl className="grid grid-cols-1 gap-3 @xl:grid-cols-2 @min-[44rem]:grid-cols-3">
            {numbers.map(([k, v]) => (
              <div key={k} className={`rounded-lg border px-3 py-2.5 ${CARD_EDGE}`}>
                <dt className="text-xs text-muted-foreground">{k}</dt>
                <dd className="mt-0.5 text-base font-medium tabular-nums">{v}</dd>
              </div>
            ))}
          </dl>
          <p className="text-xs text-muted-foreground">
            {tg.people.spacesLine(p.spaces, p.remoteSpaces, p.evictedSpaces, p.pinnedSpaces)} ·{' '}
            {p.connected ? tg.people.connected : tg.people.notConnected} ·{' '}
            {p.firstWrite !== undefined && (
              <>{p.firstWrite ? tg.people.firstWrite(absoluteTime(p.firstWrite)) : tg.people.neverWrote} · </>
            )}
            {tg.people.deadlines(p.graceSpaces, p.overdueSpaces)}
          </p>
        </CardBody>
      </PersonCard>
      <PersonCard title={tc.person.usage.owned} id="person-usage-spaces">
        {p.items.length === 0 ? (
          <CardBody>
            <p className="text-sm text-muted-foreground">{tc.person.usage.noSpaces}</p>
          </CardBody>
        ) : (
          <ul className="divide-y divide-border/60" data-slot="person-spaces">
            {p.items.map((s) => (
              <li
                key={s.id}
                className={`grid min-w-0 gap-1 px-4 py-2 @xl:grid-cols-[1fr_auto] @xl:items-center ${CARD_EDGE}`}
                data-space={s.id}
              >
                <div className="min-w-0">
                  <div className="truncate text-sm font-medium">
                    {s.name} {s.personal && <Badge variant="outline">{tg.recycle.personal}</Badge>}
                  </div>
                  <div className="text-xs text-muted-foreground tabular-nums">
                    {s.sizeBytes === null ? tc.person.usage.none : formatBytes(s.sizeBytes)} ·{' '}
                    {ts.spaces.caches[s.storage.cache]}
                  </div>
                </div>
                <LocationBadge location={s.location} counted={s.counted} />
              </li>
            ))}
          </ul>
        )}
        {!site && (
          <CardBody>
            <p className="text-xs text-muted-foreground">{tg.people.tenantNote}</p>
          </CardBody>
        )}
      </PersonCard>
    </div>
  )
}
