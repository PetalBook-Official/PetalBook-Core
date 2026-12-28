import { useTenantSettings } from '@/api/admin'
import type { FeatureKey } from '@/api/types'
import { useFeature, useToldFeature } from '@/lib/features'
import { known, usePresence, type Known } from '@/lib/known'
import { useTenant } from '@/components/layout/TenantProvider'
import { useScope } from './TenantScope'

// Whether the tenant the console acts in has a feature, as far as it is known now: `shown`, by the last answer until the
// server's is in, and `told`, by the server's alone, for what an address opens. A tenant's own administrator, and a site
// administrator in the whole site, read their own tenant's features (GET /api/settings, which takes no scope); a site
// administrator in a tenant's scope reads that tenant's, from its settings, as the server binds a request in the scope to
// the scoped tenant.
export function useConsoleFeature(key: FeatureKey): { shown: Known; told: Known } {
  const scope = useScope()
  // A session that holds its organization by its emergency proof reads the features from the organization's settings
  // (an administration route): the app's own list is not open to it.
  const emergency = useTenant().emergency?.tenant ?? null
  const own = { shown: useFeature(key), told: useToldFeature(key) }
  const target = scope ?? emergency
  const scoped = useTenantSettings(target ?? '', target !== null)
  // Absent in the answer is on.
  const answer = scoped.data && scoped.data.settings.find((s) => s.key === key)?.effective !== false
  // Not readable (an auditor's role may not read the settings: 403): on, and the server decides.
  const shown = usePresence(key, target === null ? undefined : answer, target, scoped.error)
  if (target === null) return own
  return { shown, told: answer === undefined && scoped.isError ? 'on' : known(answer) }
}
