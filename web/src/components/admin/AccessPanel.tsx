// "Third-party apps and tokens", of the site or of one organization: what third-party apps may do, which may connect and for how long,
// the apps that are connected, and the same for API tokens (docs/api.md, "Third-party apps and tokens").

import { useThirdPartyPolicy } from '@/api/thirdParty'
import { Link } from 'react-router'
import { errorMessage, useSession } from '@/api/hooks'
import type { ThirdPartyPolicyKey } from '@/api/types'
import { ErrorState } from '@/components/common'
import { SettingsSection } from '@/components/settings/SettingsParts'
import { PanelSkeleton } from '@/components/skeletons'
import { ttp } from '@/i18n/thirdParty'
import { can, ownTenantOf } from '@/lib/access'
import { isLocked, useLeavesOutHeld } from '@/lib/siteLimit'
import { SECTION_STACK } from '@/lib/density'
import { ConnectedApps } from './thirdParty/Apps'
import { held, shownOf } from './thirdParty/held'
import { AppsRows, DaysRow, LevelRow } from './thirdParty/Policy'
import { TokenList } from './thirdParty/Tokens'
import { useAcrossSite, useAdminPaths, useConsoleOrganization, useScope } from './TenantScope'

export function AccessPanel() {
  const isSite = useAcrossSite()
  const scope = useScope()
  const me = useSession().data?.user
  const tenant = isSite ? undefined : (scope ?? ownTenantOf(me)?.id)
  if (!isSite && !tenant) return null
  return <Access key={tenant ?? ''} tenant={tenant} />
}

function Access({ tenant }: { tenant: string | undefined }) {
  const me = useSession().data?.user
  const leaveOut = useLeavesOutHeld()
  const { path } = useAdminPaths()
  const organization = useConsoleOrganization() !== null
  const q = useThirdPartyPolicy(tenant)
  const may = can(me, 'tenant.settings.write')
  const mayEnd = can(me, 'tenant.tokens.revoke')
  if (q.isPending) return <PanelSkeleton />
  if (q.isError)
    return (
      <ErrorState error={q.error} message={errorMessage(q.error, ttp.loadFailed)} onRetry={() => void q.refetch()} />
    )
  const of = (key: ThirdPartyPolicyKey) => ({ setting: q.data.settings.find((s) => s.key === key)!, tenant, may })
  const shown = shownOf(q.data, leaveOut, tenant)
  // How far apps and tokens may go, and for how long, are lines of the section's settings for who has that tab: the site's
  // for who manages the site's settings, an organization's for who reads them (the default organization has none). Anyone
  // else has them here.
  const tab = tenant ? organization && can(me, 'tenant.settings.read') : can(me, 'site.settings.manage')
  const lines = shown.level || shown.days || shown.tokenLevel || shown.tokenDays
  // Whether an app can be added to the list of those that are not allowed.
  const apps = of('thirdParty.apps').setting
  const mayList = may && shown.list && apps.editable && !(tenant && isLocked(held(apps, tenant)))
  // An organization's console has no tabs over this page: the first heading is set apart from the page's words.
  return (
    <div
      data-slot="third-party-access"
      className={`grid w-full max-w-3xl min-w-0 grid-cols-1 ${SECTION_STACK} ${tenant ? 'pt-5' : ''}`}
    >
      {tab && lines && (
        <Link
          to={`${path('security', 'settings')}?setting=thirdParty.access`}
          className="w-fit text-sm underline underline-offset-4 touch-hit"
          data-slot="third-party-rules"
        >
          {ttp.admin.limits}
        </Link>
      )}
      {(shown.list || (!tab && (shown.level || shown.days))) && (
        <SettingsSection title={ttp.admin.appsTitle}>
          {!tab && shown.level && <LevelRow title={ttp.admin.level} {...of('thirdParty.access')} />}
          {shown.list && <AppsRows {...of('thirdParty.apps')} />}
          {!tab && shown.days && <DaysRow title={ttp.admin.duration} {...of('thirdParty.maxDays')} />}
        </SettingsSection>
      )}
      {shown.apps && <ConnectedApps tenant={tenant} mayEnd={mayEnd} mayBlock={mayList} />}
      {shown.tokens && (
        <SettingsSection title={ttp.tokens.title}>
          {!tab && shown.tokenLevel && <LevelRow title={ttp.tokens.level} {...of('tokens.access')} />}
          {!tab && shown.tokenDays && <DaysRow title={ttp.tokens.age} {...of('tokens.maxDays')} />}
          <TokenList tenant={tenant} may={mayEnd} />
        </SettingsSection>
      )}
    </div>
  )
}
