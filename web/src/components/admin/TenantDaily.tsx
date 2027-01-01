import { useTenantDaily, useTenantSettings } from '@/api/admin'
import { useSession } from '@/api/hooks'
import { ErrorState } from '@/components/common'
import { SectionSkeleton } from '@/components/skeletons'
import { SettingsSection } from '@/components/settings/SettingsParts'
import { t } from '@/i18n'
import { tm } from '@/i18n/mail'
import { SourceList } from './daily/SourceList'
import { ownTenantOf } from '@/lib/access'
import { SettingsDraft } from './settings/draft'
import { OrgLines, useOrgName } from './settings/Sections'
import { useAcrossSite, useScope } from './TenantScope'
import { CARD_EDGE, SECTION_STACK } from '@/lib/density'

const to = tm.orgDaily
const OWN_DAILY = 'features.ownDaily'
const USE_SITE_APIS = 'daily.useSiteApis'
// What is decided of the daily text for an organization: one card of lines under its own interfaces.
const LINES: ReadonlySet<string> = new Set([USE_SITE_APIS, 'daily.own', 'daily.api', 'daily.default'])
const onDaily = (key: string) => (LINES.has(key) ? 'first' : false)

// An organization's own daily text interfaces (3.6, docs/api.md "Daily text: /api/admin/tenants/{tenant}/daily"), in
// its console: the tenant whose scope the console is in, or the administrator's own.
export function OrgDaily() {
  const scope = useScope()
  const own = ownTenantOf(useSession().data?.user)?.id ?? ''
  return (
    <div className="min-w-0">
      <TenantDaily tenant={scope ?? own} />
    </div>
  )
}

// One component for the organization's console and the site's page of a tenant: whether the organization has the
// feature, whose interfaces its people get now, the switch for the site's (a setting, saved with the page's bar), and its
// own interfaces (a list, each switched or edited on its own).
export function TenantDaily({ tenant }: { tenant: string }) {
  const settings = useTenantSettings(tenant)
  const isSite = useAcrossSite()
  const name = useOrgName(tenant)
  const off = settings.data?.settings.find((s) => s.key === OWN_DAILY)?.effective === false
  if (settings.isPending) return <SectionSkeleton />
  if (settings.isError)
    return <ErrorState error={settings.error} message={to.loadFailed} onRetry={() => void settings.refetch()} />
  return (
    <SettingsDraft key={tenant} className={`grid w-full min-w-0 grid-cols-1 ${SECTION_STACK}`} slot="tenant-daily">
      {off ? (
        <div className="max-w-3xl">
          <SettingsSection title={to.title}>
            <p className="text-sm text-muted-foreground" data-slot="org-daily-off">
              {to.notAllowed}
            </p>
          </SettingsSection>
        </div>
      ) : (
        <Own tenant={tenant} />
      )}
      <OrgLines tenant={tenant} name={name} isSite={isSite} where={onDaily} keep={USE_SITE_APIS} beside />
    </SettingsDraft>
  )
}

function Own({ tenant }: { tenant: string }) {
  const daily = useTenantDaily(tenant)
  if (daily.isPending) return <SectionSkeleton />
  if (daily.isError)
    return (
      <ErrorState
        error={daily.error}
        message={t.fmt.labeled(to.loadFailed, daily.error.message)}
        onRetry={() => void daily.refetch()}
      />
    )
  const data = daily.data
  return (
    <>
      <div className="max-w-3xl">
        <SettingsSection title={to.title} description={to.help}>
          <p
            role="status"
            data-slot="org-daily-source"
            data-source={data.source}
            className={`rounded-lg border bg-muted/40 p-3 text-sm break-words text-muted-foreground ${CARD_EDGE}`}
          >
            {to.source[data.source]}
          </p>
        </SettingsSection>
      </div>
      <SourceList data={data} tenant={tenant} />
    </>
  )
}
