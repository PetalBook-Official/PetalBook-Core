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
import { AppsRows } from './thirdParty/Policy'
import { TokenList } from './thirdParty/Tokens'
import { useAcrossSite, useAdminPaths, useScope } from './TenantScope'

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
  // Whether an app can be added to the list of those that are not allowed.
  const apps = of('thirdParty.apps').setting
  const mayList = may && shown.list && apps.editable && !(tenant && isLocked(held(apps, tenant)))
  // An organization's console has no tabs over this page: the first heading is set apart from the page's words.
  return (
    <div
      data-slot="third-party-access"
      className={`grid w-full max-w-3xl min-w-0 grid-cols-1 ${SECTION_STACK} ${tenant ? 'pt-5' : ''}`}
    >
      {/* How far apps and tokens may go, and for how long, are lines of the settings. */}
      {can(me, 'tenant.settings.read') && (
        <Link
          to={`${path('security', 'settings')}?setting=thirdParty.access`}
          className="w-fit text-sm underline underline-offset-4 touch-hit"
          data-slot="third-party-rules"
        >
          {ttp.admin.limits}
        </Link>
      )}
      {shown.list && (
        <SettingsSection title={ttp.admin.appsTitle}>
          <AppsRows {...of('thirdParty.apps')} />
        </SettingsSection>
      )}
      {shown.apps && <ConnectedApps tenant={tenant} mayEnd={mayEnd} mayBlock={mayList} />}
      {shown.tokens && (
        <SettingsSection title={ttp.tokens.title}>
          <TokenList tenant={tenant} may={mayEnd} />
        </SettingsSection>
      )}
    </div>
  )
}
