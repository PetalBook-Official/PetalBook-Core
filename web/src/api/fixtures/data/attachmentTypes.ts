// What may be attached in a space of the mock (docs/api.md, "Which types may be attached"): the organization's value of
// `attachments.types`, else the site's, written out.

import { expandRule } from '../../../lib/fileTypes.ts'
import type { FixtureData } from './model.ts'

const KEY = 'attachments.types'

export function attachmentTypesOf(d: FixtureData, tenant: string): string[] | undefined {
  // One person with their own files has no rule.
  if (d.auth.mode !== 'accounts' || d.auth.local) return undefined
  const own = d.admin.tenantRules[tenant]?.[KEY]?.value
  const value = own ?? d.admin.settings.find((s) => s.key === KEY)?.site.value ?? ['@shown']
  return expandRule(value as string[])
}
