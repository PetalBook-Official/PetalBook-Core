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
// The steps of sharing.maxOpen, narrowest first; the last two are of pages and their links, and open no space.
const STEPS = ['members', 'organization', 'signedIn', 'anyone']
const step = (v: unknown) => Math.max(0, STEPS.indexOf(String(v)))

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

// What forces the default at this layer, and the two limits in effect there: a looser limit over a forced default
// opens every space, as forcing does.
export interface Forced {
  // The forced value of sharing.spaceDefault; null or undefined: it is not forced.
  value: unknown
  maxOpen: unknown
  maxEdit: unknown
}

// The question before every space is opened for reading or for editing.
function forcing(access: 'read' | 'edit', org?: string): Question {
  const text = tsh.forceText(access, org)
  return access === 'edit'
    ? { title: org ? tsh.forceEditTitle(org) : tsh.forceEditTitleSite, text, confirm: tsh.forceEdit }
    : { title: org ? tsh.forceTitle(org) : tsh.forceTitleSite, text, confirm: tsh.force }
}

// The question before `key` changes from `before` to `after`, or null. `org` names the organization; none: the site.
export function widening(key: string, before: Layer, after: Layer, org?: string, forced?: Forced): Question | null {
  const loosen = { title: tsh.loosenTitle, text: tsh.loosenText, confirm: tsh.loosen }
  if (key === 'sharing.maxOpen' && step(after.value) > step(before.value) && step(before.value) > 0) return loosen
  if (key === 'sharing.maxOpen' || key === 'sharing.maxEdit') {
    const rank = key === 'sharing.maxOpen' ? step : open
    if (rank(after.value) <= rank(before.value)) return null
    const to = open(forced?.value)
    const editing = to === 2 && open(key === 'sharing.maxEdit' ? after.value : forced?.maxEdit) > 0
    if (key === 'sharing.maxOpen') return to > 0 ? forcing(editing ? 'edit' : 'read', org) : loosen
    return editing && step(forced?.maxOpen) > 0 ? forcing('edit', org) : loosen
  }
  if (key !== 'sharing.spaceDefault') return null
  const locked = (x: Layer) => (x.lower.mode === 'lock' ? open(x.value) : 0)
  if (locked(after) > locked(before)) return forcing(locked(after) === 2 ? 'edit' : 'read', org)
  // Choices that were held back count again. A lock that opened and is lifted only narrows.
  return after.lower.mode !== 'lock' && most(after) > most(before) ? loosen : null
}
