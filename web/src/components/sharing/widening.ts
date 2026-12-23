// Which change of the three sharing settings opens something (docs/api.md, "The settings"), and so is asked before it
// is saved: forcing spaces open, and loosening a limit. Narrowing applies without a question.

import type { SettingLower } from '@/api/types'
import { tsh } from '@/i18n/sharing'

// A key as one layer has it: its value, and the rule for the layers below.
export interface Layer {
  value: unknown
  lower: SettingLower
}

export interface Question {
  title: string
  text: string
  confirm: string
}

// How open each value of the default is; the two limits are open or not.
const OPEN: Record<string, number> = { members: 0, organizationRead: 1, organizationEdit: 2, organization: 2 }
const open = (v: unknown) => OPEN[String(v)] ?? 0

// The most open choice a layer below may have under this one.
function most(x: Layer): number {
  switch (x.lower.mode) {
    case 'lock':
    case 'tighten':
      return open(x.value)
    case 'restrict':
      return Math.max(0, ...(x.lower.options ?? []).map(open))
    default:
      return 2
  }
}

// The question before `key` changes from `before` to `after`, or null. `org` names the organization; none: the site.
export function widening(key: string, before: Layer, after: Layer, org?: string): Question | null {
  const loosen = { title: tsh.loosenTitle, text: tsh.loosenText, confirm: tsh.loosen }
  if (key === 'sharing.maxOpen' || key === 'sharing.maxEdit')
    return open(after.value) > open(before.value) ? loosen : null
  if (key !== 'sharing.spaceDefault') return null
  const forced = (x: Layer) => (x.lower.mode === 'lock' ? open(x.value) : 0)
  if (forced(after) > forced(before))
    return { title: org ? tsh.forceTitle(org) : tsh.forceTitleSite, text: tsh.forceText, confirm: tsh.force }
  // Choices that were held back count again. A lock that opened and is lifted only narrows.
  return after.lower.mode !== 'lock' && most(after) > most(before) ? loosen : null
}
