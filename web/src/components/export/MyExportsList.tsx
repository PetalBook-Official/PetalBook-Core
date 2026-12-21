import { useMemo } from 'react'
import { toast } from 'sonner'
import { useDeleteMyExport, useMyExports } from '@/api/myExports'
import type { UseQueryResult } from '@tanstack/react-query'
import type { MyExport, MyExportList } from '@/api/types'
import { ErrorState } from '@/components/common'
import { MyExportRow } from '@/components/export/MyExportRow'
import { SettingsSection } from '@/components/settings/SettingsParts'
import { ListSkeleton } from '@/components/skeletons'
import { formatBytes } from '@/lib/bytes'
import { tmx } from '@/i18n/myExports'

// The exports the person asked to be made in the background (docs/api.md, "Large exports as jobs"), with their state,
// size and expiry, to download or delete. Only the accounts server has them. It is a part of the My data
// section of the settings.
export function MyExportsList({ shared }: { shared?: UseQueryResult<MyExportList> }) {
  const own = useMyExports(shared === undefined)
  const list = shared ?? own
  const del = useDeleteMyExport()
  const items = useMemo(() => list.data?.items ?? [], [list.data])
  const limits = list.data?.limits

  const remove = (e: MyExport) => {
    const active = e.state === 'queued' || e.state === 'running'
    del.mutate(e.id, {
      onSuccess: () => toast.success(active ? tmx.canceled : tmx.deleted, { duration: 1500 }),
      onError: (err) => toast.error(err instanceof Error && err.message ? err.message : tmx.deleteFailed),
    })
  }

  // Nothing yet: the heading, and one quiet line under it in place of an empty box.
  if (list.isSuccess && items.length === 0)
    return (
      <SettingsSection title={tmx.title} id="my-exports-heading" description={tmx.description}>
        <p className="text-sm text-muted-foreground" data-slot="exports-empty">
          {tmx.empty}
        </p>
      </SettingsSection>
    )

  return (
    <SettingsSection title={tmx.title} id="my-exports-heading" description={tmx.description}>
      <div className="grid gap-3" data-slot="my-exports">
        {limits && (
          <p
            className="rounded-xl border bg-card px-3 py-2 text-xs text-muted-foreground [overflow-wrap:anywhere]"
            data-slot="exports-limits"
            aria-label={tmx.limitsLabel}
          >
            {tmx.limits(limits.usedKept, limits.kept, formatBytes(limits.usedBytes), formatBytes(limits.bytes))}
          </p>
        )}
        {list.isPending && <ListSkeleton toolbar={false} />}
        {list.isError && !list.data && <ErrorState message={tmx.loadFailed} onRetry={() => void list.refetch()} />}
        {items.length > 0 && (
          <ul className="@container space-y-2" aria-label={tmx.list}>
            {items.map((e) => (
              <MyExportRow key={e.id} item={e} busy={del.isPending} onRemove={remove} />
            ))}
          </ul>
        )}
      </div>
    </SettingsSection>
  )
}
