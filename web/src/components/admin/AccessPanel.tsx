// "AI and connected apps", of the site or of one organization: what AI apps may do, which may connect and for how long,
// the apps that are connected, and the same for API tokens (docs/api.md, "AI apps and tokens").

import { useAIPolicy } from '@/api/ai'
import { errorMessage, useSession } from '@/api/hooks'
import type { AIPolicyKey } from '@/api/types'
import { ErrorState } from '@/components/common'
import { SettingsSection } from '@/components/settings/SettingsParts'
import { PanelSkeleton } from '@/components/skeletons'
import { tai } from '@/i18n/aiApps'
import { can, ownTenantOf } from '@/lib/access'
import { SECTION_STACK } from '@/lib/density'
import { ConnectedApps } from './ai/Apps'
import { AppsRows, DaysRow, LevelRow } from './ai/Policy'
import { TokenList } from './ai/Tokens'
import { useAcrossSite, useScope } from './TenantScope'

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
  const q = useAIPolicy(tenant)
  const may = can(me, 'tenant.settings.write')
  const mayEnd = can(me, 'tenant.tokens.revoke')
  if (q.isPending) return <PanelSkeleton />
  if (q.isError)
    return (
      <ErrorState error={q.error} message={errorMessage(q.error, tai.loadFailed)} onRetry={() => void q.refetch()} />
    )
  const of = (key: AIPolicyKey) => ({ setting: q.data.settings.find((s) => s.key === key)!, tenant, may })
  // An organization's console has no tabs over this page: its first heading stands as far under the page's words as
  // the sections stand from each other.
  return (
    <div
      data-slot="ai-access"
      className={`grid w-full max-w-3xl min-w-0 grid-cols-1 ${SECTION_STACK} ${tenant ? 'md:pt-3' : ''}`}
    >
      <SettingsSection title={tai.admin.appsTitle}>
        <LevelRow title={tai.admin.level} {...of('ai.access')} />
        <AppsRows {...of('ai.apps')} />
        <DaysRow title={tai.admin.duration} {...of('ai.maxDays')} />
      </SettingsSection>
      <ConnectedApps tenant={tenant} mayEnd={mayEnd} mayBlock={may} />
      <SettingsSection title={tai.tokens.title}>
        <LevelRow title={tai.tokens.level} {...of('tokens.access')} />
        <DaysRow title={tai.tokens.age} {...of('tokens.maxDays')} />
        <TokenList tenant={tenant} may={mayEnd} />
      </SettingsSection>
    </div>
  )
}
