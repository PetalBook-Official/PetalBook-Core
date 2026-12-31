import { useQuery } from '@tanstack/react-query'
import { consoleScopesQuery, useNoConsole } from '@/api/admin'
import { useSession } from '@/api/hooks'
import { acrossSite, administers, ownTenantOf } from '@/lib/access'
import { isOn, usePresence } from '@/lib/known'
import { adminPath } from '@/lib/urls'
import { useTenant as usePlace } from '@/components/layout/TenantProvider'
import { useMainClient } from './TenantScope'

// The address of the console of the organization the person is in now, or null when they are in their own home or do
// not administer it. A site administrator reaches any organization in its scope; others reach the organization they
// hold a role in (the list of scopes says which). The organization that is their own tenant and that they administer
// is the console without a scope (the rules of AdminRoute).
export function useOrgConsole(): string | null {
  const session = useSession().data
  const user = session?.user
  const { current, places } = usePlace()
  const here = places.find((p) => p.id === current)
  const none = useNoConsole()
  const active = !none && session?.mode === 'accounts' && !!user && !!here && !here.home
  const site = acrossSite(user)
  const listed = useQuery({ ...consoleScopesQuery, enabled: active && !site }, useMainClient()).data
  const offered = usePresence(
    'console.here',
    listed && listed.some((s) => s.kind === 'tenant' && s.id === current),
    active && !site ? current : null,
  )
  if (!active) return null
  const own = current === ownTenantOf(user)?.id && administers(user)
  if (site) return adminPath(undefined, undefined, current)
  if (own) return adminPath()
  return isOn(offered) ? adminPath(undefined, undefined, current) : null
}
