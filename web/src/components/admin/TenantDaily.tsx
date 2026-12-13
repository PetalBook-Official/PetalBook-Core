import { useTenantDaily, useTenantSettings } from '@/api/admin'
import { useSession } from '@/api/hooks'
import { ErrorState, PageFallback } from '@/components/common'
import { SettingsSection } from '@/components/settings/SettingsParts'
import { t } from '@/i18n'
import { tm } from '@/i18n/mail'
import { ApisSection, BuiltinSection } from './DailyPanel'
import { useScope } from './TenantScope'
import { ownTenantOf } from '@/lib/access'
import { SettingsDraft } from './settings/draft'
import { UseSite } from './settings/UseSite'

const to = tm.orgDaily
const OWN_DAILY = 'features.ownDaily'
const USE_SITE_APIS = 'daily.useSiteApis'

// An organisation's own daily text interfaces (3.6, docs/api.md "Daily text: /api/admin/tenants/{tenant}/daily"), in
// its console: the tenant whose scope the console is in, or the administrator's own.
export function OrgDaily() {
  const scope = useScope()
  const own = ownTenantOf(useSession().data?.user)?.id ?? ''
  return (
    <div className="max-w-3xl">
      <TenantDaily tenant={scope ?? own} />
    </div>
  )
}

// One component for the organisation's console and the site's page of a tenant: whether the organisation has the
// feature, whose interfaces its people get now, the switch for the site's (a setting, saved with the page's bar), and its
// own interfaces (a list, each switched or edited on its own).
export function TenantDaily({ tenant }: { tenant: string }) {
  const settings = useTenantSettings(tenant)
  const off = settings.data?.settings.find((s) => s.key === OWN_DAILY)?.effective === false
  const useSite = settings.data?.settings.find((s) => s.key === USE_SITE_APIS)
  if (settings.isPending) return <PageFallback />
  if (settings.isError) return <ErrorState message={to.loadFailed} onRetry={() => void settings.refetch()} />
  return (
    <SettingsDraft key={tenant} className="grid w-full min-w-0 grid-cols-1 gap-8" slot="tenant-daily">
      {off ? (
        <SettingsSection title={to.title}>
          <p className="text-sm text-muted-foreground" data-slot="org-daily-off">
            {to.notAllowed}
          </p>
        </SettingsSection>
      ) : (
        <Own tenant={tenant} />
      )}
      {useSite && <UseSite tenant={tenant} setting={useSite} words={to.useSite} slot="org-daily-usesite" />}
    </SettingsDraft>
  )
}

function Own({ tenant }: { tenant: string }) {
  const daily = useTenantDaily(tenant)
  if (daily.isPending) return <PageFallback />
  if (daily.isError)
    return (
      <ErrorState message={t.fmt.labelled(to.loadFailed, daily.error.message)} onRetry={() => void daily.refetch()} />
    )
  const data = daily.data
  return (
    <>
      <SettingsSection title={to.title} description={to.help}>
        <p
          role="status"
          data-slot="org-daily-source"
          data-source={data.source}
          className="rounded-lg border bg-muted/40 p-3 text-sm break-words text-muted-foreground"
        >
          {to.source[data.source]}
        </p>
      </SettingsSection>
      <BuiltinSection data={data} tenant={tenant} />
      <ApisSection data={data} tenant={tenant} />
    </>
  )
}
