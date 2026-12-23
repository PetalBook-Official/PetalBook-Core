import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router'
import { adminApi } from '@/api/admin'
import { keys } from '@/api/hooks'
import type { User } from '@/api/types'
import { ErrorState } from '@/components/common'
import { PersonCard, CardBody } from './PersonCard'
import { Badge } from '@/components/ui/badge'
import { t } from '@/i18n'
import { tc } from '@/i18n/console'
import { PersonCardsSkeleton } from '@/components/skeletons'
import { CARD_EDGE } from '@/lib/density'

// Where a person belongs: the spaces they are a member of with their role there, and the groups they are in.
export function PersonSpaces({ u }: { u: User }) {
  const list = useQuery({
    queryKey: [...keys.users, 'memberships', u.id],
    queryFn: ({ signal }) => adminApi.userMemberships(u.id, signal),
    staleTime: 10_000,
  })
  if (list.isPending) return <PersonCardsSkeleton />
  if (list.isError)
    return (
      <ErrorState error={list.error} message={tc.person.memberships.loadFailed} onRetry={() => void list.refetch()} />
    )
  const { spaces, groups } = list.data
  return (
    <div className="grid min-w-0 gap-6" data-slot="person-spaces">
      <PersonCard title={tc.person.memberships.spaces} id="person-spaces-list">
        {spaces.length === 0 ? (
          <CardBody>
            <p className="text-sm text-muted-foreground">{tc.person.memberships.noSpaces}</p>
          </CardBody>
        ) : (
          <ul className="divide-y divide-border/60">
            {spaces.map((s) => (
              <li
                key={s.id}
                className={`flex min-h-12 min-w-0 flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2 ${CARD_EDGE}`}
                data-space={s.id}
              >
                <span className="min-w-0 flex-1 basis-40 truncate text-sm font-medium">{s.name}</span>
                {s.personal && <Badge variant="outline">{tc.person.memberships.personal}</Badge>}
                <span className="text-xs text-muted-foreground">
                  {t.roles[s.role as keyof typeof t.roles] ?? s.role}
                </span>
              </li>
            ))}
          </ul>
        )}
      </PersonCard>
      <PersonCard title={tc.person.memberships.groups} id="person-groups-list">
        {groups.length === 0 ? (
          <CardBody>
            <p className="text-sm text-muted-foreground">{tc.person.memberships.noGroups}</p>
          </CardBody>
        ) : (
          <ul className="divide-y divide-border/60">
            {groups.map((g) => (
              <li
                key={g.id}
                className={`flex min-h-12 min-w-0 flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2 ${CARD_EDGE}`}
                data-group={g.id}
              >
                <Link
                  to="/admin/groups"
                  className="min-w-0 flex-1 basis-40 truncate text-sm font-medium underline-offset-4 hover:underline"
                >
                  {g.name}
                </Link>
                <Badge variant="outline">
                  {g.source === 'synced' ? tc.person.memberships.synced : tc.person.memberships.local}
                </Badge>
              </li>
            ))}
          </ul>
        )}
      </PersonCard>
    </div>
  )
}
