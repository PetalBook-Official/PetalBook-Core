// Whether a section of an organization's console has a page of settings: only with a line to show on it. As with every
// page that comes and goes (lib/known): by the last answer until the server's is in, and not before either.

import { useTenantSettings } from '@/api/admin'
import { known, usePresences, type Known } from '@/lib/known'
import { useLeavesOutHeld } from '@/lib/siteLimit'
import type { AdminSection } from '@/lib/urls'
import { nothingToChoose } from '../SettingsPanel'
import { orgPlace, ORG_FORM } from './places'
import { tenantRows } from './rows'
import { thirdPartyNothing } from './thirdPartyRows'

// The sections whose last tab is an organization's settings of them (adminNav).
const SECTIONS = ['users', 'spaces', 'storage', 'exports', 'security', 'audit', 'reports', 'feedback'] as const

export const hasOrgSettingsTab = (section: string | undefined): section is AdminSection =>
  (SECTIONS as readonly string[]).includes(section ?? '')

export interface SettingsShown {
  // Whether the tab is listed.
  page: Known
  // The server's own answer, which an address of the tab waits for.
  told: Known
}

/** `tenant` undefined: the console is no organization's, or the person reads no settings there; nothing is asked. */
export function useSettingsShown(
  tenant: string | undefined,
  emergency: boolean,
): (section: string | undefined) => SettingsShown {
  const q = useTenantSettings(tenant ?? '', tenant !== undefined)
  const leavesOut = useLeavesOutHeld()
  const all = q.data?.settings
  const lines = all
    ? tenantRows(all).filter(
        (s) => (emergency || !ORG_FORM.has(s.key)) && !(leavesOut && (nothingToChoose(s) || thirdPartyNothing(s, all))),
      )
    : undefined
  const answers: Record<string, boolean | undefined> = {}
  for (const section of SECTIONS)
    answers[`settings.${section}`] = lines?.some((s) => {
      const place = orgPlace(s.key, { emergency })
      return place?.section === section && place.tab === 'settings'
    })
  const last = usePresences(answers, tenant ?? null)
  return (section) => {
    const answer = answers[`settings.${section}`]
    // A read that failed leaves it to the page, which says so and asks again.
    const told = answer === undefined && q.isError ? 'on' : known(answer)
    return { page: last[`settings.${section}`] ?? 'unknown', told }
  }
}
