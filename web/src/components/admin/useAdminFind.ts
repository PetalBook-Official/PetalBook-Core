// The search of the administration, within the scope that is shown: the whole site, or one organization.

import { useNavigate } from 'react-router'
import { useTenant as usePlace } from '@/components/layout/TenantProvider'
import { useSiteSettings, useTenant, useTenantSettings } from '@/api/admin'
import { useSession } from '@/api/hooks'
import type { Entry } from '@/components/find/types'
import { useFind } from '@/components/find/useFind'
import { acrossSite, ownTenantOf } from '@/lib/access'
import { HOME_TENANT } from '@/lib/currentTenant'
import { useLeavesOutHeld } from '@/lib/siteLimit'
import { useState } from 'react'
import type { NavSection } from './adminNav'
import { leftOut } from './settings/leftOut'
import { ORG_FORM } from './settings/places'
import { siteRows, tenantRows } from './settings/rows'
import { useThirdPartyShown } from './thirdParty/held'
import { useAdminPaths, useScope } from './TenantScope'

export function useAdminFind(sections: NavSection[]) {
  const navigate = useNavigate()
  const { path } = useAdminPaths()
  const scope = useScope()
  const user = useSession().data?.user
  const site = acrossSite(user) && scope === null
  const own = ownTenantOf(user)
  const tenant = site ? '' : (scope ?? own?.id ?? '')
  // The default organization has no layer of its own.
  const organization = tenant === HOME_TENANT ? '' : tenant
  // The settings are read at the first use of the field, and only where a tab of settings is listed.
  const [used, setUsed] = useState(false)
  const emergency = usePlace().emergency !== null
  const wanted = used && sections.some((s) => s.key === 'settings' || s.tabs.some((x) => x.key === 'settings'))
  const siteSettings = useSiteSettings(wanted && site)
  const tenantSettings = useTenantSettings(organization, wanted)
  const named = useTenant(wanted && organization ? organization : null).data?.name ?? own?.name ?? ''
  // What is left out of a page for this administrator is not found either. (A page's own editor is there whatever the
  // site holds, and so is the line of the daily text.)
  const leavesOut = useLeavesOutHeld()
  const all = tenantSettings.data?.settings ?? []
  const rows = site
    ? siteRows(siteSettings.data?.settings ?? [])
    : organization
      ? tenantRows(all).filter(
          (s) => !leavesOut || ORG_FORM.has(s.key) || s.key === 'daily.default' || !leftOut(s, all),
        )
      : []
  // (The default organization has no layer, but its administrator's page is drawn by the same rule.)
  const thirdParty = useThirdPartyShown(
    tenant || undefined,
    sections.some((s) => s.tabs.some((x) => x.key === 'access')),
  ).parts
  const find = useFind(
    () => import('./findIndex'),
    () => ({
      sections,
      path,
      thirdParty,
      keys: rows.map((s) => s.key),
      site,
      emergency,
      organization: organization ? { name: named } : undefined,
    }),
  )
  if (find.used && !used) setUsed(true)
  const choose = (hit: Entry) => {
    navigate(hit.to)
    find.show(hit)
  }
  return { find, choose }
}
