import type { ReactNode } from 'react'
import type { Grant } from '@/api/types'
import { Badge } from '@/components/ui/badge'
import { SpaceNames } from './SpaceNames'
import { absoluteTime } from '@/lib/time'
import { tk } from '@/i18n/tokens'
import { oa } from '@/i18n/oauth'
import { CARD_EDGE } from '@/lib/density'

// One connected app as the lists show it: who it is, what it may do, where, and
// the action. Like a token's row, everything that can be long wraps: a name is
// whatever the app called itself, an identifier is a URL.
export function GrantItem({ grant, owner, action }: { grant: Grant; owner?: string; action?: ReactNode }) {
  return (
    <li
      className={`grid w-full min-w-0 grid-cols-1 gap-2 px-3 py-3 @xl:grid-cols-[minmax(0,1fr)_auto] @xl:items-start @xl:gap-4 ${CARD_EDGE}`}
      data-slot="grant-item"
    >
      <div className="grid min-w-0 gap-1.5">
        <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
          <span className="min-w-0 text-sm font-medium break-words">{grant.client.name}</span>
          <Badge variant="outline">{tk.accessNames[grant.access]}</Badge>
          {grant.needsRemake && <Badge variant="destructive">{tk.needsRemake}</Badge>}
        </div>
        {grant.needsRemake && <p className="min-w-0 text-xs break-words text-muted-foreground">{tk.needsRemakeHelp}</p>}
        <code className="min-w-0 text-xs break-all text-muted-foreground" aria-label={oa.yours.clientId}>
          {grant.client.id}
        </code>
        {owner !== undefined && (
          <p className="min-w-0 text-xs break-words text-muted-foreground">{`${oa.admin.owner}: ${owner}`}</p>
        )}
        <SpaceNames spaces={grant.spaces} gone={oa.yours.gone} />
        <p className="min-w-0 text-xs break-words text-muted-foreground">
          {[
            oa.yours.createdOn(absoluteTime(grant.created)),
            ...(grant.lastUsed ? [oa.yours.lastUsed(absoluteTime(grant.lastUsed))] : []),
          ].join(' · ')}
        </p>
      </div>
      {action && <div className="@xl:justify-self-end">{action}</div>}
    </li>
  )
}
