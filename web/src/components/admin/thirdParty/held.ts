// What of the page of third-party apps and tokens there is for the person (lib/siteLimit): the rows with something to
// choose, the part of third-party apps unless it can only be off, and the part of the tokens likewise.

import { useThirdPartyPolicy } from '@/api/thirdParty'
import type { AccessLevel, ThirdPartyPolicy, ThirdPartyPolicyKey, ThirdPartyPolicySetting } from '@/api/types'
import { HOME_TENANT } from '@/lib/currentTenant'
import { isKnown, known, usePresence, usePresences, type Known } from '@/lib/known'
import { hasChoice, isLocked, openChoices, useLeavesOutHeld } from '@/lib/siteLimit'

export const LEVELS: AccessLevel[] = ['off', 'read', 'write']
export const DAYS = [30, 90, 180, 365]

// The default organization has the site's values and no layer of its own.
export const held = (s: ThirdPartyPolicySetting, tenant: string | undefined) =>
  tenant === HOME_TENANT ? { ...s, locked: true } : s

export const openLevels = (s: ThirdPartyPolicySetting, tenant: string | undefined): AccessLevel[] =>
  openChoices(LEVELS, held(s, tenant), (v, floor) => LEVELS.indexOf(v) <= LEVELS.indexOf(floor))

// What an organization's own empty value gives: the value of the site's rule for it, where one stands, or the site's.
const above = (s: ThirdPartyPolicySetting) => s.tenant?.rules?.find((r) => r.inEffect)?.value ?? s.site.value ?? null

// The days to list, null for no limit: the common ones, the one in effect and the most there may be. An organization
// writes "no limit" as its empty value, which follows the layer above: it is a choice only where that has no limit.
export function openDays(s: ThirdPartyPolicySetting, tenant: string | undefined): (number | null)[] {
  const value = (s.effective ?? null) as number | null
  // What the rule above names is a choice too: the floor, and the most there may be.
  const floor = s.reason?.mode === 'tighten' ? s.reason.floor : undefined
  const named = [floor, s.reason?.max].filter((n): n is number => typeof n === 'number')
  const all = [...new Set([...DAYS, value, ...named])].filter((n): n is number => n !== null).sort((a, b) => a - b)
  return openChoices<number | null>(
    !tenant || above(s) === null ? [null, ...all] : all,
    held(s, tenant),
    (v, most) => v !== null && v <= (most as number),
  )
}

export interface Shown {
  // Third-party apps: their settings' rows, and with them the connected apps.
  apps: boolean
  level: boolean
  list: boolean
  days: boolean
  tokens: boolean
  tokenLevel: boolean
  tokenDays: boolean
}

const ALL: Shown = { apps: true, level: true, list: true, days: true, tokens: true, tokenLevel: true, tokenDays: true }

export function shownOf(policy: ThirdPartyPolicy, leaveOut: boolean, tenant: string | undefined): Shown {
  if (!leaveOut) return ALL
  const of = (key: ThirdPartyPolicyKey) => policy.settings.find((s) => s.key === key)!
  const on = (key: ThirdPartyPolicyKey) => openLevels(of(key), tenant).some((l) => l !== 'off')
  const apps = on('thirdParty.access')
  const tokens = on('tokens.access')
  return {
    apps,
    level: apps && hasChoice(openLevels(of('thirdParty.access'), tenant)),
    list: apps && !isLocked(held(of('thirdParty.apps'), tenant)),
    days: apps && hasChoice(openDays(of('thirdParty.maxDays'), tenant)),
    tokens,
    tokenLevel: tokens && hasChoice(openLevels(of('tokens.access'), tenant)),
    tokenDays: tokens && hasChoice(openDays(of('tokens.maxDays'), tenant)),
  }
}

// What the console lists of the page and finds on it, by the last answer until the server's is in (lib/known). `page`:
// whether there is a page at all, for the menu. `told`: the same by the server's answer alone, for what its address
// opens; where the answer was lost it is there, and says so itself. `gone`: the server says there is none.
export function useThirdPartyShown(
  tenant: string | undefined,
  ask: boolean,
): { page: Known; told: Known; gone: boolean; parts: Partial<Record<keyof Shown, boolean>> } {
  const leaveOut = useLeavesOutHeld()
  const asked = ask && leaveOut && !!tenant
  const q = useThirdPartyPolicy(tenant, asked)
  const told = asked && q.data ? shownOf(q.data, true, tenant) : undefined
  const place = asked ? tenant : null
  const page = usePresence('thirdParty.page', told && (told.apps || told.tokens), place, q.error)
  const last = usePresences(
    Object.fromEntries((Object.keys(ALL) as (keyof Shown)[]).map((k) => [k, told?.[k]])) as Record<
      keyof Shown,
      boolean | undefined
    >,
    place,
  )
  if (!asked) return { page: 'on', told: 'on', gone: false, parts: ALL }
  // An old "there is none" that is being asked about again says nothing yet: the address waits for the answer.
  const doubted = !!told && !told.apps && !told.tokens && q.isStale && q.isFetching
  // By the count of failures: asking again clears the error, and the page that asks must stay while it does.
  const lost = !q.data && q.errorUpdateCount > 0
  return {
    page,
    told: doubted ? 'unknown' : told ? known(told.apps || told.tokens) : lost ? 'on' : 'unknown',
    gone: !doubted && !!told && !told.apps && !told.tokens,
    parts: Object.fromEntries(
      Object.entries(last)
        .filter(([, v]) => isKnown(v))
        .map(([k, v]) => [k, v === 'on']),
    ),
  }
}
