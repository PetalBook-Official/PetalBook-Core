// What an administrator of an organization who has no rights on the site is shown of a setting that is held from above:
// only what can still be chosen, with no word of who holds the rest, and no row at all where that is one choice. A site
// administrator sees every choice and who holds it. It decides what is drawn: the server judges what may be written.

import { useSession } from '@/api/hooks'
import type { SettingReason } from '@/api/types'
import { useIsSiteAdministrator } from '@/components/admin/TenantScope'
import { acrossSite } from './access'

/** Whether what is held from above is left out for the person rather than shown as theirs to know of. */
export function useLeavesOutHeld(): boolean {
  // In a tenant's scope the session is the scope's, which holds no site key: the scope says who the person is.
  const inScope = useIsSiteAdministrator()
  return !acrossSite(useSession().data?.user) && !inScope
}

// A setting as the server answers it: the rule it is held to, and the value in effect. `locked` says so where there is
// no rule to read it from.
export interface Held {
  reason?: SettingReason
  effective?: unknown
  tenant?: { siteLocked?: boolean } | null
  locked?: boolean
}

export const isLocked = (s: Held): boolean => !!s.locked || s.reason?.mode === 'lock' || !!s.tenant?.siteLocked

/**
 * Of `all`, what can still be chosen: the value in effect alone where the setting is locked. `within` says whether a
 * value is as strict as the floor of a `tighten` rule, or stricter: what that means is the setting's own. `all` is the
 * caller's too: where a value such as null is written to follow the layer above, it belongs in it only where the layer
 * above has that value.
 */
export function openChoices<T>(all: readonly T[], s: Held, within: (value: T, floor: T) => boolean): T[] {
  if (isLocked(s)) return all.filter((v) => v === s.effective)
  const rule = s.reason
  if (!rule) return [...all]
  return all.filter(
    (v) =>
      !(rule.mode === 'tighten' && rule.floor !== undefined && rule.floor !== null && !within(v, rule.floor as T)) &&
      (rule.max === undefined || (typeof v === 'number' && v <= rule.max)) &&
      (!rule.options || rule.options.includes(v as string | boolean)),
  )
}

/** There is something to choose: with one choice left the row is not shown. */
export const hasChoice = (open: readonly unknown[]): boolean => open.length > 1
