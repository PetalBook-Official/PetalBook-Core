import { useTenantDomains, useTenantProviders, useTenantSettings } from '@/api/admin'
import { useSession } from '@/api/hooks'
import { known } from '@/lib/known'
import { PanelSkeleton } from '@/components/skeletons'
import { tsec } from '@/i18n/security'
import { DomainsSection } from './DomainsSection'
import { SettingsDraft } from './settings/draft'
import { OrgLine } from './settings/Sections'
import { JoinRequests } from './JoinRequests'
import { ProvidersSection } from './ProvidersSection'
import { useScope } from './TenantScope'
import { ownTenantOf } from '@/lib/access'
import { SECTION_STACK } from '@/lib/density'

// The organization's sign-in, in its console (Settings, Sign-in): its own single sign-on (3.6 d3) and its email
// domains (d2), for the tenant whose scope the console is in, or the administrator's own.
export function OrgDomains() {
  const scope = useScope()
  const own = ownTenantOf(useSession().data?.user)?.id ?? ''
  return (
    <div className="max-w-3xl">
      <TenantSignin tenant={scope ?? own} />
    </div>
  )
}

// A tenant's sign-in: its providers first, then its domains, whose verified ones may be routed to a provider. One
// component for the organization's console and the site's page of a tenant.
export function TenantSignin({ tenant }: { tenant: string }) {
  const settings = useTenantSettings(tenant)
  const feature = (key: string) => settings.data?.settings.find((s) => s.key === key)?.effective
  const ssoOff = feature('features.ownSso') === false
  // Naming administrators by the identity provider's groups is off unless the site allows it for the tenant.
  const idpAdmins = feature('features.idpAdmins') === true
  const domainsOff = feature('features.domains') === false
  // New members who start joining on their own wait for an administrator, whatever the domains: their requests are
  // listed here too.
  const approval = feature('registration.approval') === true
  // Both share their cache with the sections' own: no request of their own.
  // The list also carries the site's SSO offered to the tenant, which its domains may use without its own (3.6 d4).
  const providers = useTenantProviders(tenant, settings.isSuccess)
  const domains = useTenantDomains(tenant)
  const verified = known(domains.data?.domains.some((d) => d.state === 'verified' || d.state === 'missing'))
  // Some verified domain asks for approval: the requests to join are shown (3.6 d5).
  const asking =
    approval ||
    (domains.data?.domains.some((d) => d.join === 'request' && d.state !== 'unverified' && d.state !== 'lapsed') ??
      false)
  return (
    <div className={`grid min-w-0 ${SECTION_STACK}`} data-slot="tenant-signin">
      {settings.isPending ? (
        <PanelSkeleton />
      ) : (
        <ProvidersSection tenant={tenant} off={ssoOff} idpAdmins={idpAdmins}>
          {verified === 'off' && (
            <p className="text-xs text-muted-foreground" data-slot="org-need-domain">
              {tsec.providers.org.needDomain}
            </p>
          )}
        </ProvidersSection>
      )}
      <DomainsSection
        tenant={tenant}
        providers={ssoOff ? undefined : providers.data?.providers}
        offered={providers.data?.offered}
      />
      {/* Always there, whatever the domains: it can be set ahead of the first one. */}
      {/* The role of who joins by the domain of their address, at once or once approved (3.6 d5). */}
      {!domains.isPending && (
        <SettingsDraft key={tenant} className="grid min-w-0 grid-cols-1">
          <OrgLine tenant={tenant} settingKey="domains.joinRole" leaveOut />
        </SettingsDraft>
      )}
      {settings.isSuccess && (!domainsOff || approval) && <JoinRequests tenant={tenant} asking={asking} />}
    </div>
  )
}
