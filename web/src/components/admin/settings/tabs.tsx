// The settings tabs of the console's sections: the site's lines where the console is the whole site's, the
// organization's in an organization's console.

import type { ReactNode } from 'react'
import { useSession } from '@/api/hooks'
import { useTenant } from '@/api/admin'
import { can, ownTenantOf } from '@/lib/access'
import { SECTION_STACK } from '@/lib/density'
import { useTenant as usePlace } from '@/components/layout/TenantProvider'
import type { AdminSection } from '@/lib/urls'
import { SecretsSection } from '../SecretsSection'
import { TenantLogo } from '../TenantLogo'
import { UsagePanel } from '../UsagePanel'
import { useAcrossSite, useScope } from '../TenantScope'
import { SettingsDraft } from './draft'
import { onOrgPage, OrgLines, SiteLines, SiteSettingsTab } from './Sections'

// The organization of the console: the scope's, else the administrator's own.
function useOrganizationHere() {
  const scope = useScope()
  const own = ownTenantOf(useSession().data?.user)
  const scoped = useTenant(scope)
  return {
    id: scope ?? own?.id ?? '',
    name: (scope ? scoped.data?.name : own?.name) ?? '',
  }
}

// An organization's page of settings: what stands on it already (`children`), then the rows that belong there, saved
// as one. An emergency session has some rows on pages it reaches instead (settings/places.ts).
export function OrgPage({ section, tab, children }: { section: AdminSection; tab: string; children?: ReactNode }) {
  const { id, name } = useOrganizationHere()
  const site = useAcrossSite()
  const emergency = usePlace().emergency !== null
  return (
    <SettingsDraft key={id} className={`grid min-w-0 grid-cols-1 ${SECTION_STACK}`} organization={id}>
      {children}
      <OrgLines
        tenant={id}
        name={name}
        isSite={site}
        where={onOrgPage(section, tab, { emergency })}
        beside={children !== undefined}
      />
    </SettingsDraft>
  )
}

// The site's tab that has a form of its own, then the lines that stand with it, saved as one.
export function SiteForm({ section, children }: { section: AdminSection; children: ReactNode }) {
  return (
    <SettingsDraft className={`grid min-w-0 grid-cols-1 ${SECTION_STACK}`}>
      {children}
      <SiteLines section={section} />
    </SettingsDraft>
  )
}

export function SettingsTab({ section }: { section: AdminSection }) {
  return useAcrossSite() ? <SiteSettingsTab section={section} /> : <OrgPage section={section} tab="settings" />
}

// The logo and the rows every organization keeps in one place.
export function OrgGeneral() {
  const { id, name } = useOrganizationHere()
  return (
    <OrgPage section="settings" tab="general">
      {id && <TenantLogo tenant={id} name={name} />}
    </OrgPage>
  )
}

export function OrgSecrets() {
  const { id, name } = useOrganizationHere()
  return <SecretsSection key={id} tenant={id} name={name} />
}

// What is used, and at the site, above it, the budget it counts against: for who may manage the site's storage.
export function UsageTab({ budget }: { budget: ReactNode }) {
  const site = useAcrossSite()
  const me = useSession().data?.user
  return (
    <div className={`grid min-w-0 ${SECTION_STACK}`}>
      {site && can(me, 'site.storage.manage') && budget}
      <UsagePanel />
    </div>
  )
}
