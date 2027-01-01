import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { toast } from 'sonner'
import { api } from '@/api/client'
import { useAdminGuestTexts, useClearGuestTexts } from '@/api/guests'
import { useSession } from '@/api/hooks'
import type { GuestTextsOfSpace } from '@/api/types'
import { ErrorState } from '@/components/common'
import { ListSkeleton } from '@/components/skeletons'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { tgu } from '@/i18n/guests'
import { can } from '@/lib/access'
import { formatBytes } from '@/lib/bytes'
import { ROW, ROW_LIST, ROW_LIST_OUT, ROW_TITLE, ROW_TWO } from '@/lib/listRow'
import { longDate } from '@/lib/time'
import { ConfirmAction } from './announcements/ConfirmAction'
import { Notice } from './storageParts'

interface Clearing {
  space: string
  name: string
  count: number
  until: string
}

// Texts from guests that could not be written into a page (docs/api.md, "Editing without signing in"): where they are
// and how many, so that a full space can be found and cleared. The server never says what they say.
export function GuestTextsPanel() {
  const list = useAdminGuestTexts()
  const clear = useClearGuestTexts()
  const mayClear = can(useSession().data?.user, 'site.recycle.purge')
  const [clearing, setClearing] = useState<Clearing | null>(null)
  if (list.isPending) return <ListSkeleton rows={4} toolbar={false} />
  if (list.isError && !list.data)
    return <ErrorState error={list.error} message={tgu.admin.loadFailed} onRetry={() => void list.refetch()} />
  const { items, full, at } = list.data
  // Only what was held when the list was read, by the server's clock: nothing newer is deleted unseen.
  const ask = (item: GuestTextsOfSpace, name: string) =>
    setClearing({ space: item.space, name, count: item.count, until: at })
  return (
    <div className="flex w-full max-w-3xl min-w-0 flex-col gap-3" data-slot="guest-texts">
      {full && <Notice slot="guest-texts-full">{tgu.admin.full}</Notice>}
      {items.length === 0 ? (
        <p className="pb-fade text-sm text-muted-foreground" data-slot="guest-texts-none">
          {tgu.admin.none}
        </p>
      ) : (
        <ul aria-label={tgu.admin.tab} className={`${ROW_LIST} ${ROW_LIST_OUT}`}>
          {items.map((item) => (
            <SpaceRow key={item.space} item={item} onClear={mayClear ? ask : undefined} />
          ))}
        </ul>
      )}
      {clearing && (
        <ConfirmAction
          title={tgu.admin.clearTitle(clearing.name)}
          text={tgu.admin.clearText(clearing.count)}
          confirm={tgu.admin.clear}
          run={async () => {
            const { deleted } = await clear.mutateAsync({ space: clearing.space, until: clearing.until })
            toast.success(tgu.admin.cleared(deleted))
          }}
          onClose={() => setClearing(null)}
        />
      )}
    </div>
  )
}

function SpaceRow({
  item,
  onClear,
}: {
  item: GuestTextsOfSpace
  onClear?: (item: GuestTextsOfSpace, name: string) => void
}) {
  // A name rarely changes. While it is read, and for a space that is gone, the id stands in.
  const space = useQuery({
    queryKey: ['admin', 'space-name', item.space],
    queryFn: ({ signal }) => api.adminSpace(item.space, signal),
    staleTime: 60 * 60_000,
    retry: false,
  })
  const name = space.data?.name || item.space
  return (
    <li data-slot="guest-texts-row" className={`${ROW} ${ROW_TWO} py-1`}>
      <div className="min-w-0 flex-1">
        <div className="flex min-w-0 flex-wrap items-center gap-x-2">
          <span className={ROW_TITLE} title={name}>
            {name}
          </span>
          {item.paused && (
            <Badge variant="secondary">{item.paused === 'space' ? tgu.admin.spaceFull : tgu.admin.pageFull}</Badge>
          )}
        </div>
        {/* Wraps instead of being cut: on a narrow screen the date would be lost. */}
        <p className="text-xs/4 break-words text-muted-foreground">
          {[tgu.texts.count(item.count), formatBytes(item.bytes), tgu.texts.oldest(longDate(item.oldest))].join(' · ')}
        </p>
      </div>
      {onClear && (
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="shrink-0"
          aria-label={tgu.admin.clearNamed(name)}
          onClick={() => onClear(item, name)}
        >
          {tgu.admin.clear}
        </Button>
      )}
    </li>
  )
}
