import { useTenantStorageUsage } from '@/api/admin'
import { useSession } from '@/api/hooks'
import { ErrorState } from '@/components/common'
import { SectionSkeleton } from '@/components/skeletons'
import { SettingsSection } from '@/components/settings/SettingsParts'
import { tp } from '@/i18n/pressure'
import { formatBytes } from '@/lib/bytes'
import { ownTenantOf } from '@/lib/access'
import { Meter, NextList, Notice, Waits } from './storageParts'
import { useScope } from './TenantScope'
import { CARD_EDGE, SECTION_STACK } from '@/lib/density'

// A tenant's "Usage and waits" (docs/api.md, "Waits people see"), on the page "存储与同步": what its spaces hold against
// its allocation, how long its people waited for restores, and the spaces of its own the server will probably reclaim
// from next. Its own figures only: no band, no pressure, nothing of the site or of another tenant. A tenant's
// administrator reads their own tenant; a site administrator reads the tenant whose scope the console is in.
export function TenantStorageUsage() {
  const scope = useScope()
  const own = ownTenantOf(useSession().data?.user)?.id ?? null
  const usage = useTenantStorageUsage(scope ?? own)
  if (usage.isPending) return <SectionSkeleton />
  if (usage.isError)
    return (
      <ErrorState
        error={usage.error}
        message={`${tp.usage.loadFailed}: ${usage.error.message}`}
        onRetry={() => void usage.refetch()}
      />
    )
  const u = usage.data
  const limit = u.allocatedBytes
  const share = limit !== null && limit > 0 ? u.usedBytes / limit : 0
  return (
    <div className={`grid min-w-0 ${SECTION_STACK}`} data-slot="tenant-storage-usage">
      <SettingsSection title={tp.usage.title}>
        <div className={`grid gap-3 rounded-lg border p-4 ${CARD_EDGE}`} data-slot="tenant-usage-figure">
          {limit === null ? (
            <p className="text-sm">
              <span className="font-medium">{formatBytes(u.usedBytes)}</span>
              <span className="block text-xs text-muted-foreground" data-slot="tenant-usage-nolimit">
                {tp.usage.noLimit}
              </span>
            </p>
          ) : (
            <>
              <Meter
                share={share}
                fill={u.overAllocation ? 'bg-amber-500' : 'bg-primary'}
                label={tp.usage.meterLabel}
              />
              <p className="text-sm font-medium">{tp.usage.usedOf(formatBytes(u.usedBytes), formatBytes(limit))}</p>
            </>
          )}
        </div>
        {u.overAllocation && limit !== null && (
          <Notice slot="tenant-usage-over">{tp.usage.over(formatBytes(u.usedBytes), formatBytes(limit))}</Notice>
        )}
      </SettingsSection>
      <Waits waits={u.waits} overTarget={tp.usage.waitsOver} />
      <NextList next={u.next} title={tp.usage.nextTitle} />
    </div>
  )
}
