import { useMemo } from 'react'
import { Link } from 'react-router'
import { exportActive, useMyExports } from '@/api/myExports'
import { ErrorState } from '@/components/common'
import { MyExportRow } from '@/components/export/MyExportRow'
import { useRemoveExport } from '@/components/export/useRemoveExport'
import { ACCOUNT_DATA_PATH } from '@/components/settings/sections'
import { SettingsSection } from '@/components/settings/SettingsParts'
import { useSettingsLink } from '@/components/settings/useSettings'
import { ListSkeleton } from '@/components/skeletons'
import { formatBytes } from '@/lib/bytes'
import { tmx } from '@/i18n/myExports'
import { CARD_EDGE } from '@/lib/density'
import { Reveal, Rows } from '@/components/ui/motion'

// The exports the person asked to be made in the background (docs/api.md, "Large exports as jobs"), from every space,
// with their state, size and expiry, to download or delete. Only the accounts server has them. It is a part of Import &
// export in the settings. The copy of the account data is shown on Profile and not here; the server counts it with the
// others, among those being made and among those kept, so the line of limits says so while it is either.
export function MyExportsList() {
  const list = useMyExports()
  const { busy, remove } = useRemoveExport()
  const profile = useSettingsLink()
  const items = useMemo(() => (list.data?.items ?? []).filter((e) => e.kind !== 'account'), [list.data])
  const account = list.data?.items.find((e) => e.kind === 'account' && (exportActive(e) || e.state === 'ready'))
  const limits = list.data?.limits
  const empty = list.isSuccess && items.length === 0

  // Nothing yet: the heading, and one quiet line under it in place of an empty box.
  if (empty && !account)
    return (
      <SettingsSection title={tmx.title} id="my-exports-heading" description={tmx.description}>
        <p className="pb-fade text-sm text-muted-foreground" data-slot="exports-empty">
          {tmx.empty}
        </p>
      </SettingsSection>
    )

  return (
    <SettingsSection title={tmx.title} id="my-exports-heading" description={tmx.description}>
      <div className="flex flex-col gap-3" data-slot="my-exports">
        <Reveal open={!!limits}>
          {limits && (
            <p
              className={`rounded-xl border bg-card px-3 py-2 text-xs text-muted-foreground [overflow-wrap:anywhere] ${CARD_EDGE}`}
              data-slot="exports-limits"
              aria-label={tmx.limitsLabel}
            >
              {tmx.limits(limits.usedKept, limits.kept, formatBytes(limits.usedBytes), formatBytes(limits.bytes))}
              {account && (
                <span className="mt-1 block">
                  {account.state === 'ready' ? tmx.accountKept(formatBytes(account.bytes)) : tmx.accountActive}{' '}
                  <Link to={ACCOUNT_DATA_PATH} {...profile} className="underline underline-offset-4 touch-hit-y">
                    {tmx.accountKeptLink}
                  </Link>
                </span>
              )}
            </p>
          )}
        </Reveal>
        {list.isPending && <ListSkeleton toolbar={false} />}
        {list.isError && !list.data && (
          <ErrorState error={list.error} message={tmx.loadFailed} onRetry={() => void list.refetch()} />
        )}
        {empty && (
          <p className="pb-fade text-sm text-muted-foreground" data-slot="exports-empty">
            {tmx.empty}
          </p>
        )}
        <Rows className="@container space-y-2 empty:hidden" aria-label={tmx.list}>
          {items.map((e) => (
            <MyExportRow key={e.id} item={e} busy={busy} onRemove={remove} />
          ))}
        </Rows>
      </div>
    </SettingsSection>
  )
}
