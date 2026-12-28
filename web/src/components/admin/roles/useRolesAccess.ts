import { useSession } from '@/api/hooks'
import { ApiError } from '@/api/client'
import { can, ownTenantOf } from '@/lib/access'
import { isKnown, isOn } from '@/lib/known'
import { tr } from '@/i18n/roles'
import { useAcrossSite, useScope } from '../TenantScope'
import { useConsoleFeature } from '../useConsoleFeature'

// The tenant made with the server: its people are no organization's, and it has no roles.
const DEFAULT_TENANT_ID = '0000000000'

// Whether the console offers an organization's roles here, and for which organization: the one whose scope the console
// is in, else the administrator's own. The whole site's console has none, nor has the default tenant; the capability must
// not be off. Reading takes `tenant.users.read` (an administrator who holds `tenant.roles.manage` holds it too); making,
// changing, deleting and giving take `tenant.roles.manage`, which only the built-in administrator holds.
export function useRolesAccess() {
  const scope = useScope()
  const site = useAcrossSite()
  const session = useSession()
  const me = session.data?.user
  const own = ownTenantOf(me)?.id ?? ''
  const tenant = scope ?? (site ? '' : own)
  const feature = useConsoleFeature('features.customRoles')
  const org = tenant !== '' && tenant !== DEFAULT_TENANT_ID
  const canRead = can(me, 'tenant.users.read') || can(me, 'tenant.roles.manage')
  return {
    tenant,
    // Whether the answer is not known yet (the person, or the features of the organization, are being read).
    pending: (session.isPending && !site) || (org && canRead && !isKnown(feature.told)),
    // On, by the last answer until the server's is in; not known at all counts as off.
    available: org && isOn(feature.shown) && canRead,
    canManage: org && isOn(feature.shown) && can(me, 'tenant.roles.manage'),
  }
}

// What a refusal of a role call means, in plain words (the server's own codes have their texts: the four of roles say
// what is wrong with the name, the keys, the limit or the use). `forbidden` with `reason: "outranked"` is the rule that
// nobody gives more than they hold.
export type RoleAction = keyof typeof tr.errors.failed

export function roleError(e: unknown, action: RoleAction = 'save'): string {
  // A code the page has no words for comes with its own name as the text: the action's failure says it better.
  const failed = tr.errors.failed[action]
  const said = e instanceof ApiError && e.message !== e.code ? e.message : ''
  if (!(e instanceof ApiError)) return failed
  const reason = (e.body as { reason?: unknown } | undefined)?.reason
  switch (e.code) {
    case 'forbidden':
      return reason === 'outranked' ? tr.errors.outranked : said || failed
    case 'takeover_required':
      return tr.errors.takeover
    case 'role_in_use':
      // Only a change of the keys of a role that spaces use is asked here: deleting one has its own dialog.
      return tr.errors.spaceRoleInUse
    case 'not_found':
      return tr.errors.notFound
    case 'feature_off':
      return tr.errors.featureOff
    default:
      return said || failed
  }
}
